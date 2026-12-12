// Read two independent Git trees. The selected checkout only supplies local objects.
import { execFile } from 'node:child_process';
import { lstat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import {
  acceptsAuditPath, auditProject, compareAudits, ignoredAuditDirectory, validAuditPath, AUDIT_LIMITS,
} from '../web/audit.mjs';

const exec = promisify(execFile);
const treeBytes = 4 * 1024 * 1024;
const maxEntries = 20_000;
const maxHeaders = 128 * AUDIT_LIMITS.files;
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

function reader(cwd) {
  // As in revision-study, drop inherited repository/config overrides. Disable
  // protocols even on older Git versions that lack GIT_NO_LAZY_FETCH.
  const env = {
    PATH: process.env.PATH, LC_ALL: 'C', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: '', GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0',
  };
  return async (args, maxBuffer = maxHeaders, ids = []) => {
    try {
      const task = exec('git', [
        '--no-pager', '--no-replace-objects', '--literal-pathspecs', '-C', cwd,
        '-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false', '-c', 'protocol.allow=never', ...args,
      ], { env, encoding: 'buffer', timeout: 8000, maxBuffer, killSignal: 'SIGKILL' });
      // A failing command may close the pipe early. Its exit status and the
      // exact record count below independently guard against incomplete reads.
      task.child.stdin.on('error', () => {});
      task.child.stdin.end(ids.length ? ids.join('\n') + '\n' : '');
      return (await task).stdout;
    } catch {
      throw new Error('Local Git read failed (' + args[0] + '). Check available objects and audit limits.');
    }
  };
}

async function objectSizes(git, ids, expected) {
  const lines = (await git(['cat-file', '--batch-check'], maxHeaders, ids)).toString('ascii').split('\n');
  if (lines.pop() !== '' || lines.length !== ids.length) throw new Error('Incomplete Git object metadata.');
  return lines.map((line, i) => {
    const [id, type, bytes] = line.split(' ');
    if (id !== ids[i] || type !== expected || !/^\d+$/.test(bytes) || !Number.isSafeInteger(Number(bytes))) {
      throw new Error('Expected an available local Git ' + expected + ' for each object ID.');
    }
    return Number(bytes);
  });
}

function entries(raw, hash, skipped) {
  const records = utf8.decode(raw).split('\0');
  if (records.pop() !== '' || records.length > maxEntries) throw new Error('Invalid tree or over 20,000 tracked entries.');
  const accepted = [];
  for (const record of records) {
    const tab = record.indexOf('\t');
    const [mode, type, id] = record.slice(0, tab).split(' ');
    const path = record.slice(tab + 1);
    if (tab < 0 || !hash.test(id) || path.includes('\\') || !validAuditPath(path)) {
      throw new Error('Unsupported or unsafe Git tree path or object ID.');
    }
    const parts = path.split('/');
    if (parts.pop().startsWith('.') || parts.some(ignoredAuditDirectory)) continue;
    if (mode === '120000' || mode === '160000') {
      skipped.push({ path, reason: mode === '120000' ? 'Symlink' : 'Submodule' });
    } else if (acceptsAuditPath(path)) {
      if (type !== 'blob' || !['100644', '100755'].includes(mode)) throw new Error('Expected regular Git source files.');
      if (parts.length > 32) throw new Error('Git source deeper than 32 levels.');
      accepted.push({ path, id });
      if (accepted.length > AUDIT_LIMITS.files) throw new Error('Over 500 tracked source and build files.');
    }
  }
  return accepted;
}

export async function readBlobs(git, candidates, skipped) {
  if (!candidates.length) return [];
  const sizes = await objectSizes(git, candidates.map(c => c.id), 'blob');
  const selected = [];
  let total = 0;
  for (const [i, { path, id }] of candidates.entries()) {
    const size = sizes[i];
    if (size > AUDIT_LIMITS.fileBytes) {
      skipped.push({ path, reason: 'Over 1 MiB' });
      continue;
    }
    total += size;
    if (total > AUDIT_LIMITS.totalBytes) throw new Error('Tracked source and build files exceed 8 MiB.');
    selected.push({ path, id, size });
  }
  if (!selected.length) return [];
  // Plain --batch reads raw blob bytes. Never request --filters or --textconv.
  const data = await git(['cat-file', '--batch'], total + maxHeaders, selected.map(c => c.id));
  const files = [];
  let offset = 0;
  for (const { path, id, size } of selected) {
    const header = id + ' blob ' + size + '\n';
    if (data.toString('ascii', offset, offset + header.length) !== header) throw new Error('Unexpected Git blob header.');
    offset += header.length;
    const bytes = data.subarray(offset, offset + size);
    offset += size;
    if (data[offset++] !== 10) throw new Error('Incomplete Git blob.');
    if (bytes.includes(0)) {
      skipped.push({ path, reason: 'Binary file' });
      continue;
    }
    let text;
    try { text = utf8.decode(bytes); } catch {
      skipped.push({ path, reason: 'Invalid UTF-8' });
      continue;
    }
    if (/^version https:\/\/git-lfs\.github\.com\/spec\/v1\r?\n/.test(text)) {
      skipped.push({ path, reason: 'Git LFS pointer' });
    } else files.push({ path, text });
  }
  if (offset !== data.length) throw new Error('Unexpected bytes in Git response.');
  return files;
}

async function snapshot(git, id, hash) {
  const skipped = [];
  const tree = await git(['ls-tree', '-rz', '--full-tree', id, '--'], treeBytes);
  const candidates = entries(tree, hash, skipped);
  const report = auditProject(await readBlobs(git, candidates, skipped));
  report.skipped.push(...skipped);
  report.skipped.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  report.summary.skipped = report.skipped.length;
  return report;
}

export async function openGitCommits(repo, beforeId, afterId) {
  if (typeof repo !== 'string' || !repo.trim()) throw new Error('Specify a local Git repository.');
  const cwd = resolve(repo);
  const root = await lstat(cwd);
  if (!root.isDirectory()) throw new Error('Choose a Git working tree root without symlinks.');
  const metadata = await lstat(join(cwd, '.git'));
  if (!(metadata.isDirectory() || metadata.isFile())) throw new Error('Expected a .git directory or worktree file.');
  const git = reader(cwd);
  const format = (await git(['rev-parse', '--show-object-format'])).toString().trim();
  const hash = format === 'sha256' ? /^[a-f0-9]{64}$/ : /^[a-f0-9]{40}$/;
  const ids = [beforeId, afterId];
  if (!ids.every(id => typeof id === 'string' && hash.test(id))) throw new Error('Use full lowercase commit IDs.');
  if (beforeId === afterId) throw new Error('Choose two different commit IDs.');
  const sizes = await objectSizes(git, ids, 'commit');
  if (sizes.some(size => size > AUDIT_LIMITS.fileBytes)) throw new Error('Git commit object exceeds 1 MiB.');
  return { git, hash };
}

export async function auditGit(repo, beforeId, afterId) {
  const { git, hash } = await openGitCommits(repo, beforeId, afterId);
  const before = await snapshot(git, beforeId, hash);
  const after = await snapshot(git, afterId, hash);
  return { revisions: { before: beforeId, after: afterId }, before, after, delta: compareAudits(before, after) };
}

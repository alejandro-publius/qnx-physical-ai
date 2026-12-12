// Read committed observations only. No checkout, build, clean/smudge filter or
// process from the selected project is needed to compare recorded behavior.
import { execFile } from 'node:child_process';
import { lstat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { observations, requireRecord, validateCase } from '../replay/model.mjs';

const exec = promisify(execFile);
const maxBytes = 16 * 1024;
const maxCommits = 64;
const decoder = new TextDecoder('utf-8', { fatal: true });

function reader(cwd) {
  // Ignore inherited Git repository, object store and configuration overrides.
  // Disallow network access when a partial clone lacks an object.
  const env = {
    PATH: process.env.PATH, LC_ALL: 'C', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: '', GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0',
  };
  return async (...args) => {
    try {
      const { stdout } = await exec('git', [
        '--no-pager', '--no-replace-objects', '--literal-pathspecs', '-C', cwd,
        '-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false', ...args,
      ], { env, encoding: 'buffer', timeout: 8000, maxBuffer: 64 * 1024 });
      return stdout;
    } catch {
      throw new Error('Local Git read failed (' + args[0] + '). Check the repository, references and available objects.');
    }
  };
}

function checkPath(path) {
  if (typeof path !== 'string' || path.length > 1024 || !path.endsWith('.json') ||
      path.split('/').some(part => !/^[a-zA-Z0-9_.][a-zA-Z0-9_. -]*$/.test(part) ||
        ['.', '..', '.git'].includes(part.toLowerCase()))) {
    throw new Error('Expected a relative .json path with ordinary file names and no traversal.');
  }
}

async function resolveCommit(git, ref, hash) {
  if (typeof ref !== 'string' || ref.length > 255) throw new Error('Invalid revision.');
  let id;
  if (hash.test(ref)) {
    id = ref;
  } else if (ref === 'HEAD') {
    id = (await git('show-ref', '--head', '--verify', '--hash', 'HEAD')).toString().trim();
  } else if (/^refs\/(heads|tags)\/[A-Za-z0-9._/-]+$/.test(ref) &&
      !ref.includes('..') && !ref.includes('//')) {
    id = (await git('show-ref', '--verify', '--hash', ref)).toString().trim();
  } else {
    throw new Error('Choose HEAD, a full commit ID, or a fully qualified refs/heads/ or refs/tags/ name.');
  }
  if (!hash.test(id) || (await git('cat-file', '-t', id)).toString().trim() !== 'commit') {
    throw new Error('Revision must point directly to a commit.');
  }
  return id;
}

async function history(git, first, last, hash) {
  // Walk *from* the newer endpoint, stopping at the limit. A..B would drop
  // the first sample and could include commits from merged side branches.
  const data = await git('log', '--first-parent', '--max-count=' + maxCommits, '--no-patch',
    '--no-color', '--no-decorate', '--no-show-signature', '--no-notes', '-z',
    '--format=%H%x00%<(120,trunc)%s', last, '--');
  const fields = data.toString().split('\0');
  const commits = [];
  if (fields.pop() !== '' || fields.length % 2 || fields.length > maxCommits * 2 ||
      fields[0] !== last) throw new Error('Unexpected Git history format.');
  for (let n = 0; n < fields.length; n += 2) {
    const id = fields[n];
    if (!hash.test(id)) throw new Error('Unexpected Git commit ID.');
    const subject = fields[n + 1].replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').trim().slice(0, 120);
    commits.push({ id, subject: subject || '(no subject)' });
    if (id === first) return commits.reverse();
  }
  throw new Error('The first revision must lie on the last revision’s first-parent chain, within 64 commits inclusive.');
}

async function record(git, id, path, cache, hash) {
  // git show REV:path would also return a symlink's target text as a blob.
  const entry = (await git('ls-tree', '--full-tree', '-lz', id, '--', path)).toString();
  if (!entry) return { reason: 'Observation file missing.' };
  const match = /^100(?:644|755) blob ([0-9a-f]+) +([0-9]+)\t([^\0]+)\0$/.exec(entry);
  if (!match || !hash.test(match[1]) || match[3] !== path) {
    return { reason: 'Expected a regular Git blob. Symlinks and directories are excluded.' };
  }
  const [, blob, size] = match;
  if (Number(size) > maxBytes) return { reason: 'Observation file exceeds 16 KiB.' };
  if (cache.has(blob)) return cache.get(blob);
  const bytes = await git('cat-file', 'blob', blob);
  if (bytes.length !== Number(size)) throw new Error('Incomplete Git object.');
  let result;
  try {
    const input = JSON.parse(decoder.decode(bytes));
    requireRecord(input, ['scenario', 'actual'], 'observation record');
    const scenario = validateCase(input.scenario);
    result = { scenario, actual: observations(input.actual, scenario.events.length) };
  } catch {
    result = { reason: 'Invalid record. Expected a replay scenario and one numeric observation per event.' };
  }
  cache.set(blob, result);
  return result;
}

export async function readStudy({ repo, good, bad, path }) {
  checkPath(path);
  if (typeof repo !== 'string' || !repo.trim()) throw new Error('Specify a local Git repository.');
  const cwd = resolve(repo);
  const root = await lstat(cwd);
  const metadata = await lstat(join(cwd, '.git'));
  if (!root.isDirectory() || !(metadata.isDirectory() || metadata.isFile())) {
    throw new Error('Specify a local Git working tree root without symlinks.');
  }
  const git = reader(cwd);
  const format = (await git('rev-parse', '--show-object-format')).toString().trim();
  const hash = format === 'sha256' ? /^[a-f0-9]{64}$/ : /^[a-f0-9]{40}$/;
  const first = await resolveCommit(git, good, hash);
  const last = await resolveCommit(git, bad, hash);
  if (first === last) throw new Error('Select two different revisions.');
  const range = await history(git, first, last, hash);
  const commits = [], cache = new Map();
  let scenario;
  for (const row of range) {
    const item = await record(git, row.id, path, cache, hash);
    if (row.id === first) scenario = item.scenario;
    const reason = item.reason || (JSON.stringify(item.scenario) !== JSON.stringify(scenario)
      ? 'Replay case differs from the starting revision.' : null);
    if (reason && (row.id === first || row.id === last)) {
      throw new Error('Invalid endpoint ' + row.id + '. ' + reason);
    }
    commits.push(reason ? { ...row, actual: null, reason } : { ...row, actual: [...item.actual] });
  }
  return { scenario, path, commits };
}

import { constants } from 'node:fs';
import { lstat, open, opendir } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import {
  acceptsAuditPath, auditProject, AUDIT_LIMITS, ignoredAuditDirectory, validAuditPath,
} from '../web/audit.mjs';

const MAX_ENTRIES = 20_000;
const MAX_DEPTH = 32;

async function checkDirectory(absolute) {
  // Permit the standard /tmp and /var aliases on macOS, no project symlinks.
  let path = sep;
  for (const part of absolute.split(sep).filter(Boolean)) {
    path = join(path, part);
    if (!(await lstat(path)).isDirectory()) throw new Error('Choose a directory without symlinks.');
  }
}

async function readBounded(path, left) {
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const st = await handle.stat();
    if (!st.isFile()) return { reason: 'Not a regular file' };
    if (st.size > AUDIT_LIMITS.fileBytes) return { reason: 'Over 1 MiB' };
    if (st.size > left) return { reason: 'Project over 8 MiB' };
    // Bound reads even when a file grows after stat.
    const buffer = Buffer.alloc(st.size + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    if (offset !== st.size) return { bytes: offset, reason: 'File changed during scan' };
    if (buffer.subarray(0, offset).includes(0)) return { bytes: offset, reason: 'Binary file' };
    try {
      return { bytes: offset, text: new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, offset)) };
    } catch {
      return { bytes: offset, reason: 'Invalid UTF-8' };
    }
  } finally {
    await handle.close();
  }
}

export async function auditDirectory(dir) {
  if (typeof dir !== 'string' || !dir.trim()) throw new Error('Specify a project directory.');
  const root = process.platform === 'darwin'
    ? resolve(dir).replace(/^\/(tmp|var)(?=\/|$)/, '/private/$1') : resolve(dir);
  await checkDirectory(root);
  const candidates = [], skipped = [], files = [];
  let entries = 0;
  const skip = (path, reason) => skipped.push({ path, reason });
  async function walk(folder, depth) {
    const absolute = join(root, folder);
    if (depth > MAX_DEPTH) return skip(folder, 'Directory deeper than 32 levels');
    let directory;
    try {
      await checkDirectory(absolute);
      directory = await opendir(absolute);
    } catch (error) {
      if (!folder) throw error;
      return skip(folder, 'Unreadable directory');
    }
    for await (const entry of directory) {
      if (++entries > MAX_ENTRIES) throw new Error('Over 20,000 directory entries. Choose a smaller subtree.');
      if (entry.name.startsWith('.')) continue;
      const path = folder ? folder + '/' + entry.name : entry.name;
      if (!validAuditPath(path) || entry.name.includes('\\')) {
        skip(folder || '.', 'Invalid or too long path');
      } else if (entry.isSymbolicLink()) {
        skip(path, 'Symlink');
      } else if (entry.isDirectory()) {
        if (!ignoredAuditDirectory(entry.name)) await walk(path, depth + 1);
      } else if (acceptsAuditPath(path)) {
        if (entry.isFile()) candidates.push(path);
        else skip(path, 'Not a regular file');
      }
    }
  }
  await walk('', 0);
  let remaining = AUDIT_LIMITS.totalBytes;
  for (const path of candidates.sort()) {
    if (files.length >= AUDIT_LIMITS.files || remaining <= 0) {
      skip(path, remaining <= 0 ? 'Project over 8 MiB' : 'Over 500 files');
      continue;
    }
    try {
      const absolute = join(root, path);
      await checkDirectory(dirname(absolute));
      const file = await readBounded(absolute, remaining);
      // Charge bytes even for binary or invalid text discarded after reading.
      remaining -= file.bytes ?? 0;
      if (file.reason) skip(path, file.reason);
      else files.push({ path, text: file.text });
    } catch {
      skip(path, 'Unreadable file');
    }
  }
  const report = auditProject(files);
  report.skipped.push(...skipped);
  report.skipped.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  report.summary.skipped = report.skipped.length;
  return report;
}

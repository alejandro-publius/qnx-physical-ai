import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { devices, deviceIds, revision, studioReference } from '../web/studio-sources.mjs';
import { readText } from './installed-run.mjs';

const hash = (text) => createHash('sha256').update(text).digest('hex');
const location = (id, file) => new URL('../lab/studio/' + id + '/' + file, import.meta.url);
function spec(id) {
  if (!deviceIds.includes(id)) throw Error('Choose a known device.');
  return devices[id];
}
function instrumentation(id) {
  const { header } = spec(id);
  return Object.fromEntries(['record.c', header].map((file) => [file, readText(location(id, file))]));
}
function metadata(id, files = instrumentation(id)) {
  const { source, sha256 } = spec(id);
  const hashes = { 'sample.c': sha256 };
  for (const [name, bytes] of Object.entries(files)) hashes[name] = hash(bytes);
  return { id, source, revision, hashes };
}

// Never import an upstream Makefile, transitive header, or user-supplied command.
// The bytes pinned here are the bytes written into a fresh build directory.
export function studioInput(root, id) {
  const { source, sha256 } = spec(id);
  const sample = readText(join(root, source));
  if (hash(sample) !== sha256)
    throw Error('Wrong source bytes for ' + source + '. Use revision ' + revision + '.');
  return { id, files: { 'sample.c': sample, ...instrumentation(id) } };
}
export function observeDevice(root, id) {
  const files = studioInput(root, id).files;
  return { ...metadata(id, files), study: executeStudy(files) };
}
export function executeStudy(files) {
  const cwd = mkdtempSync(join(tmpdir(), 'qnx-hub-sample-'));
  const options = {
    cwd,
    encoding: 'utf8',
    timeout: 20000,
    maxBuffer: 102400,
    stdio: ['ignore', 'pipe', 'pipe'],
  };
  try {
    for (const [name, bytes] of Object.entries(files))
      writeFileSync(join(cwd, name), bytes, { flag: 'wx' });
    execFileSync(
      'cc',
      ['-std=c11', '-O2', '-Wall', '-Wextra', '-Werror', '-I.', 'record.c', '-lm', '-o', 'check'],
      options,
    );
    const data = execFileSync(join(cwd, 'check'), [], options);
    return JSON.parse(data);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}
export function deviceSample(id) {
  spec(id);
  const saved = JSON.parse(readText(new URL('../web/studio-' + id + '.json', import.meta.url)));
  const { study, ...record } = saved;
  if (!isDeepStrictEqual(record, metadata(id)))
    throw Error('Rebuild the ' + id + ' recording. The source or instrumentation changed.');
  return saved;
}
export function referenceRun() {
  return studioReference(Object.fromEntries(deviceIds.map((id) => [id, deviceSample(id)])));
}

// Only repository patches targeting a known, pinned translation unit.
// Review work is isolated. No file in the caller's tree is ever changed.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { deviceIds, devices, revision } from '../web/studio-sources.mjs';
import { deviceSample, executeStudy, studioInput } from './studio.mjs';
import { readText } from './installed-run.mjs';

const hash = (text) => createHash('sha256').update(text).digest('hex');
const read = (name) => readText(new URL('../lab/changes/' + name, import.meta.url));
const schema = 'qnx-hub/studio-changes-v1';
function known(id) {
  if (!deviceIds.includes(id)) throw Error('Unknown Hardware lab device.');
  return devices[id];
}

function applyChange(input, patch) {
  const { id, files } = input;
  const { source } = known(id);
  const cwd = mkdtempSync(join(tmpdir(), 'hub-diff-'));
  try {
    const path = join(cwd, source);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, files['sample.c'], { flag: 'wx' });
    const env = {
      PATH: process.env.PATH,
      LC_ALL: 'C',
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CEILING_DIRECTORIES: dirname(cwd),
    };
    const options = {
      cwd,
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
      encoding: 'utf8',
      input: patch,
      timeout: 8000,
      maxBuffer: 65536,
    };
    // Check the file list before applying anything. Avoid attribute filters,
    // local repo state, and target paths outside this copy.
    const stat = execFileSync('git', ['apply', '--numstat', '-z', '-'], options).split('\0');
    if (
      stat.length !== 2 ||
      stat[1] !== '' ||
      stat[0].split('\t').at(2) !== source ||
      !/^\d+\t\d+\t[^\t]+$/.test(stat[0]) ||
      /^(?:old mode|new mode|new file mode|deleted file mode|rename |copy )/m.test(patch)
    )
      throw Error('Expected a single change to ' + source);
    execFileSync('git', ['apply', '--whitespace=error', '-'], options);
    const patched = readText(path);
    if (patched === files['sample.c']) throw Error('Empty patch.');
    return { id, files: { ...files, 'sample.c': patched } };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

export function changedInput(root, id) {
  known(id);
  return applyChange(studioInput(root, id), read(id + '.patch'));
}
export async function checkedDelta(id, before, after) {
  known(id);
  const { checkChange } = await import('./change-' + id + '.mjs');
  return checkChange(before, after);
}

const base = () => ({
  schema,
  revision,
  license: read('Apache-2.0.txt'),
  notice: read('NOTICE.txt'),
});
export async function reproduceChanges(root) {
  const results = {};
  for (const id of deviceIds) {
    const { source } = devices[id];
    const original = studioInput(root, id);
    const before = executeStudy(original.files);
    if (!isDeepStrictEqual(before, deviceSample(id).study)) throw Error('Original changed for ' + id);
    const patch = read(id + '.patch');
    const changed = applyChange(original, patch);
    const after = executeStudy(changed.files);
    const delta = await checkedDelta(id, before, after);
    results[id] = {
      ...delta,
      source,
      patch,
      sourceSha256: hash(original.files['sample.c']),
      patchedSha256: hash(changed.files['sample.c']),
      patchSha256: hash(patch),
      studySha256: hash(JSON.stringify(before)),
      afterSha256: hash(JSON.stringify(after)),
    };
  }
  return { ...base(), devices: results };
}

export function savedChanges() {
  const data = JSON.parse(readText(new URL('../web/studio-changes.json', import.meta.url)));
  const { devices: records, ...meta } = data;
  if (!isDeepStrictEqual(meta, base()) || !isDeepStrictEqual(Object.keys(records), deviceIds))
    throw Error('Rebuild the patch collection for this revision.');
  for (const id of deviceIds) {
    const saved = records[id],
      patch = read(id + '.patch'),
      spec = devices[id];
    if (
      saved.source !== spec.source ||
      saved.patch !== patch ||
      saved.patchSha256 !== hash(patch) ||
      saved.sourceSha256 !== spec.sha256 ||
      saved.studySha256 !== hash(JSON.stringify(deviceSample(id).study))
    )
      throw Error('Rebuild changes for ' + id + '.');
  }
  return data;
}

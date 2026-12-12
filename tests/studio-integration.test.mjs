import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { referenceRun, studioInput } from '../lib/studio.mjs';
import { reproduceChanges, savedChanges } from '../lib/studio-changes.mjs';
import { sourceHash, studioCommand } from '../scripts/studio.mjs';
import { deviceCase } from '../web/studio-case.mjs';
import { repository, revision } from '../web/studio-sources.mjs';

const sha = data => createHash('sha256').update(data).digest('hex');
const root = fileURLToPath(new URL('../', import.meta.url));
const pins = {
  climate: '2de23a61882cb8eabbbf74d85781986c9e46ace1747e9dc7960b1ea0cf19e54c',
  matrix: '01cda1094be0d9b672ababc2680d7623ddaff8516199fab8fdd73aeea24fe2ed',
  keypad: '7346aa7bec58d20b3dcd0c59a2fe05cafa4988362fb7c9971714513d1dadd285',
  light: 'c465880ffa1af2b1f4696ab1a3b15337bb58596ec6ad97ee4d7c5647aee40151',
};

function scratch(t) {
  const dir = mkdtempSync(join(tmpdir(), 'studio integration-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// The offline checks and invalid inputs must work without a compiler or Git.
function cli(script, args, status = 0) {
  const result = spawnSync(process.execPath, [join(root, 'scripts', script + '.mjs'), ...args], {
    env: { PATH: '/nonexistent' }, timeout: 15_000, encoding: 'utf8',
  });
  assert.ifError(result.error);
  assert.equal(result.status, status, result.stderr);
  if (status === 2) {
    assert.equal(result.stdout, '');
    return result.stderr;
  }
  return JSON.parse(result.stdout);
}

test('check binds all four recorded studies and patch summaries to the public revision', () => {
  const { devices } = referenceRun();
  const report = cli('studio', ['check']);
  const changes = savedChanges();
  assert.equal(repository, 'qnx/Raspberry-Pi-Hardware-Component-Samples');
  assert.equal(revision, '4d3db29046f3a732508f976bcb94970326838aba');
  assert.equal(report.revision, revision);
  assert.equal(changes.revision, revision);
  assert.match(report.scope, /no compilation/);
  assert.deepEqual(report.devices.map(r => [r.id, r.observed, r.cases]), [
    ['climate', 48, 48], ['matrix', 16, 30], ['keypad', 8, 16], ['light', 65280, 65536],
  ]);
  assert.deepEqual(Object.values(changes.devices).map(r => [r.before, r.after, r.cases, r.controls]), [
    [48, 0, 48, 7], [16, 0, 16, 16], [8, 0, 16, 153], [5, 0, 5, 6],
  ]);
  for (const [id, pin] of Object.entries(pins)) {
    assert.equal(devices[id].hashes['sample.c'], pin);
    const row = changes.devices[id];
    assert.equal(row.sourceSha256, pin);
    assert.equal(row.patchSha256, sha(row.patch));
    assert.equal(row.studySha256, sha(JSON.stringify(devices[id].study)));
  }
  assert.equal(report.sourceSha256, sourceHash(devices));
  devices.matrix.hashes['record.c'] = '0'.repeat(64);
  assert.notEqual(report.sourceSha256, sourceHash(devices));
});

test('inspect selects a recorded case and rejects malformed settings, revisions and oversized files', async t => {
  const file = join(scratch(t), 'case.json');
  const scenario = deviceCase('climate', { mode: 'flip', bit: 47 });
  writeFileSync(file, JSON.stringify(scenario));
  const result = cli('studio', ['inspect', file]);
  assert.deepEqual(result.scenario, scenario);
  assert.match(result.message, /relative humidity checksum/);
  for (const value of [null, { ...scenario, revision: '0'.repeat(40) }, { ...scenario, extra: 1 },
    { ...scenario, device: 'unknown' }, { ...scenario, input: { mode: 'flip', bit: 48 } }]) {
    writeFileSync(file, JSON.stringify(value));
    await assert.rejects(studioCommand(['inspect', file]), /case|revision|device|SHT3x/);
  }
  writeFileSync(file, JSON.stringify(scenario) + ' '.repeat(4096));
  assert.match(cli('studio', ['inspect', file], 2), /4096/);
});

test('both recorders reject modified source before compilation and refuse symlinked inputs', t => {
  const dir = scratch(t);
  const source = join(dir, referenceRun().devices.climate.source);
  mkdirSync(dirname(source), { recursive: true });
  writeFileSync(source, '#error wrong revision\n');
  assert.match(cli('studio', ['record', dir, 'climate'], 2), /Wrong source bytes/);
  assert.match(cli('studio-changes', [dir, '--json'], 2), /Wrong source bytes/);
  assert.match(cli('studio-changes', [dir, '--write'], 2), /studio-changes\.mjs/);
  rmSync(source);
  symlinkSync(import.meta.filename, source);
  assert.throws(() => studioInput(dir, 'climate'), /ELOOP|symbolic link/);
  assert.throws(() => studioInput(dir, '../other'), /known device/);
});

test('changes to a saved patch digest or local recorder invalidate the copied collection', async t => {
  const dir = scratch(t);
  for (const file of ['lib/studio.mjs', 'lib/studio-changes.mjs', 'lib/installed-run.mjs',
    'lab/studio', 'lab/changes', 'web/studio-sources.mjs', 'web/studio-changes.json',
    ...Object.keys(pins).map(id => 'web/studio-' + id + '.json')])
    cpSync(join(root, file), join(dir, file), { recursive: true });
  const copy = await import(pathToFileURL(join(dir, 'lib/studio-changes.mjs')));
  const collection = copy.savedChanges();
  assert.deepEqual(collection, savedChanges());
  const saved = join(dir, 'web/studio-changes.json');
  collection.devices.keypad.patchSha256 = '0'.repeat(64);
  writeFileSync(saved, JSON.stringify(collection));
  assert.throws(copy.savedChanges, /keypad/);
  writeFileSync(saved, JSON.stringify(savedChanges()));
  appendFileSync(join(dir, 'lab/studio/matrix/record.c'), '\n');
  assert.throws(copy.savedChanges, /matrix recording/);
});

test('compare separates a changed reading from incompatible source bytes', t => {
  const file = join(scratch(t), 'report.json');
  // Synthetic host identity, real saved measurements.
  const report = { ...referenceRun(), system: 'Linux', release: '6.1', processor: 'x86_64',
    buildSha256: 'a'.repeat(64), resultsSha256: 'b'.repeat(64) };
  writeFileSync(file, JSON.stringify(report));
  assert.equal(cli('studio', ['compare', file]).equal, true);
  report.devices.climate.study.flips[4].sample[0] = 25000;
  writeFileSync(file, JSON.stringify(report));
  const compared = cli('studio', ['compare', file], 1);
  assert.equal(compared.devices.climate.firstDifference.path, '/flips/4/sample/0');
  report.devices.climate.hashes['sample.c'] = '0'.repeat(64);
  writeFileSync(file, JSON.stringify(report));
  assert.match(cli('studio', ['compare', file], 2), /Incompatible climate source/);
});

const samples = process.env.QNXHUB_STUDIO_SAMPLES;
if (samples) {
  test('the pinned checkout reproduces every original and patched C study', async () => {
    assert.deepEqual(await reproduceChanges(samples), savedChanges());
  });
}

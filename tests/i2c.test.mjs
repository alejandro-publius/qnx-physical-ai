import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkStartup, folder, repository, revision, studyBus } from '../scripts/i2c-study.mjs';

const cli = fileURLToPath(new URL('../scripts/i2c-study.mjs', import.meta.url));
const saved = readFileSync(new URL('../web/i2c-study.json', import.meta.url), 'utf8');
const study = JSON.parse(saved);
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

function sandbox(t) {
  const dir = mkdtempSync(join(tmpdir(), 'hub i2c-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('the I²C study identifies the reviewed driver, host model and channel sweep', () => {
  const project = JSON.parse(readFileSync(new URL('../web/project-study.json', import.meta.url)));
  assert.equal(study.schema, 'qnx-hub/i2c-study-v1');
  assert.equal(study.source, 'Host C with a virtual I²C register map');
  assert.equal(study.repository, repository);
  assert.equal(study.revision, revision);
  assert.equal(revision, project.refs[1]);
  assert.equal(study.folder, folder);
  assert.deepEqual(study.pins, {
    'lib/pca9685.c': '95e3e23c2bc1899fea4591af4faadf0dcf11abb457f75c8adaf7ca51983c69ee',
    'public/pca9685.h': '22871e263765d8847d7bc1f66368c33af70307194deafa1939dce537cc9d65e7',
  });
  assert.deepEqual(study.model, {
    'rpi_i2c.h': sha(readFileSync(new URL('../lab/i2c/rpi_i2c.h', import.meta.url))),
    'record.c': sha(readFileSync(new URL('../lab/i2c/record.c', import.meta.url))),
  });
  assert.deepEqual(study.sweep, { channelChecks: 16 * 4096 * 2, rejectedIndices: 256 - 16 });
});

test('the first refused transfer exits early while later failures finish and clean up', () => {
  checkStartup(study.runs);
  const [control, first, ...later] = study.runs;
  assert.equal(control.result, 'OK');
  assert.ok(control.transfers.every(transfer => transfer.ok));
  assert.deepEqual(first.transfers, [{ op: 'write', reg: 0xfa, bytes: [0, 0, 0, 0], ok: false }]);
  assert.deepEqual([first.result, first.waits, first.cleanupCalls, first.busField], ['EIO', 0, 0, 1]);
  for (const run of later) {
    assert.equal(run.transfers.length, 5);
    assert.deepEqual(run.transfers.filter(t => !t.ok), [run.transfers[run.failAt - 1]]);
    assert.deepEqual([run.result, run.waits, run.cleanupCalls, run.busField], ['EIO', 2, 1, -1]);
  }
  // A refused MODE1 write leaves zero in the register. A refused read returns no byte.
  assert.deepEqual(study.runs[3].transfers.slice(3).map(t => t.bytes), [[0], [0]]);
  assert.deepEqual(study.runs[4].transfers.slice(3).map(t => t.bytes), [[], [0]]);
});

test('the startup oracle rejects missing cases, false recovery and altered bus traffic', () => {
  for (const input of [null, {}, study.runs.slice(1), [...study.runs, study.runs[0]]]) {
    assert.throws(() => checkStartup(input), /six recorded startup cases/);
  }
  for (const alter of [
    runs => runs.reverse(),
    runs => runs[0].transfers.pop(),
    runs => runs[0].transfers[0].bytes.push(0),
    runs => { runs[0].transfers[1].reg = 0; },
    runs => { runs[1].cleanupCalls = 1; },
    runs => { runs[2].busField = 1; },
    runs => { runs[3].transfers[3].bytes[0] = 1; },
    runs => { runs[4].transfers[3].op = 'write'; },
    runs => { runs[4].transfers[3].bytes = [0]; },
    runs => { runs[4].transfers[4].bytes = [1]; },
    runs => { runs[5].result = 'OK'; },
    runs => { runs[5].waits = '2'; },
    runs => { runs[5].transfers[4].ok = true; },
    runs => { runs[5].transfers[4].extra = true; },
  ]) {
    const copy = structuredClone(study.runs);
    alter(copy);
    assert.throws(() => checkStartup(copy), /Recorded startup differed/);
  }
});

test('the study rejects unreviewed source and symlinks before starting a compiler', t => {
  const dir = sandbox(t);
  const input = join(dir, folder, 'lib/pca9685.c');
  mkdirSync(dirname(input), { recursive: true });
  writeFileSync(input, '#error unreviewed source\n');
  const result = spawnSync(process.execPath, [cli, dir], {
    env: { PATH: dir }, encoding: 'utf8', timeout: 10_000,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 2);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /Wrong pinned contents for lib\/pca9685\.c/);
  unlinkSync(input);
  symlinkSync(cli, input);
  assert.throws(() => studyBus(dir), /ELOOP|symbolic link/);
});

// With the pinned public checkout available, also exercise the real C compiler.
// QNXHUB_I2C_SAMPLES=sample-source node --test tests/i2c.test.mjs
if (process.env.QNXHUB_I2C_SAMPLES) {
  test('the isolated upstream build reproduces the report and rejects edits to either input', t => {
    const dir = sandbox(t);
    const base = join(dir, folder);
    for (const [file, digest] of Object.entries(study.pins)) {
      const input = readFileSync(join(process.env.QNXHUB_I2C_SAMPLES, folder, file));
      assert.equal(sha(input), digest);
      const dest = join(base, file);
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, Buffer.concat([input, Buffer.from('\n')]));
      assert.throws(() => studyBus(dir), { message: 'Wrong pinned contents for ' + file });
      writeFileSync(dest, input);
    }
    writeFileSync(join(base, 'lib/rpi_i2c.h'), '#error only the reviewed shim may be compiled\n');
    const report = studyBus(dir);
    assert.equal(JSON.stringify(report, null, 2) + '\n', saved);

    // Updating a previous report cannot authorize a new source revision.
    const file = 'lib/pca9685.c';
    appendFileSync(join(base, file), '\n');
    report.pins[file] = sha(readFileSync(join(base, file)));
    assert.throws(() => studyBus(dir), { message: 'Wrong pinned contents for ' + file });
  });
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { zip } from '../lib/archive.mjs';
import { motorKitFiles, verifyMotorKit } from '../twins/bench/motorkit/check.mjs';

test('Both MotorKit clients preserve transfers while exposing failed cleanup only with checked callers', () => {
  const { variants } = verifyMotorKit();
  assert.deepEqual(variants.map(v => v.id), ['original', 'pr13', 'library', 'wrapper', 'repaired']);
  assert.equal(new Set(variants.map(v => v.inputs)).size, 5);
  for (const [i, v] of variants.entries()) {
    assert.deepEqual(v.clients.map(c => c.id), ['dc', 'stepper']);
    for (const [j, c] of v.clients.entries()) {
      const { clean, fault } = c;
      assert.equal(clean.transfers, [79, 1622][j]);
      assert.equal(clean.trace, variants[0].clients[j].clean.trace);
      assert.equal(fault.transfers, clean.transfers);
      assert.equal(fault.trace, clean.trace);
      assert.deepEqual([clean.closeError, clean.cleanup, clean.exit, clean.cached, clean.locked], [0, 0, 0, 0, 0]);
      assert.deepEqual([fault.closeError, fault.cleanup, fault.exit], [9, i ? -4 : 0, Number(i === 4)]);
      assert.deepEqual([fault.cached, fault.locked], [Number(i < 2), Number(i < 2)]);
    }
  }
});

test('The MotorKit verifier rejects rehashed substitutions and missing or extra evidence', () => {
  const baseline = verifyMotorKit();
  for (const edit of [
    r => { r.variants[4].clients[0].fault.exit = 0; },
    r => { r.variants[2].inputs = r.variants[0].inputs; },
    r => { r.variants[1].clients.pop(); },
    r => { r.variants[1].clients[1].fault.trace = r.variants[0].clients[0].clean.trace; },
    r => { r.hardware = true; }
  ]) {
    const record = structuredClone(baseline);
    delete record.digest;
    edit(record);
    record.digest = createHash('sha256').update(JSON.stringify(record)).digest('hex');
    assert.throws(() => verifyMotorKit(record), /observations differ/);
  }
});

test('The extracted MotorKit kit reproduces the host report offline and refuses altered sample code', t => {
  const dir = mkdtempSync(join(tmpdir(), 'hub-motor-kit-'));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  writeFileSync(join(dir, 'kit.zip'), zip(motorKitFiles()));
  execFileSync('unzip', ['-q', 'kit.zip'], { cwd: dir });
  for (const [name, source] of [
    ['LICENSE-Hub.txt', '../LICENSE'],
    ['i2c/Apache-2.0.txt', '../twins/bench/i2c/Apache-2.0.txt'],
    ['motorkit/NOTICE.md', '../twins/bench/motorkit/NOTICE.md'],
  ]) {
    assert.deepEqual(readFileSync(join(dir, name)), readFileSync(new URL(source, import.meta.url)), name);
  }
  const args = ['motorkit/check.mjs', '--json', '--verify', 'motorkit/host.json'];
  const options = { cwd: dir, encoding: 'utf8', timeout: 80000 };
  const result = execFileSync(process.execPath, args, options);
  assert.deepEqual(JSON.parse(result), verifyMotorKit());
  appendFileSync(join(dir, 'motorkit/sources/motor/adafruit-dc-hat.c'), '\n');
  const rejected = spawnSync(process.execPath, args, options);
  assert.equal(rejected.status, 2);
  assert.match(rejected.stderr, /Source differs from 4d3db29/);
});

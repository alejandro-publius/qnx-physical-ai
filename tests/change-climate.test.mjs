import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { checkChange } from '../lib/change-climate.mjs';

const { study } = JSON.parse(readFileSync(new URL('../web/studio-climate.json', import.meta.url)));

// Isolate the comparison contract from the compiler and public source checkout.
function candidate() {
  const after = structuredClone(study);
  for (const run of after.flips) run.sample = null;
  return after;
}

test('the SHT3x change rejects all damaged frames while preserving the seven controls', () => {
  const old = structuredClone(study);
  const current = candidate();
  const { cases, before, after, controls, metric } = checkChange(old, current);
  assert.deepEqual({ cases, before, after, controls, metric },
    { cases: 48, before: 48, after: 0, controls: 7, metric: 'Damaged frames accepted' });
  assert.deepEqual(old, study);
  assert.deepEqual(current, candidate());
});

test('reject a partial fix, changed inputs or a guard that rejects healthy controls', () => {
  for (const invalid of [study, null, [], {}, { ...candidate(), more: true }])
    assert.throws(() => checkChange(study, invalid), /SHT3x/);
  for (const mutate of [
    s => { s.flips[31].sample = study.flips[31].sample; },
    s => { s.flips[47].sample = study.flips[47].sample; },
    s => { s.flips[10].sample = false; },
    s => { s.flips[4].guarded = [30469, 50001]; },
    s => s.flips[8].computed[1]++,
    s => s.flips[11].frame[2]++,
    s => s.flips.pop(),
    s => s.flips.reverse(),
    s => { s.controls[0].sample = null; },
    s => { s.controls[1].sample = null; },
    s => { s.controls[4].sample = [0, 0]; },
    s => s.controls.pop(),
  ]) {
    const after = candidate();
    mutate(after);
    assert.throws(() => checkChange(study, after), /SHT3x/);
  }
});

test('the original SHT3x evidence must independently match the datasheet and the sample', () => {
  const before = structuredClone(study);
  const after = candidate();
  for (const value of [before, after]) value.flips[4].frame[0] = 0x66;
  assert.throws(() => checkChange(before, after), /SHT3x/);
  assert.throws(() => checkChange(candidate(), candidate()), /SHT3x/);
});

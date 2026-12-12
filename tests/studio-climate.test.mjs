import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { describeScenario, validateScenario, validateStudy } from '../web/studio-climate.mjs';

const { study } = JSON.parse(readFileSync(new URL('../web/studio-climate.json', import.meta.url)));
const control = mode => study.controls.find(run => run.mode === mode);

test('SHT3x accepts 32 changed readings and 16 changed checksums. The guard rejects all 48', () => {
  assert.deepEqual(validateStudy(study), {
    cases: 48, observed: 48, label: 'Damaged frames marked valid',
  });
  const { sample, frame } = control('clean');
  assert.deepEqual(frame, [0x66, 0x66, 0x93, 0x80, 0, 0xa2]);
  assert.deepEqual(sample, [25000, 50001]);
  assert.deepEqual(control('clean').guarded, sample);
  let changed = 0;
  const distinct = new Set();
  for (const [i, run] of study.flips.entries()) {
    const mask = run.frame.map((byte, j) => (byte ^ frame[j]).toString(2).padStart(8, '0')).join('');
    assert.equal(mask, '0'.repeat(i) + '1' + '0'.repeat(47 - i));
    distinct.add(mask);
    assert.equal(run.guarded, null);
    const channel = Math.floor(i / 24);
    assert.equal(run.sample[1 - channel], sample[1 - channel]);
    if (i % 24 < 16) {
      assert.notEqual(run.sample[channel], sample[channel]);
      ++changed;
    } else {
      assert.deepEqual(run.sample, sample);
    }
  }
  assert.equal(distinct.size, 48);
  assert.equal(changed, 32);
});

test('A matching CRC lets the same warmer reading pass, including the unchanged humidity word', () => {
  const stale = study.flips[4];
  const fresh = control('fresh');
  assert.deepEqual(stale.frame, [0x6e, 0x66, 0x93, 0x80, 0, 0xa2]);
  assert.deepEqual(stale.sample, [30469, 50001]);
  assert.deepEqual(stale.computed, [0xa4, 0xa2]);
  assert.deepEqual(fresh.frame, [0x6e, 0x66, 0xa4, 0x80, 0, 0xa2]);
  assert.deepEqual(fresh.sample, stale.sample);
  assert.deepEqual(fresh.guarded, stale.sample);
  assert.match(describeScenario(study, { mode: 'flip', bit: 4 }), /30\.469 °C.*rejected.*93.*A4/);
  assert.match(describeScenario(study, { mode: 'flip', bit: 47 }), /relative humidity checksum/);
  assert.match(describeScenario(study, { mode: 'fresh' }), /guard accepted/);
});

test('Sensirion test vector, conversion endpoints, transport failures and recovery', () => {
  const vector = control('vector');
  assert.deepEqual(vector.frame, [0xbe, 0xef, 0x92, 0xbe, 0xef, 0x92]);
  assert.deepEqual(vector.computed, [0x92, 0x92]);
  assert.deepEqual(vector.guarded, [85523, 74585]);
  assert.deepEqual(control('limits').guarded, [-45000, 100000]);
  for (const mode of ['read', 'write']) {
    assert.deepEqual(control(mode), { mode, frame: null, computed: null, sample: null, guarded: null });
    assert.match(describeScenario(study, { mode }), /failed.*rejected/);
  }
  assert.deepEqual(control('recovery'), { ...control('clean'), mode: 'recovery' });
});

test('SHT3x rejects incomplete, rearranged and selectively falsified observations', () => {
  for (const invalid of [null, {}, [], { ...study, extra: 0 }]) assert.throws(() => validateStudy(invalid));
  for (const mutate of [
    s => s.flips.shift(),
    s => s.flips.reverse(),
    s => s.flips[4].bit++,
    s => s.flips[6].frame[0]++,
    s => s.flips[0].computed[0]++,
    s => s.flips[44].sample[1]++,
    s => { s.flips[4].guarded = s.flips[4].sample; },
    s => { s.flips[1].extra = 0; },
    s => { s.controls[0].guarded = null; },
    s => { s.controls[2].frame[2] = '146'; },
    s => { s.controls[5].sample = [0, 0]; },
    s => s.controls.pop(),
  ]) {
    const copy = structuredClone(study);
    mutate(copy);
    assert.throws(() => validateStudy(copy), /Unexpected SHT3x/);
  }
});

test('Every recording has canonical settings. Unknown or out-of-range inputs fail closed', () => {
  for (const { mode } of study.controls) assert.deepEqual(validateScenario({ mode }), { mode });
  for (let bit = 0; bit < 48; bit++)
    assert.equal(JSON.stringify(validateScenario({ bit, mode: 'flip' })), JSON.stringify({ mode: 'flip', bit }));
  for (const invalid of [
    null, false, 2, ['read'], {}, { mode: 'bad' }, { mode: '__proto__' }, { mode: ['clean'] },
    { mode: 'flip' }, { mode: 'clean', bit: 0 }, { mode: 'read', extra: true },
    { mode: 'flip', bit: 1, extra: 0 }, Object.create({ mode: 'clean' }),
    ...[-1, -0, 48, '0', 1.5, Infinity, NaN, true, null].map(bit => ({ mode: 'flip', bit })),
  ]) {
    assert.throws(() => validateScenario(invalid), /SHT3x/);
    assert.throws(() => describeScenario(study, invalid), /SHT3x/);
  }
});

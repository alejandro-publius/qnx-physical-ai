import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  describeScenario, evaluateLight, thresholdSweep, validateScenario, validateStudy,
} from '../web/studio-light.mjs';

const { study } = JSON.parse(readFileSync(new URL('../web/studio-light.json', import.meta.url)));
const example = { count: 256, thresholdTenths: 1000, fault: 'swap', previous: 0 };
const model = settings => evaluateLight({ ...example, ...settings });

test('all BH1750 words and their transpositions reproduce the recorded conversion sweep', () => {
  assert.deepEqual(validateStudy(study), {
    cases: 65536, observed: 65280, label: 'Byte swaps that change reported lux',
  });
  assert.deepEqual(study.sweep, {
    pairs: 65536, exact: 10923, zeros: 2, maxLux: 54612, changedBySwap: 65280, swapToZero: 1,
  });
  const falseZeros = [];
  for (let count = 0; count <= 65535; ++count) {
    const reversed = (count % 256) * 256 + Math.floor(count / 256);
    const { received, reported, reference } = model({ count });
    assert.equal(received, reversed);
    assert.equal(reported, Math.trunc(reversed / 1.2));
    assert.equal(reference, Math.trunc(count / 1.2));
    assert.equal(reported === reference, count % 257 === 0);
    if (!reported && reference) falseZeros.push(count);
  }
  assert.deepEqual(falseZeros, [256]);
});

test('a valid read can hide light or invent it, while swapping identical bytes has no effect', () => {
  assert.deepEqual(model({}), {
    received: 1, reported: 0, reference: 213, lossSixths: 5,
    expectedBright: true, reportedBright: false,
  });
  assert.match(describeScenario(study, example), /0 lx.*213⅓ lx.*100 lx.*bright.*dark/);
  assert.deepEqual(model({ count: 257 }), model({ count: 257, fault: 'clean' }));
  assert.equal(model({ count: 1 }).reportedBright, true);
  const stale = model({ count: 0, fault: 'stale', previous: 65535 });
  assert.equal(stale.expectedBright, false);
  assert.equal(stale.reportedBright, true);
  assert.equal(stale.reported, 54612);
});

test('the threshold is inclusive and compares exact fractions before truncation', () => {
  const clean = (count, thresholdTenths) => model({ fault: 'clean', count, thresholdTenths });
  assert.equal(clean(1, 8).expectedBright, true);
  assert.equal(clean(1, 8).reportedBright, false);
  assert.equal(clean(1, 9).expectedBright, false);
  assert.equal(clean(3, 25).expectedBright, true);
  assert.equal(clean(3, 25).reportedBright, false);
  assert.equal(clean(6, 50).reportedBright, true);
  assert.equal(clean(65535, 546125).expectedBright, true);
  assert.equal(clean(65535, 546126).expectedBright, false);
  assert.equal(clean(0, 1).reported, 0);
});

test('the browser counts threshold errors separately from the recorded byte swaps', () => {
  const sweep = change => thresholdSweep({ ...example, ...change });
  assert.deepEqual(sweep({}), { falseDark: 119, falseBright: 119, missing: 0 });
  assert.deepEqual(sweep({ thresholdTenths: 1001 }), { falseDark: 121, falseBright: 120, missing: 0 });
  assert.deepEqual(sweep({ fault: 'clean' }), { falseDark: 0, falseBright: 0, missing: 0 });
  assert.deepEqual(sweep({ fault: 'clean', thresholdTenths: 5 }), { falseDark: 1, falseBright: 0, missing: 0 });
  assert.deepEqual(sweep({ fault: 'stale' }), { falseDark: 65416, falseBright: 0, missing: 0 });
  assert.deepEqual(sweep({ fault: 'stale', previous: 120 }), { falseDark: 0, falseBright: 120, missing: 0 });
  for (const fault of ['read', 'write'])
    assert.deepEqual(sweep({ fault }), { falseDark: 0, falseBright: 0, missing: 65536 });
});

test('refused transfers return no value, including a refusal after a clean cycle', () => {
  for (const fault of ['read', 'write']) {
    assert.deepEqual(model({ fault }), {
      received: null, reported: null, reference: 213, lossSixths: null,
      expectedBright: true, reportedBright: null,
    });
    const message = describeScenario(study, { ...example, fault });
    assert.match(message, new RegExp('Failed to ' + fault + ' .*returned -1 without cleanup'));
  }
  assert.deepEqual(study.runs.find(run => run.case === 'later'), {
    case: 'later', words: [0], output: ['lux: 0', 'Failed to read bytes', 'Failed to read lux'],
    writes: 1, reads: 2, waits: 1, cleanups: 0, result: -1,
  });
});

test('the recording check rejects changed words, outputs, cleanup paths and sweep totals', () => {
  for (const mutate of [
    data => { data.sweep.maxLux--; },
    data => { data.sweep.swapToZero = '1'; },
    data => { data.runs.reverse(); },
    data => { data.runs[0].cleanups = 0; },
    data => { data.runs[1].words[0] = 0; },
    data => { data.runs[3].output = ['lux: 1']; },
    data => { data.runs[4].waits = 1; },
    data => { data.runs[5].reads = 1; },
    data => { data.runs[6].cleanups = 1; },
    data => { data.runs[7].result = 0; },
    data => { data.runs[7].output.pop(); },
    data => { data.runs[8].cleanups = 1; },
    data => { data.runs[9].reads = 0; },
    data => { data.runs[10].cleanups = 1; },
    data => { data.extra = true; },
  ]) {
    const data = structuredClone(study);
    mutate(data);
    assert.throws(() => validateStudy(data), /Unexpected BH1750/);
  }
});

test('only canonical integer settings and the five documented transfers are accepted', () => {
  const reordered = { fault: 'swap', previous: 0, count: 256, thresholdTenths: 1000 };
  assert.equal(JSON.stringify(validateScenario(reordered)), JSON.stringify(example));
  for (const bad of [null, [], {}, 'swap', Object.create(example)])
    assert.throws(() => validateScenario(bad), /Invalid BH1750/);
  for (const change of [
    { count: '1' }, { count: -0 }, { count: -1 }, { count: 65536 }, { count: 5.5 },
    { previous: false }, { previous: 65536 }, { thresholdTenths: 0 },
    { thresholdTenths: 1.5 }, { thresholdTenths: 546131 }, { fault: 'toString' },
    { fault: ['read'] }, { unknown: null },
  ]) assert.throws(() => model(change), /Invalid BH1750/);
});

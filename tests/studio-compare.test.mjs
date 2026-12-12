import assert from 'node:assert/strict';
import test from 'node:test';
import { referenceRun } from '../lib/studio.mjs';
import { compareBoard } from '../web/studio-compare.mjs';

const reference = referenceRun();
// These reports reuse host data with invented labels. No target was run.
const candidate = (overrides = {}) => ({
  ...structuredClone(reference), system: 'Linux', release: '6.2.0-18', processor: 'x86_64',
  buildSha256: 'a'.repeat(64), resultsSha256: 'b'.repeat(64), ...overrides,
});
const arm = { target: 'aarch64le', system: 'QNX', release: '8.0.0', processor: 'aarch64' };

test('identical studies match across reported platforms and object key orders', () => {
  for (const labels of [{}, { system: 'Darwin', processor: 'arm64' }, arm,
    { ...arm, target: 'x86_64', processor: 'amd64' }]) {
    const run = candidate(labels);
    const result = compareBoard(reference, run);
    assert.equal(result.equal, true);
    assert.equal(result.candidate.processor, run.processor);
    assert.match(result.scope, /cannot establish/);
    for (const device of Object.values(run.devices)) {
      assert.equal(result.devices[device.id].firstDifference, null);
      for (const key of ['hashes', 'study']) device[key] = Object.fromEntries(Object.entries(device[key]).reverse());
    }
    assert.equal(JSON.stringify(compareBoard(reference, run)), JSON.stringify(result));
  }
  assert.equal(compareBoard(candidate(), candidate(arm)).equal, true);
});

test('points to each first change while preserving the input recordings', () => {
  const run = candidate();
  run.devices.climate.study.flips[4].sample[0] = 25000;
  run.devices.climate.study.flips[12].sample[1] = 0;
  run.devices.light.study.extra = null;
  const before = JSON.stringify(run);
  const result = compareBoard(reference, run);
  assert.equal(result.equal, false);
  assert.equal(result.devices.matrix.equal, true);
  assert.equal(result.devices.climate.equal, false);
  assert.deepEqual(result.devices.climate.firstDifference,
    { path: '/flips/4/sample/0', reference: 30469, candidate: 25000 });
  assert.deepEqual(result.devices.light.firstDifference,
    { path: '/extra', reference: { type: 'missing' }, candidate: null });
  assert.equal(JSON.stringify(run), before);
});

test('uses escaped JSON pointers, numeric array order and bounded structural descriptions', () => {
  const left = candidate(), right = candidate();
  const key = 'a~/b';
  left.devices.matrix.study = { z: 0, [key]: Array(11).fill('ok') };
  right.devices.matrix.study = { z: 1, [key]: Array(11).fill('ok') };
  right.devices.matrix.study[key][10] = 'later';
  right.devices.matrix.study[key][2] = { content: [0, 1] };
  assert.deepEqual(compareBoard(left, right).devices.matrix.firstDifference,
    { path: '/a~0~1b/2', reference: 'ok', candidate: { type: 'object', keys: 1 } });
  right.devices.matrix.study[key].length = 1;
  assert.deepEqual(compareBoard(left, right).devices.matrix.firstDifference,
    { path: '/a~0~1b/1', reference: 'ok', candidate: { type: 'missing' } });
});

test('rejects incomplete or inconsistent reports and mismatched source identity', () => {
  assert.throws(() => compareBoard(candidate(arm), candidate()), /reference/);
  for (const run of [null, reference, candidate({ schema: 'other' }), candidate({ devices: [] }),
    candidate({ extra: 1 }), candidate({ target: 'other' }), candidate({ ...arm, processor: 'x86_64' }),
    candidate({ ...arm, release: '7.1' }), candidate({ ...arm, system: 'Linux' }),
    candidate({ system: 'QNX' }), candidate({ processor: ['arm64'] }), candidate({ release: '6\n' }),
    candidate({ resultsSha256: 'A'.repeat(64) }), candidate({ buildSha256: null })])
    assert.throws(() => compareBoard(reference, run));
  for (const change of [
    d => { delete d.light; },
    d => { d.matrix.id = 'climate'; },
    d => { d.climate.source = 'other.c'; },
    d => { d.light.revision = 'c'.repeat(40); },
    d => { d.keypad.hashes['record.c'] = '0'.repeat(64); },
    d => { delete d.matrix.hashes['sample.c']; },
    d => { d.keypad.hashes['extra.h'] = 'a'.repeat(64); },
  ]) {
    const run = candidate();
    change(run.devices);
    assert.throws(() => compareBoard(reference, run), /devices|source/);
  }
});

test('rejects invalid study shapes, unsafe numbers, accessors, deep and oversized data', () => {
  const run = candidate();
  let deep = 1, accessed = false;
  for (let i = 0; i < 30; i++) deep = [deep];
  for (const study of [[], null, {}, { deep }, { n: 2 ** 53 }, { a: [NaN] }, { a: 'x'.repeat(4097) },
    { get n() { accessed = true; return 1; } }, { words: Array(20).fill('é'.repeat(3000)) }]) {
    run.devices.climate.study = study;
    assert.throws(() => compareBoard(reference, run));
  }
  assert.equal(accessed, false);
});

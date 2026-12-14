import assert from 'node:assert/strict';
import test from 'node:test';
import { buildRun, checkDelivery } from '../web/twins/engine.mjs';

const devices = ['robot', 'sequencer', 'monitor', 'scanner'];
const outages = {
  clean: [],
  incident: [[45, 57]],
  burst: [[45, 57], [74, 82], [96, 102]],
};

for (const device of devices) {
  test(`${device} replays are reproducible, with an unchanged reference across scenarios`, () => {
    assert.deepEqual(buildRun(device), buildRun(device, 'incident', 42));
    assert.notDeepEqual(buildRun(device, 'clean', 1).frames, buildRun(device, 'clean', 2).frames);
    for (const seed of [1, 42, 9999]) {
      const control = buildRun(device, 'clean', seed);
      for (const [scenario, intervals] of Object.entries(outages)) {
        const run = buildRun(device, scenario, seed);
        assert.deepEqual(run, buildRun(device, scenario, seed));
        assert.deepEqual(JSON.parse(JSON.stringify(run)), run);
        assert.deepEqual([run.device, run.scenario, run.seed], [device, scenario, seed]);
        assert.equal(run.frames.length, 120);
        for (const [i, f] of run.frames.entries()) {
          const bad = intervals.some(([a, b]) => i >= a && i < b);
          assert.equal(f.index, i);
          assert.equal(f.t, i / 5);
          assert.equal(f.expectedSeq, i + 1);
          assert.equal(f.expectedSource, device === 'monitor' && i >= 45 ? 'B' : 'A');
          assert.equal(f.expected, control.frames[i].expected);
          assert.ok(Number.isInteger(f.expected) && f.expected >= 0 && f.expected <= 99);
          assert.equal(f.fault, bad);
          assert.equal(f.held, bad);
          assert.equal(f.guarded, bad ? null : f.expected);
          assert.ok(f.detail.length > 0);
          if (!bad) {
            assert.deepEqual(f, control.frames[i]);
            assert.equal(f.reason, 'ok');
            assert.equal(f.observed, f.expected);
            assert.equal(f.observedSeq, f.expectedSeq);
            assert.equal(f.observedSource, f.expectedSource);
          } else if (device === 'sequencer') {
            assert.deepEqual([f.observed, f.observedSource, f.observedSeq], [null, null, null]);
            assert.equal(f.reason, 'missing');
          } else if (device === 'monitor') {
            assert.equal(f.reason, 'source');
            assert.equal(f.observedSource, 'A');
            assert.equal(f.observedSeq, f.expectedSeq);
            assert.equal(f.observed, f.expected);
          } else if (device === 'robot') {
            const [from] = intervals.find(([a, b]) => i >= a && i < b);
            assert.equal(f.reason, 'stale');
            assert.equal(f.observedSeq, from);
            assert.equal(f.observed, control.frames[from - 1].expected);
          } else {
            assert.equal(f.reason, 'order');
            assert.equal(Math.abs(f.observedSeq - f.expectedSeq), 1);
            assert.equal(f.observed, control.frames[f.observedSeq - 1].expected);
            assert.equal(run.frames[f.observedSeq - 1].observedSeq, f.expectedSeq);
          }
        }
        assert.ok(run.events.length >= 5 && run.events.length <= 10);
        assert.equal(run.events[0].index, 0);
        assert.equal(run.events.at(-1).index, 119);
        assert.ok(run.events.every((e, i) => e.title && e.detail &&
          (i === 0 || e.index > run.events[i - 1].index)));
        assert.deepEqual(
          run.events.filter((e) => e.kind !== 'info').map((e) => [e.kind, e.index]),
          intervals.flatMap(([a, b]) => [['fault', a], ['recovery', b]]),
        );
      }
    }
  });
}

test('receiver tests identity and order independently of the value', () => {
  const slot = { source: 'B', seq: 50, lastAccepted: 45 };
  const p = { source: 'B', seq: 50, value: 0 };
  assert.equal(checkDelivery(slot, null), 'missing');
  assert.equal(checkDelivery(slot, p), 'ok');
  assert.equal(checkDelivery(slot, { ...p, value: 99 }), 'ok');
  assert.equal(checkDelivery(slot, { ...p, source: 'A' }), 'source');
  assert.equal(checkDelivery(slot, { ...p, seq: 45 }), 'stale');
  assert.equal(checkDelivery(slot, { ...p, seq: 46 }), 'order');
  assert.equal(checkDelivery(slot, { ...p, seq: 51 }), 'order');
});

test('invalid inputs fail explicitly without coercion', () => {
  for (const bad of ['constructor', 'unknown', '', null, 1]) {
    assert.throws(() => buildRun(bad), RangeError);
    assert.throws(() => buildRun('robot', bad), RangeError);
  }
  for (const seed of [0, -1, 10000, 0.5, '42', NaN, Infinity, null]) {
    assert.throws(() => buildRun('scanner', 'clean', seed), RangeError);
  }
  const slot = { source: 'A', seq: 1 };
  for (const bad of [{}, { ...slot, seq: 0 }, { ...slot, lastAccepted: 1 }]) {
    assert.throws(() => checkDelivery(bad, null), RangeError);
  }
  for (const packet of [{}, { ...slot, value: -1 }, { ...slot, value: 100 },
    { ...slot, value: 5, seq: 1.5 }, { ...slot, value: 5, source: 'C' }]) {
    assert.throws(() => checkDelivery(slot, packet), RangeError);
  }
});

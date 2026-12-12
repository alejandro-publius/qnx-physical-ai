import { strict as assert } from 'node:assert';
import test from 'node:test';
import {
  DEFAULT_CASE as base,
  rawPair,
  report,
  runBench,
  sample,
  validateCase,
  verifyCaptures,
  verifyReport,
} from '../lab/bench.mjs';

test('forced bar intervals have inclusive bounds, partial recovery, and position labels', () => {
  assert.equal(sample(base, 7).kind, 'clean');
  assert.equal(sample(base, 8).observed, '0000');
  assert.equal(sample(base, 9).kind, 'clean');
  assert.equal(runBench(base).summary.recovery, 9);
  const first = { ...base, position: 0, start: 8000, end: 8001 };
  assert.equal(sample(first, 8001).observed, '0001');
  assert.equal(sample(first, 8002).observed, '8002');
  assert.equal(runBench({ ...first, end: 8999 }).summary.wrong, 1000);
  assert.equal(
    runBench({ ...base, digits: 1, position: 0, segment: 'b', start: 9, end: 9 }).summary.recovery,
    null,
  );
});

test('reject unknown fields, unsafe magnitudes, reversed or empty ranges and invalid display shapes', () => {
  for (const patch of [
    { position: 4 },
    { segment: 'h' },
    { start: -0 },
    { stuck: 0 },
    { digits: 1 },
    { start: 9 },
    { end: 1.5 },
    { end: 10000 },
    { digits: 2 },
    { command: 'other' },
    { schema: 'other' },
  ]) {
    assert.throws(() => validateCase({ ...base, ...patch }));
  }
  assert.throws(() => sample(base, -1));
  assert.throws(() => sample(base, 10000));
});

test('bench imports recompute summary and each sweep row', () => {
  const recorded = report(base);
  assert.deepEqual(verifyReport(JSON.parse(JSON.stringify(recorded))), recorded);
  for (const mutate of [
    (v) => v.summary.wrong++,
    (v) => v.sweep.reverse(),
    (v) => (v.target = 'host'),
    (v) => (v.config.start = 0),
    (v) => v.sweep[0].unreadable++,
  ]) {
    const copy = structuredClone(recorded);
    mutate(copy);
    assert.throws(() => verifyReport(copy));
  }
});

test('byte comparison catches truncated controls and the second scan of one digit', () => {
  const { control, observed } = rawPair(base);
  assert.equal(verifyCaptures(base, control, observed).bytesChecked, 800000);
  assert.throws(() => verifyCaptures(base, control.subarray(1), observed), /control/);
  observed[8 * 40 + 4 + 3] ^= 1;
  assert.throws(() => verifyCaptures(base, control, observed), /count 8, scan 1, position 3/);
});

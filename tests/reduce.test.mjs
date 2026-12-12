import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runReplay } from '../replay/evidence.mjs';
import { reduceCase, simulatePair } from '../replay/reduce.mjs';

const sample = JSON.parse(readFileSync(new URL('../replay/late-score.json', import.meta.url)));
const make = rows => ({
  schema: sample.schema, id: 'reduction',
  events: rows.map(([generation, sequence, value]) => ({ generation, sequence, value })),
});

test('the minimum reproduces the exact trigger, wrong display and later recovery', () => {
  const original = structuredClone(sample);
  const result = reduceCase(sample);
  assert.deepEqual(result.kept, [4, 5, 6]);
  assert.deepEqual(result.removed, [1, 2, 3, 7, 8]);
  assert.equal(result.recovery, 6);
  assert.equal(result.minimality, 'Exact minimum');
  assert.match(result.explanation, /event 5 showed 9 instead of 12/);
  assert.equal(result.scenario.id, 'after-reconnect-min');
  const { legacy, fixed } = simulatePair(result.scenario);
  assert.deepEqual(legacy.actual, [12, 9, 13]);
  assert.deepEqual(fixed.actual, [12, 12, 13]);
  assert.equal(legacy.firstMismatch, 2);
  assert.equal(fixed.passed, true);
  assert.deepEqual(reduceCase(result.scenario).scenario, result.scenario);
  result.scenario.events[0].value = 99;
  assert.deepEqual(sample, original);
});

test('a silent generation switch can be essential to the first visible failure', () => {
  const hidden = make([[2, 4, 12], [1, 1, 12], [2, 2, 9], [2, 5, 13]]);
  const result = reduceCase(hidden);
  assert.deepEqual(result.kept, [1, 2, 3, 4]);
  assert.deepEqual(result.scenario, hidden);
  assert.equal(result.recovery, 4);
});

const catchUp = make([[2, 1, 12], [1, 1, 9], [1, 2, 12], [2, 2, 9]]);

test('stale agreement is no recovery, but removing it can hide a later visible change', () => {
  const result = reduceCase(catchUp);
  assert.equal(result.recovery, 4);
  assert.deepEqual(result.kept, [1, 2, 3, 4]);
  // Without #3 the fresh #4 would no longer change the legacy display.
  assert.deepEqual(simulatePair(result.scenario).legacy.actual, [12, 9, 12, 9]);
  const truncated = reduceCase({ ...catchUp, events: catchUp.events.slice(0, 3) });
  assert.equal(truncated.recovery, null);
  assert.deepEqual(truncated.kept, [1, 2]);
  assert.match(truncated.explanation, /No later fresh update/);
});

test('a fresh resend can repair one display even if the other already shows the value', () => {
  for (const value of [9, 12]) {
    const result = reduceCase(make([[2, 1, 12], [1, 1, 9], [2, 2, value]]));
    assert.equal(result.recovery, 3);
    assert.deepEqual(result.kept, [1, 2, 3]);
  }
  const noChange = make([[2, 1, 12], [1, 1, 9], [1, 2, 12], [2, 2, 12], [2, 3, 99]]);
  assert.equal(reduceCase(noChange).recovery, 5);
});

test('passing, hidden-only, malformed and oversized traces cannot yield a reproducer', () => {
  for (const rows of [[[1, 1, 0]], [[2, 1, 0], [1, 2, 0]], [[1, 2, 4], [1, 2, 9]]]) {
    assert.throws(() => reduceCase(make(rows)), /No visible failure/);
  }
  for (const fn of [simulatePair, reduceCase]) {
    assert.throws(() => fn(make([[2, 1, 100]])), /value/);
    assert.throws(() => fn(make(Array(65).fill([1, 1, 0]))), /64/);
    assert.throws(() => fn({ ...sample, extra: true }), /Invalid replay case/);
  }
});

test('maximum traces have a bounded search and a canonical shortened ID', () => {
  const rows = Array.from({ length: 62 }, (_, i) => [998 - i, 999, 0]);
  const source = make([...rows, [1, 999, 99], [999, 1, 50]]);
  source.id = 'a'.repeat(43) + '-abcd';
  const result = reduceCase(source);
  assert.ok(result.checks > 0 && result.checks <= 89_440);
  assert.equal(result.scenario.id, 'a'.repeat(43) + '-min');
  assert.equal(result.kept.length, 3);
  assert.deepEqual(result.kept.slice(-2), [63, 64]);
  assert.deepEqual(reduceCase(source), result);
});

// An independent reference keeps the packed revision for each display,
// enumerating complete subsequences without the reducer's state pruning.
function reference(events, kept) {
  let a = 0, b = 0, left, right, fault;
  for (const n of kept) {
    const { generation, sequence, value } = events[n - 1];
    const revision = generation * 1000 + sequence;
    const updateLeft = Math.trunc(a / 1000) !== generation || revision > a;
    const updateRight = revision > b;
    if (fault && updateLeft && updateRight && (left !== value || right !== value)) {
      return [...fault, n, left !== value, right !== value];
    }
    if (updateLeft) [a, left] = [revision, value];
    if (updateRight) [b, right] = [revision, value];
    if (!fault && left !== right) fault = [n, left, right];
  }
  return fault ? [...fault, null] : null;
}

test('shortest lengths agree with exhaustive search across 150 seeded cases', () => {
  let seed = 0x2381465;
  const rand = n => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor(seed * n / 2 ** 32);
  };
  let failures = 0;
  for (let i = 0; i < 150; ++i) {
    const source = make(Array.from({ length: 3 + rand(6) }, () => [1 + rand(4), 1 + rand(3), rand(3)]));
    const numbers = source.events.map((_, j) => j + 1);
    const goal = reference(source.events, numbers);
    if (!goal) {
      assert.throws(() => reduceCase(source), /No visible failure/);
      continue;
    }
    ++failures;
    const result = reduceCase(source);
    const { kept, removed, scenario } = result;
    assert.deepEqual(reference(source.events, kept), goal);
    assert.equal(result.recovery, goal[3]);
    assert.deepEqual(removed, numbers.filter(n => !kept.includes(n)));
    assert.deepEqual(scenario.events, kept.map(n => source.events[n - 1]));
    assert.deepEqual(reduceCase(scenario).scenario, scenario);
    let minimum = numbers.length;
    for (let mask = 1; mask < 2 ** numbers.length; ++mask) {
      const candidate = numbers.filter((_, j) => mask & (1 << j));
      const trace = reference(source.events, candidate);
      if (trace && trace.length === goal.length && trace.every((value, j) => value === goal[j])) {
        minimum = Math.min(minimum, candidate.length);
      }
    }
    assert.equal(kept.length, minimum, JSON.stringify(source));
  }
  assert.ok(failures > 75);
});

test('reduced predictions match both host C consumers, including the catch-up case', async () => {
  for (const input of [sample, catchUp]) {
    const { scenario } = reduceCase(input);
    const pair = simulatePair(scenario);
    for (const consumer of ['scoreboard', 'platform']) {
      for (const mode of ['legacy', 'fixed']) {
        const report = await runReplay(scenario, consumer, mode, 'host');
        assert.deepEqual(report.actual, pair[mode].actual);
        assert.equal(report.firstMismatch, pair[mode].firstMismatch);
        assert.equal(report.passed, pair[mode].passed);
      }
    }
  }
});

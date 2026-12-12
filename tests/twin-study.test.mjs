import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { DEFAULT_LINE, LINE, simulateLine } from '../web/line.mjs';
import { studySummary } from '../web/twin.mjs';

const study = JSON.parse(readFileSync(new URL('../web/sorter-study.json', import.meta.url)));

test('the recorded host comparison distinguishes wrong bins from holds for review', () => {
  assert.deepEqual(studySummary(study), { fewerWrong: 1480, moreHeld: 361 });
  for (const edit of [
    (s) => (s.schema = 'other'),
    (s) => (s.source = 'supplied trace'),
    (s) => (s.scenarios = 1),
    (s) => (s.decisions = 8),
    (s) => (s.traceSha256 = 'pending'),
    (s) => (s.totals.tracked.held = -1),
    (s) => (s.totals.fifo.wrong = '1480'),
    (s) => s.totals.fifo.correct++,
    (s) => (s.totals.fifo = s.totals.tracked),
    (s) => delete s.totals,
  ]) {
    const copy = structuredClone(study);
    edit(copy);
    assert.throws(() => studySummary(copy));
  }
});

test('the comparison example misses its deadline by 1 ms and trades two errors for one hold', () => {
  const scenario = { ...DEFAULT_LINE, delayMs: LINE.gate - LINE.transport + 1 };
  const fifo = simulateLine(scenario);
  const tracked = simulateLine({ ...scenario, policy: 'tracked' });
  assert.deepEqual(fifo.stats, { correct: 6, wrong: 2, held: 0 });
  assert.deepEqual(tracked.stats, { correct: 7, wrong: 0, held: 1 });
  assert.equal(fifo.parcels[2].gateAt, 4000);
  assert.equal(fifo.parcels[2].messageAt, 4001);
  assert.equal(fifo.parcels[2].route, 'B');
  assert.equal(tracked.parcels[2].route, 'H');
});

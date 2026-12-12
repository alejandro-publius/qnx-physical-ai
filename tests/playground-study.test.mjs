import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runStudy } from '../scripts/scheduler-study.mjs';
import { studyExamples } from '../web/playground.mjs';
import { preset, simulate } from '../web/scheduler.mjs';

const report = JSON.parse(
  readFileSync(new URL('../web/scheduler-study.json', import.meta.url), 'utf8'),
);

test('the Playground study reproduces from the seed and both examples shift one deadline miss', () => {
  assert.deepEqual(report, runStudy());
  const [inheritance, promotion] = studyExamples(report);
  assert.equal(inheritance.caseNumber, 83);
  assert.equal(promotion.caseNumber, 199);
  for (const [example, early, late] of [
    [inheritance, [-3, 1, 0], [6, -5, 0]],
    [promotion, [-8, 2, 0], [2, -2, 0]],
  ]) {
    const margins = (after) => simulate(example.input, after).tasks.map((t) => t.slack);
    assert.deepEqual(margins(false), early);
    assert.deepEqual(margins(true), late);
  }
  inheritance.input.tasks[0].priority = 1;
  assert.equal(report.experiments.inversion.tradeoff.scenario.tasks[0].priority, 30);
});

test('the study view refuses invalid counts, corrupted inputs and cases without the tradeoff', () => {
  for (const mutate of [
    (s) => s.workloads++,
    (s) => (s.before.firstThreadMisses = -1),
    (s) => (s.after.missedDeadlines = '2721'),
    (s) => s.newlyMissedOtherDeadlines++,
    (s) => (s.tradeoff.caseNumber = 0),
    (s) => (s.tradeoff.scenario.tasks[1].name = '<svg>'),
    (s) => (s.tradeoff.scenario = preset()),
    (s) => (s.tradeoff.scenario = preset('preemption')),
  ]) {
    const damaged = structuredClone(report);
    mutate(damaged.experiments.inversion);
    assert.throws(() => studyExamples(damaged));
  }
});

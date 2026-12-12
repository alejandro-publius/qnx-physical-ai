import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { runStudy, verifySchedule } from '../scripts/scheduler-study.mjs';
import { preset, simulate } from '../web/scheduler.mjs';

test('seeded CLI report matches both analytical timing families and published counts', () => {
  const file = fileURLToPath(new URL('../scripts/scheduler-study.mjs', import.meta.url));
  const report = JSON.parse(execFileSync(process.execPath, [file], { encoding: 'utf8' }));
  assert.deepEqual(runStudy(), report);
  assert.equal(report.seed, 1364088840);
  assert.equal(report.workloads, 4096);
  assert.equal(report.schedules, 8192);
  assert.equal(report.checkedMilliseconds, 147262);
  const { inversion, preemption } = report.experiments;
  for (const [study, before, after, newlyLate] of [
    [inversion, [693, 2532, 1679], [414, 2721, 1721], 468],
    [preemption, [431, 1591, 1205], [143, 1541, 1198], 238],
  ]) {
    assert.equal(study.workloads, 2048);
    for (const [policy, counts] of [
      [study.before, before],
      [study.after, after],
    ]) {
      assert.equal(policy.tasks, 6144);
      assert.deepEqual(
        [policy.firstThreadMisses, policy.missedDeadlines, policy.workloadsWithMisses],
        counts,
      );
    }
    assert.equal(study.firstThreadDeadlinesRecovered, before[0] - after[0]);
    assert.equal(study.newlyMissedOtherDeadlines, newlyLate);
    assert.equal(after[1] - before[1], newlyLate - study.firstThreadDeadlinesRecovered);
  }
});

test('independent interval oracle detects corrupted execution, lock, state and deadline data', () => {
  const input = preset();
  const actual = simulate(input, true);
  verifySchedule(input, true, actual);
  for (const [mutate, expected] of [
    [(r) => r.frames.pop(), /duration/],
    [(r) => (r.frames[2].running = 1), /CPU assignment/],
    [(r) => (r.frames[1].owner = null), /mutex owner/],
    [(r) => (r.frames[2].priority[2] = 10), /effective priority/],
    [(r) => (r.frames[5].priority[2] = 30), /effective priority/],
    [(r) => (r.frames[2].states[0] = 'ready'), /thread state/],
    [(r) => r.tasks[0].finish++, /finish/],
    [(r) => r.tasks[0].blocked--, /mutex wait/],
    [(r) => r.tasks[0].slack++, /deadline margin/],
  ]) {
    const copy = structuredClone(actual);
    mutate(copy);
    assert.throws(() => verifySchedule(input, true, copy), expected);
  }
});

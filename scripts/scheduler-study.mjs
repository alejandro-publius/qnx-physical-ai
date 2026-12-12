// A reproducible check of two constructed timing families. The expected CPU
// intervals follow from the input durations, without simulating a ready queue.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { preset, simulate } from '../web/scheduler.mjs';

const seed = 0x514e5808;
const samples = 2048;

function workload(experiment, pick) {
  const scenario = preset(experiment);
  const [target, rival, background] = scenario.tasks;
  target.cpu = pick(1, 5);
  rival.cpu = pick(4, 12);
  if (experiment === 'inversion') {
    // The rival interrupts the owner before unlock. The target arrives
    // during that interruption and immediately tries to lock the mutex.
    rival.release = pick(1, 4);
    target.release = rival.release + pick(1, rival.cpu - 1);
    target.lock = pick(1, target.cpu);
    background.lock = rival.release + pick(1, 7);
    background.cpu = background.lock + pick(1, 6);
  } else {
    target.release = pick(1, rival.cpu - 1);
    background.release = pick(0, rival.cpu);
    background.cpu = pick(1, 7);
  }
  for (const task of scenario.tasks) task.deadline = pick(1, 30);
  return scenario;
}

function intervals({ experiment, tasks }, after) {
  const [target, rival, background] = tasks;
  const total = target.cpu + rival.cpu + background.cpu;
  // Each pair is [thread index, exclusive end time].
  if (experiment === 'preemption') {
    const both = rival.cpu + target.cpu;
    return after
      ? [
          [1, target.release],
          [0, target.release + target.cpu],
          [1, both],
          [2, total],
        ]
      : [
          [1, rival.cpu],
          [0, both],
          [2, total],
        ];
  }
  const unlock = after
    ? target.release + background.lock - rival.release
    : background.lock + rival.cpu;
  return after
    ? [
        [2, rival.release],
        [1, target.release],
        [2, unlock],
        [0, unlock + target.cpu],
        [1, background.lock + rival.cpu + target.cpu],
        [2, total],
      ]
    : [
        [2, rival.release],
        [1, rival.release + rival.cpu],
        [2, unlock],
        [0, unlock + target.cpu],
        [2, total],
      ];
}

// This oracle applies only to the two families above, not arbitrary scenarios.
export function verifySchedule(scenario, after, actual) {
  const spans = intervals(scenario, after);
  const { tasks, experiment } = scenario;
  const inversion = experiment === 'inversion';
  const start = (index) => spans[spans.findIndex(([i]) => i === index) - 1]?.[1] ?? 0;
  const finish = tasks.map((_, i) => spans.findLast(([running]) => running === i)[1]);
  const unlock = start(0);
  assert.equal(actual.frames.length, spans.at(-1)[1], 'duration');
  assert.equal(actual.tasks.length, 3, 'thread count');
  const base = tasks.map((t) => t.priority);
  if (after && !inversion) base[0] = base[1] + 1;
  tasks.forEach((t, i) => {
    const job = actual.tasks[i];
    const blocked = inversion && i === 0 ? unlock - t.release : 0;
    assert.equal(job.priority, base[i], 'base priority');
    assert.equal(job.start, start(i), 'first CPU use');
    assert.equal(job.finish, finish[i], 'finish');
    assert.equal(job.response, finish[i] - t.release, 'response');
    assert.equal(job.blocked, blocked, 'mutex wait');
    assert.equal(job.ready, finish[i] - t.release - t.cpu - blocked, 'ready time');
    assert.equal(job.due, t.release + t.deadline, 'deadline');
    assert.equal(job.slack, t.release + t.deadline - finish[i], 'deadline margin');
  });
  for (let time = 0; time < actual.frames.length; time++) {
    const frame = actual.frames[time];
    const [running] = spans.find(([, end]) => time < end);
    const blocked = inversion && time >= tasks[0].release && time < unlock;
    let owner = null;
    if (inversion && time < unlock) owner = 2;
    else if (inversion && time < unlock + tasks[0].lock) owner = 0;
    assert.equal(frame.time, time, 'time');
    assert.equal(frame.running, running, 'CPU assignment');
    assert.equal(frame.owner, owner, 'mutex owner');
    tasks.forEach((t, i) => {
      let state = 'ready';
      if (running === i) state = 'running';
      else if (t.release > time) state = 'pending';
      else if (time >= finish[i]) state = 'done';
      else if (blocked && i === 0) state = 'blocked';
      assert.equal(frame.states[i], state, 'thread state');
      const priority = i === 2 && blocked && after ? base[0] : base[i];
      assert.equal(frame.priority[i], priority, 'effective priority');
    });
  }
}

function counters(policy) {
  return {
    policy,
    tasks: samples * 3,
    missedDeadlines: 0,
    firstThreadMisses: 0,
    workloadsWithMisses: 0,
  };
}

function count(totals, { tasks }) {
  const misses = tasks.filter((task) => task.slack < 0).length;
  totals.missedDeadlines += misses;
  if (tasks[0].slack < 0) totals.firstThreadMisses++;
  if (misses) totals.workloadsWithMisses++;
}

export function runStudy() {
  let state = seed;
  const pick = (min, max) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return min + Math.floor((state / 2 ** 32) * (max - min + 1));
  };
  const report = {
    schema: 'qnx-hub/scheduler-study/v1',
    model: 'Constructed single-CPU workloads in simulated milliseconds. No target measurements.',
    seed,
    workloads: 0,
    schedules: 0,
    checkedMilliseconds: 0,
    experiments: {},
  };
  for (const experiment of ['inversion', 'preemption']) {
    const inversion = experiment === 'inversion';
    const totals = {
      workloads: samples,
      before: counters(inversion ? 'no inheritance' : 'base priorities'),
      after: counters(inversion ? 'priority inheritance' : 'promote first thread'),
      firstThreadDeadlinesRecovered: 0,
      newlyMissedOtherDeadlines: 0,
    };
    for (let i = 0; i < samples; i++) {
      const input = workload(experiment, pick);
      const before = simulate(input);
      const after = simulate(input, true);
      try {
        verifySchedule(input, false, before);
        verifySchedule(input, true, after);
      } catch (cause) {
        throw Error(`Mismatch in ${experiment} case ${i + 1} · ${JSON.stringify(input)}`, {
          cause,
        });
      }
      count(totals.before, before);
      count(totals.after, after);
      if (before.tasks[0].slack < 0 && after.tasks[0].slack >= 0)
        totals.firstThreadDeadlinesRecovered++;
      for (const j of [1, 2]) {
        if (before.tasks[j].slack < 0 || after.tasks[j].slack >= 0) continue;
        totals.newlyMissedOtherDeadlines++;
        if (
          !totals.tradeoff &&
          before.tasks[0].slack < 0 &&
          after.tasks[0].slack >= 0 &&
          before.tasks[2].slack >= 0 &&
          after.tasks[2].slack >= 0
        )
          totals.tradeoff = { caseNumber: i + 1, scenario: input };
      }
      report.workloads++;
      report.schedules += 2;
      report.checkedMilliseconds += before.frames.length + after.frames.length;
    }
    report.experiments[experiment] = totals;
  }
  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log(JSON.stringify(runStudy(), null, 2));

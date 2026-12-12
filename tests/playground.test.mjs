import { strict as assert } from 'node:assert';
import test from 'node:test';
import { preset, simulate, validateScenario } from '../web/scheduler.mjs';

test('inversion delays a blocked control thread until after its deadline', () => {
  const input = preset('inversion');
  const { tasks, frames } = simulate(input);
  assert.deepEqual(
    frames.map((f) => f.running),
    [2, 1, 1, 1, 1, 1, 1, 2, 2, 2, 0, 0, 2],
  );
  assert.equal(frames[1].owner, 2);
  assert.deepEqual(frames[2].states, ['blocked', 'running', 'ready']);
  assert.equal(frames[2].priority[2], 10);
  assert.equal(tasks[0].blocked, 8);
  assert.equal(tasks[0].finish, 12);
  assert.equal(tasks[0].response, 10);
  assert.equal(tasks[0].due, 9);
  assert.equal(tasks[0].slack, -3);
});

test('inheritance boosts only the owner while the mutex is contested', () => {
  const { tasks, frames } = simulate(preset(), true);
  assert.deepEqual(
    frames.map((f) => f.running),
    [2, 1, 2, 2, 2, 0, 0, 1, 1, 1, 1, 1, 2],
  );
  assert.deepEqual(
    frames.slice(1, 6).map((f) => f.priority[2]),
    [10, 30, 30, 30, 10],
  );
  assert.deepEqual(
    frames.slice(4, 7).map((f) => f.owner),
    [2, 0, null],
  );
  assert.equal(tasks[0].blocked, 3);
  assert.equal(tasks[0].finish, 7);
  assert.equal(tasks[0].response, 5);
  assert.equal(tasks[0].slack, 2);
  assert.equal(tasks[1].ready, 5);
  assert.ok(tasks.every((t) => t.slack >= 0));
});

test('a higher priority can shift a deadline miss to another thread', () => {
  const input = preset('preemption');
  const before = simulate(input);
  const after = simulate(input, true);
  assert.deepEqual(
    before.tasks.map((t) => t.slack),
    [-4, 1, 2],
  );
  assert.deepEqual(
    after.tasks.map((t) => t.slack),
    [1, -2, 2],
  );
  assert.equal(before.frames[2].running, 1);
  assert.equal(after.frames[2].running, 0);
  assert.equal(after.tasks[0].priority, 26);
  assert.ok(after.frames.every((f) => f.owner === null));
  assert.deepEqual(input, preset('preemption'));
  input.tasks[0].priority = 40;
  assert.deepEqual(simulate(input, true), simulate(input));
});

test('idle gaps, FIFO ties and an exact deadline survive a higher-priority interruption', () => {
  const input = preset('preemption');
  input.tasks = [
    { name: 'A', priority: 1, release: 2, cpu: 2, lock: 0, deadline: 3 },
    { name: 'B', priority: 1, release: 2, cpu: 1, lock: 0, deadline: 4 },
    { name: 'C', priority: 3, release: 3, cpu: 1, lock: 0, deadline: 1 },
  ];
  const { tasks, frames } = simulate(input);
  assert.deepEqual(
    frames.map((f) => f.running),
    [null, null, 0, 2, 0, 1],
  );
  assert.ok(tasks.every((t) => t.slack === 0));
  input.tasks[2].release = 7;
  assert.deepEqual(
    simulate(input).frames.map((f) => f.running),
    [null, null, 0, 0, 1, null, null, 2],
  );
});

test('two waiters donate the maximum priority, then get the mutex in priority order', () => {
  const input = preset();
  input.tasks[1].lock = 1;
  const { frames } = simulate(input, true);
  assert.deepEqual(frames[2].states, ['blocked', 'blocked', 'running']);
  assert.deepEqual(
    frames.slice(0, 5).map((f) => f.priority[2]),
    [10, 20, 30, 30, 10],
  );
  assert.deepEqual(
    frames.slice(3, 8).map((f) => f.owner),
    [2, 0, 1, 1, null],
  );
});

test('JSON scenarios contain data only, survive a round trip and reject unsafe or invalid fields', () => {
  const input = preset();
  const checked = validateScenario(JSON.parse(JSON.stringify(input)));
  assert.deepEqual(checked, input);
  assert.notEqual(checked.tasks[0], input.tasks[0]);
  assert.throws(() => preset('invalid'));
  for (const invalid of [
    null,
    [],
    {},
    { ...input, schema: 'x' },
    { ...input, experiment: 'x' },
    { ...input, report: {} },
    { ...input, tasks: input.tasks.slice(0, 2) },
    { ...input, tasks: Array(3) },
  ])
    assert.throws(() => validateScenario(invalid));
  for (const patch of [
    { priority: 0 },
    { priority: 61 },
    { cpu: 0 },
    { cpu: '2' },
    { cpu: 1.5 },
    { lock: 3 },
    { lock: -1 },
    { release: -0 },
    { release: 21 },
    { deadline: 81 },
    { deadline: Infinity },
    { name: 'VIDEO' },
    { name: '<script>' },
    { name: '' },
    { name: 'LongThreadName' },
    { command: 'x' },
    { finish: 1 },
  ]) {
    const copy = preset();
    Object.assign(copy.tasks[0], patch);
    assert.throws(() => simulate(copy));
  }
});

test('bounded simulations conserve work and account for every released millisecond', () => {
  let seed = 42;
  function pick(max) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % max;
  }
  for (let i = 0; i < 300; i++) {
    const input = preset(i % 2 ? 'inversion' : 'preemption');
    for (const task of input.tasks) {
      task.priority = 1 + pick(4);
      task.release = pick(21);
      task.cpu = 1 + pick(20);
      task.lock = pick(task.cpu + 1);
      task.deadline = 1 + pick(80);
    }
    const before = simulate(input);
    const after = simulate(input, true);
    assert.equal(before.frames.length, after.frames.length);
    assert.deepEqual(before, simulate(input));
    for (const { tasks, frames } of [before, after]) {
      assert.ok(frames.length <= 80);
      tasks.forEach((t, index) => {
        assert.equal(t.cpu, frames.filter((f) => f.running === index).length);
        assert.equal(t.lock, frames.filter((f) => f.running === index && f.owner === index).length);
        assert.equal(t.response, t.cpu + t.ready + t.blocked);
        assert.equal(t.slack, t.deadline - t.response);
      });
      for (const f of frames) {
        assert.equal(f.states.filter((s) => s === 'running').length, f.running === null ? 0 : 1);
        if (f.states.includes('blocked')) assert.notEqual(f.owner, null);
        f.states.forEach((state, index) => {
          if (state === 'ready') assert.ok(f.priority[index] <= f.priority[f.running]);
        });
      }
    }
  }
});

test('rejects non-data properties and sparse arrays without invoking accessors', () => {
  const input = preset();
  let reads = 0;
  for (const [target, field] of [
    [input, 'experiment'],
    [input.tasks, 0],
    [input.tasks[0], 'name'],
  ]) {
    const original = Object.getOwnPropertyDescriptor(target, field);
    Object.defineProperty(target, field, {
      enumerable: true,
      get() {
        reads++;
        return original.value;
      },
    });
    assert.throws(() => validateScenario(input));
    Object.defineProperty(target, field, original);
  }
  assert.equal(reads, 0);
  const extra = preset();
  extra.tasks[Symbol('extra')] = 'x';
  assert.throws(() => validateScenario(extra));
});

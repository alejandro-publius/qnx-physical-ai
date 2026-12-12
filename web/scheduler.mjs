import { requireRecord } from '../replay/model.mjs';

// Discrete teaching model. One CPU, three one-shot jobs, one shared mutex.
// Each job locks for its first "lock" units of CPU work, if any.
const schema = 'qnx-hub/scheduler/v1';
export const limits = {
  priority: [1, 60],
  release: [0, 20],
  cpu: [1, 20],
  lock: [0, 20],
  deadline: [1, 80],
};

export function preset(experiment = 'inversion') {
  if (experiment === 'inversion') {
    return {
      schema,
      experiment,
      tasks: [
        { name: 'Control', priority: 30, release: 2, cpu: 2, lock: 1, deadline: 7 },
        { name: 'Video', priority: 20, release: 1, cpu: 6, lock: 0, deadline: 13 },
        { name: 'Logger', priority: 10, release: 0, cpu: 5, lock: 4, deadline: 15 },
      ],
    };
  }
  if (experiment === 'preemption') {
    return {
      schema,
      experiment,
      tasks: [
        { name: 'Sensor', priority: 15, release: 2, cpu: 3, lock: 0, deadline: 4 },
        { name: 'Encoder', priority: 25, release: 0, cpu: 7, lock: 0, deadline: 8 },
        { name: 'Metrics', priority: 10, release: 1, cpu: 3, lock: 0, deadline: 14 },
      ],
    };
  }
  throw Error('Choose the inversion or preemption experiment.');
}

export function validateScenario(input) {
  requireRecord(input, ['schema', 'experiment', 'tasks'], 'scheduler scenario');
  if (input.schema !== schema)
    throw Error('Expected a QNX Hub scheduler v1 scenario with only schema, experiment and tasks.');
  const { experiment, tasks } = input;
  if (!['inversion', 'preemption'].includes(experiment))
    throw Error('Choose the inversion or preemption experiment.');
  if (
    !Array.isArray(tasks) ||
    Object.getPrototypeOf(tasks) !== Array.prototype ||
    tasks.length !== 3 ||
    Reflect.ownKeys(tasks).length !== 4
  )
    throw Error('The model needs three threads.');
  const names = new Set();
  const checked = [0, 1, 2].map((index) => {
    const entry = Object.getOwnPropertyDescriptor(tasks, index);
    if (!entry?.enumerable || !Object.hasOwn(entry, 'value')) throw Error('Invalid thread entry.');
    const task = entry.value;
    requireRecord(task, ['name', ...Object.keys(limits)], `thread ${index + 1}`);
    const { name, priority, release, cpu, lock, deadline } = task;
    if (
      typeof name !== 'string' ||
      !/^[A-Za-z][A-Za-z0-9_-]{0,11}$/.test(name) ||
      names.has(name.toLowerCase())
    )
      throw Error(
        'Use distinct thread names of 1–12 letters, digits, underscores or hyphens, starting with a letter.',
      );
    names.add(name.toLowerCase());
    for (const [field, [min, max]] of Object.entries(limits)) {
      const n = task[field];
      if (!Number.isInteger(n) || Object.is(n, -0) || n < min || n > max)
        throw Error(`${name} needs a whole number from ${min} to ${max} for ${field}.`);
    }
    if (lock > cpu) throw Error(`${name} cannot hold the mutex for more than its CPU time.`);
    return { name, priority, release, cpu, lock, deadline };
  });
  return { schema, experiment, tasks: checked };
}

export function simulate(input, after = false) {
  const { experiment, tasks } = validateScenario(input);
  const inherit = experiment === 'preemption' || after;
  if (experiment === 'preemption' && after)
    tasks[0].priority = Math.max(tasks[0].priority, tasks[1].priority + 1, tasks[2].priority + 1);

  const frames = [];
  const work = tasks.map(() => 0);
  const order = tasks.map(() => null);
  const waiting = new Set();
  let sequence = 0;
  let owner = null;
  for (const task of tasks) {
    task.due = task.release + task.deadline;
    task.blocked = task.ready = 0;
  }

  for (let time = 0; tasks.some((task) => task.finish == null); time++) {
    tasks.forEach((task, i) => {
      if (task.release === time) order[i] = sequence++;
    });
    const priority = tasks.map((task) => task.priority);
    const states = tasks.map((task, i) => {
      if (task.finish != null) return 'done';
      if (task.release > time) return 'pending';
      return waiting.has(i) ? 'blocked' : 'ready';
    });

    // A failed lock attempt costs no simulated time. Re-select immediately,
    // including any new donation. A preempted job retains its FIFO position.
    let running;
    while (true) {
      if (inherit && owner !== null)
        for (const i of waiting) priority[owner] = Math.max(priority[owner], priority[i]);
      running = null;
      states.forEach((state, i) => {
        if (state !== 'ready') return;
        if (
          running === null ||
          priority[i] > priority[running] ||
          (priority[i] === priority[running] && order[i] < order[running])
        )
          running = i;
      });
      if (running === null || work[running] >= tasks[running].lock) break;
      if (owner === null) owner = running;
      if (owner === running) break;
      waiting.add(running);
      states[running] = 'blocked';
    }
    if (running !== null) states[running] = 'running';
    frames.push({ time, running, owner, states, priority });
    states.forEach((state, i) => {
      if (state === 'ready' || state === 'blocked') tasks[i][state]++;
    });
    if (running === null) continue;
    const job = tasks[running];
    job.start ??= time;
    work[running]++;
    if (work[running] === job.lock) {
      // Direct handoff on the boundary. Equal-priority waiters keep request order.
      owner = null;
      for (const i of waiting)
        if (owner === null || tasks[i].priority > tasks[owner].priority) owner = i;
      if (owner !== null) {
        waiting.delete(owner);
        order[owner] = sequence++;
      }
    }
    if (work[running] === job.cpu) {
      job.finish = time + 1;
      job.response = job.finish - job.release;
      job.slack = job.due - job.finish;
    }
  }
  return { tasks, frames };
}

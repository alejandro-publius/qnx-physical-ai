import { icon } from './icons.mjs';
import { limits, preset, simulate, validateScenario } from './scheduler.mjs';

const fields = {
  priority: 'Priority',
  release: 'Release',
  cpu: 'CPU',
  lock: 'Lock',
  deadline: 'Due in',
};
const slack = (n) => (n === 0 ? 'On time' : `${Math.abs(n)} ms ${n < 0 ? 'late' : 'spare'}`);
const result = (task) =>
  `<span class="${task.slack < 0 ? 'pg-late' : 'pg-met'}">${slack(task.slack)}</span>`;

// Only validated, restricted names and numeric simulation data enter templates.
function editor(tasks) {
  return tasks
    .map(
      (t, i) => `<fieldset><legend>${t.name}</legend>
    ${Object.entries(fields)
      .map(([key, label]) => {
        const [min, max] = limits[key];
        return `<label>${label}<input id="pg-${i}-${key}" aria-label="${t.name} ${label}"
        type="number" value="${t[key]}" min="${min}" max="${max}" required></label>`;
      })
      .join('')}
  </fieldset>`,
    )
    .join('');
}

function table(before, after) {
  return `<table aria-label="Simulated thread results in milliseconds">
    <thead><tr><th>Thread</th><th>Before</th><th>After</th></tr></thead>
    <tbody>${before.tasks
      .map(
        (task, i) => `
      <tr><th scope="row">${task.name}<small>Due at ${task.due} ms</small></th>
      ${[task, after.tasks[i]]
        .map(
          (t) => `<td><strong>${t.finish} ms</strong> ${result(t)}
        <small>${t.response} ms response · ${t.blocked} ms blocked</small></td>`,
        )
        .join('')}</tr>`,
      )
      .join('')}
    </tbody></table>`;
}

// Use proportional SVG coordinates so the plot never needs a horizontal scrollbar.
function timeline({ frames, tasks }) {
  const end = frames.length;
  const x = (n) => (100 * n) / end + '%';
  const marks = Math.min(end, 6);
  const ticks = Array.from({ length: marks + 1 }, (_, i) => Math.round((i * end) / marks));
  const axis = ticks
    .map(
      (n, i) => `<text x="${x(n)}" y="15"
    text-anchor="${i === 0 ? 'start' : i === marks ? 'end' : 'middle'}">${n}</text>
    <line class="pg-grid" x1="${x(n)}" x2="${x(n)}" y1="23" y2="168"/>`,
    )
    .join('');
  const lanes = tasks
    .map((task, i) => {
      const y = 32 + i * 50;
      const bars = [];
      for (let t = 0; t < end; ) {
        const state = frames[t].states[i];
        let right = t + 1;
        while (right < end && frames[right].states[i] === state) right++;
        if (state !== 'pending' && state !== 'done')
          bars.push(`<rect class="pg-${state}" x="${x(t)}" y="${y}" width="${x(
            right - t,
          )}" height="27" rx="3">
          <title>${task.name} · ${state} · ${t}–${right} ms</title></rect>`);
        t = right;
      }
      const start = frames.findIndex((f) => f.owner === i);
      const last = frames.findLastIndex((f) => f.owner === i);
      if (start >= 0)
        bars.push(
          `<rect class="pg-lock" x="${x(start)}" width="${x(last - start + 1)}" y="${
            y + 30
          }" height="3" rx="1"/>`,
        );
      if (task.due <= end)
        bars.push(
          `<line class="pg-deadline" x1="${x(task.due)}" x2="${x(task.due)}" y1="${y - 6}" y2="${
            y + 31
          }"/>`,
        );
      return `<rect class="pg-track" x="0" y="${y}" width="100%" height="27" rx="3"/>${bars.join(
        '',
      )}`;
    })
    .join('');
  return `<div class="pg-labels"><span>Time (ms)</span>
    ${tasks.map((t, i) => `<div>${t.name}<small id="pg-state-${i}"></small></div>`).join('')}</div>
    <svg id="pg-plot" width="100%" height="174" aria-hidden="true">
      <defs><pattern id="pg-hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
        <rect width="7" height="7" fill="#6e4b32"/><rect width="3" height="7" fill="#ffbb75"/>
      </pattern></defs>
      ${axis}${lanes}
      <rect id="pg-cursor" y="23" height="147" width="${x(1)}" rx="4"/>
    </svg>`;
}

function explain({ tasks, frames }, time) {
  const { running, owner, states, priority } = frames[time];
  if (running === null) return 'The CPU is idle until a thread is released.';
  const job = tasks[running];
  const waiting = tasks.filter((_, i) => states[i] === 'blocked');
  const lines = [];
  if (waiting.length) {
    const holder = tasks[owner];
    lines.push(
      `${waiting.map((t) => t.name).join(' and ')} ${waiting.length > 1 ? 'wait' : 'waits'} for ${
        holder.name
      } to unlock.`,
    );
    if (priority[owner] > holder.priority)
      lines.push(`${holder.name} inherits P${priority[owner]} until it unlocks.`);
    if (running !== owner)
      lines.push(
        `${job.name} runs ahead of ${holder.name} (P${priority[owner]}), extending the wait.`,
      );
    else lines.push(`${holder.name} works through the critical section.`);
  } else {
    if (owner !== null) lines.push(`${tasks[owner].name} holds the mutex.`);
    const other = frames[time - 1]?.running;
    if (other != null && other !== running && states[other] === 'ready')
      lines.push(`${job.name} preempts ${tasks[other].name} (P${priority[other]}).`);
    else {
      const ready = tasks.filter((_, i) => states[i] === 'ready');
      if (ready.length)
        lines.push(
          `Ready to run · ${ready.map((t) => t.name + ' (P' + t.priority + ')').join(', ')}.`,
        );
      else lines.push('No other thread is ready.');
    }
  }
  if (job.finish === time + 1) lines.push(`${job.name} finishes at ${job.finish} ms.`);
  for (const task of tasks)
    if (task.due === time + 1 && task.slack < 0)
      lines.push(`${task.name} misses its deadline at ${task.due} ms.`);
  return lines.join(' ');
}

// The sample is fixed. Rerun just the selected inputs when moving from the
// study to the editor, keeping sample totals separate from an edited schedule.
export function studyExamples(report) {
  if (report?.schema !== 'qnx-hub/scheduler-study/v1') throw Error('Unknown study format.');
  return ['inversion', 'preemption'].map((experiment) => {
    const sample = report.experiments[experiment];
    const { before, after, workloads, tradeoff } = sample;
    const { caseNumber } = tradeoff;
    const input = validateScenario(tradeoff.scenario);
    if (
      input.experiment !== experiment ||
      workloads !== 2048 ||
      !Number.isInteger(caseNumber) ||
      caseNumber < 1 ||
      caseNumber > workloads
    )
      throw Error('Invalid study case.');
    for (const row of [before, after]) {
      if (
        row.tasks !== workloads * 3 ||
        !Number.isInteger(row.firstThreadMisses) ||
        row.firstThreadMisses < 0 ||
        row.firstThreadMisses > workloads ||
        !Number.isInteger(row.missedDeadlines) ||
        row.missedDeadlines < row.firstThreadMisses ||
        row.missedDeadlines > row.tasks
      )
        throw Error('Invalid study counts.');
    }
    const base = simulate(input).tasks;
    const changed = simulate(input, true).tasks;
    if (base[0].slack >= 0 || changed[0].slack < 0 || base[1].slack < 0 || changed[1].slack >= 0)
      throw Error('The case does not reproduce a deadline tradeoff.');
    const recovered = before.firstThreadMisses - after.firstThreadMisses;
    const other = after.missedDeadlines - before.missedDeadlines + recovered;
    if (
      recovered < 0 ||
      other < 0 ||
      recovered !== sample.firstThreadDeadlinesRecovered ||
      other !== sample.newlyMissedOtherDeadlines
    )
      throw Error('Inconsistent study totals.');
    return { input, before, after, recovered, other, caseNumber };
  });
}

function studyPanel(examples) {
  const number = (n) => n.toLocaleString('en-US');
  return `<h2>Who misses a deadline?</h2>
    <p>Each experiment compares 2,048 simulated workloads before and after the change. These fixed samples stay the same when you edit the timeline.</p>
    <div class="pg-examples">${examples
      .map(({ input, before, after, recovered, other, caseNumber }, i) => {
        const [first, rival] = input.tasks;
        return `<article>
        <h3>${i ? 'Promote ' + first.name : 'Enable priority inheritance'}</h3>
        <div class="row spread wrap"><span>${first.name} misses</span><strong>${number(before.firstThreadMisses)} → ${number(after.firstThreadMisses)}</strong></div>
        <div class="row spread wrap"><span>All thread misses</span><strong>${number(before.missedDeadlines)} → ${number(after.missedDeadlines)}</strong></div>
        <p>${first.name} met ${number(recovered)} more deadlines. ${rival.name} missed ${number(other)} more.</p>
        <button class="ghost-blue" data-pg="${i ? 'promotion' : 'tradeoff'}">Explore case ${caseNumber} ${icon('arrow', 16)}</button>
      </article>`;
      })
      .join('')}</div>
    <p>Each sample has 6,144 jobs. Deadlines vary independently of priority. These counts describe the sample alone.</p>`;
}

export function mountPlayground({ main, scenario, study }) {
  const root = document.createElement('section');
  root.className = 'playground';
  root.innerHTML = `
    <div class="page-title">
      <div><div class="kicker">Playground · Browser simulation</div>
        <h1>Scheduling playground</h1>
        <p>Step through a single CPU and see which threads meet their deadlines.</p></div>
      <div class="row wrap">
        <input id="pg-file" type="file" accept=".json,application/json" hidden>
        <button data-pg="import">${icon('fileup', 16)} Import JSON</button>
        <button data-pg="export" class="blue">${icon('download', 16)} Export scenario</button>
      </div>
    </div>
    <p id="pg-notice" role="status"></p>
    <div class="pg-layout">
      <section class="pg-stage" aria-label="Simulated schedule">
        <div class="row spread wrap"><h2>CPU timeline</h2><span id="pg-due"></span></div>
        <div class="pg-compare" role="group" aria-label="Schedule to inspect">
          <button data-pg="before"></button><button data-pg="after"></button>
        </div>
        <div id="pg-chart"></div>
        <div class="pg-key" aria-hidden="true"><span>Running</span><span>Ready</span><span>Blocked</span><span>Holds mutex</span><span>Deadline</span></div>
        <div class="pg-transport row wrap">
          <button data-pg="play"></button>
          <button data-pg="prev" aria-label="Previous millisecond">${icon('left', 16)}</button>
          <button data-pg="step">Step ${icon('arrow', 16)}</button>
          <input type="range" id="pg-time" aria-label="Inspect millisecond" min="0">
          <span id="pg-clock"></span>
        </div>
        <div id="pg-inspect" aria-live="polite" aria-atomic="true"></div>
      </section>
      <section class="block pg-config" aria-label="Simulation inputs">
        <div class="row spread"><h2>Experiment</h2>
          <button class="plain" data-pg="reset">${icon('history', 15)} Reset</button></div>
        <select id="pg-scenario" aria-label="Experiment">
          <option value="inversion">Priority inversion</option>
          <option value="preemption">Priority &amp; preemption</option>
        </select>
        <p id="pg-lesson"></p>
        <div id="pg-inputs"></div>
        <p id="pg-error" role="alert"></p>
        <p>Higher priorities run first. Times are in ms. <b>Lock</b> covers the first part of CPU work. <b>Due in</b> counts from release.</p>
        <button class="ghost-blue" data-pg="jump"></button>
      </section>
    </div>
    <section class="block pg-summary">
      <div class="row spread wrap"><h2>Deadline comparison</h2><p id="pg-delta" role="status"></p></div>
      <div id="pg-results"></div>
      <p>Response time runs from release to finish. Blocked time counts only waits for the mutex.</p>
    </section>
    <section class="block" id="pg-study" hidden></section>
    <details class="block pg-model"><summary>How the model relates to QNX 8</summary>
      <p>Each thread has one job. The highest effective priority runs first. Ties use FIFO order, with simultaneous releases in input order.
        A preempted thread keeps its place. Deadlines mark results and never change dispatch.</p>
      <p>The model grants the shared mutex to the highest-priority waiter at unlock. QNX 8 mutexes use priority inheritance by default.
        The run without inheritance illustrates what happens when the owner gets no boost.</p>
      <p>These are simulated milliseconds. The model omits context switch cost, multiple CPUs, interrupts, nested locks, IPC and time slicing.
        Measure your application on the target to establish real timing.</p>
      <div class="row wrap"><a href="https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.prog/topic/overview_PRIOR.html" target="_blank" rel="noopener noreferrer">QNX scheduling ↗</a>
        <a href="https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/p/pthread_mutex_lock.html" target="_blank" rel="noopener noreferrer">QNX mutexes ↗</a></div>
    </details>`;
  main.replaceChildren(root);
  const el = (id) => root.querySelector('#pg-' + id);
  const button = (name) => root.querySelector(`[data-pg="${name}"]`);
  let config,
    before,
    after,
    current,
    time,
    split,
    timer,
    revision = 0;

  function inspect(t) {
    time = Math.max(0, Math.min(t, current.frames.length - 1));
    const frame = current.frames[time];
    const { states, running, priority } = frame;
    el('cursor').setAttribute('x', (100 * time) / current.frames.length + '%');
    el('time').value = time;
    el('time').setAttribute('aria-valuetext', `${time} to ${time + 1} milliseconds`);
    el('clock').textContent = `${time}–${time + 1} ms`;
    button('prev').disabled = time === 0;
    button('step').disabled = time === current.frames.length - 1;
    states.forEach((state, i) => {
      el('state-' + i).textContent = `P${priority[i]} · ${state}`;
    });
    const title =
      running === null ? 'Idle' : `${current.tasks[running].name} runs at P${priority[running]}`;
    el('inspect').innerHTML = `<strong>${title}</strong><p>${explain(current, time)}</p>`;
  }

  function pause() {
    clearInterval(timer);
    timer = null;
    button('play').innerHTML = icon('play', 14, true) + ' Play';
    el('inspect').setAttribute('aria-live', 'polite');
  }

  function select(run) {
    pause();
    current = run;
    button('before').setAttribute('aria-pressed', run === before);
    button('after').setAttribute('aria-pressed', run === after);
    el('time').max = current.frames.length - 1;
    el('chart').innerHTML = timeline(current);
    inspect(time);
  }

  function compare(next, restart) {
    revision++;
    config = next;
    const showAfter = !restart && current === after;
    before = simulate(config);
    after = simulate(config, true);
    const base = before.tasks[0],
      changed = after.tasks[0];
    const inversion = config.experiment === 'inversion';
    split = before.frames.findIndex((f, t) => f.running !== after.frames[t].running);
    if (restart) {
      el('scenario').value = config.experiment;
      el('inputs').innerHTML = editor(config.tasks);
      time = split >= 0 ? split : base.release;
    }
    el('error').textContent = '';
    button('export').disabled = false;
    el('due').textContent = `${base.name} due at ${base.due} ms`;
    el('lesson').textContent = inversion
      ? 'Compare a mutex without inheritance to the QNX 8 default. With inheritance, the owner can borrow a waiting thread’s priority until unlock.'
      : `Compare the original priorities to putting ${base.name} first (P${changed.priority}). Look for a deadline another thread might miss. Both runs use inheritance.`;
    const variant = (label, t) =>
      `<span>${label}</span><span><strong>${t.finish} ms</strong> ${result(t)}</span>`;
    button('before').innerHTML = variant(inversion ? 'No inheritance' : 'Base priorities', base);
    button('after').innerHTML = variant(
      inversion ? 'Priority inheritance' : `${base.name} at P${changed.priority}`,
      changed,
    );
    button('jump').disabled = split < 0;
    button('jump').textContent =
      split < 0 ? 'Same CPU order in both runs' : `First change in CPU order · ${split} ms`;
    const delta = base.finish - changed.finish;
    el('delta').textContent =
      delta === 0
        ? `${base.name} finishes at the same time`
        : `${base.name} finishes ${Math.abs(delta)} ms ${delta > 0 ? 'earlier' : 'later'}`;
    el('results').innerHTML = table(before, after);
    select(showAfter ? after : before);
  }

  function load(next) {
    el('notice').textContent = '';
    compare(validateScenario(next), true);
  }
  function edit() {
    pause();
    revision++;
    el('notice').textContent = '';
    const tasks = config.tasks.map(({ name }, i) => {
      const task = { name };
      for (const key of Object.keys(fields)) task[key] = el(i + '-' + key).valueAsNumber;
      return task;
    });
    try {
      compare(validateScenario({ ...config, tasks }), false);
    } catch (err) {
      el('error').textContent = err.message + ' Showing the last valid schedule.';
      button('export').disabled = true;
    }
  }

  button('play').onclick = () => {
    if (timer) return pause();
    if (time === current.frames.length - 1) inspect(0);
    el('inspect').setAttribute('aria-live', 'off');
    button('play').textContent = 'Pause';
    timer = setInterval(() => {
      inspect(time + 1);
      if (time === current.frames.length - 1) pause();
    }, 650);
  };
  function seek(t) {
    pause();
    inspect(t);
  }
  button('before').onclick = () => select(before);
  button('after').onclick = () => select(after);
  button('prev').onclick = () => seek(time - 1);
  button('step').onclick = () => seek(time + 1);
  button('jump').onclick = () => {
    seek(split);
    el('time').focus();
  };
  el('time').oninput = (e) => seek(e.target.valueAsNumber);
  el('chart').onclick = (e) => {
    if (!e.target.closest('#pg-plot')) return;
    const { x, width } = el('plot').getBoundingClientRect();
    seek(Math.floor(((e.clientX - x) / width) * current.frames.length));
  };
  el('inputs').oninput = edit;
  el('scenario').onchange = () => load(preset(el('scenario').value));
  button('reset').onclick = () => load(preset(config.experiment));
  button('import').onclick = () => {
    pause();
    el('file').click();
  };
  el('file').onchange = async () => {
    const file = el('file').files[0];
    el('file').value = '';
    if (!file) return;
    const version = ++revision;
    try {
      if (file.size > 8192) throw Error('Choose a scenario up to 8 KiB.');
      const text = await file.text();
      if (version !== revision) return;
      load(JSON.parse(text));
      el('notice').textContent = 'Imported scenario. Both schedules were recomputed locally.';
    } catch (err) {
      if (version === revision)
        el('notice').textContent =
          err instanceof SyntaxError ? 'Invalid JSON. Check the scenario file.' : err.message;
    }
  };
  button('export').onclick = () => {
    const link = document.createElement('a');
    const file = new Blob([JSON.stringify(config, null, 2) + '\n'], { type: 'application/json' });
    link.download = 'scheduler-' + config.experiment + '.json';
    link.href = URL.createObjectURL(file);
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  };
  load(scenario ?? preset());
  const controller = new AbortController();
  async function showStudy() {
    const section = el('study');
    try {
      const data =
        study ??
        (await (await fetch('/scheduler-study.json', { signal: controller.signal })).json());
      if (controller.signal.aborted) return;
      const examples = studyExamples(data);
      section.innerHTML = studyPanel(examples);
      examples.forEach(({ input, caseNumber }, i) => {
        button(i ? 'promotion' : 'tradeoff').onclick = () => {
          load(input);
          const [first, rival] = input.tasks;
          el('notice').textContent =
            `Study case ${caseNumber}. Switch to the second schedule to see ${first.name} meet its deadline while ${rival.name} misses.`;
          button('after').focus({ preventScroll: true });
          el('notice').scrollIntoView?.({ block: 'start' });
        };
      });
    } catch {
      if (controller.signal.aborted) return;
      section.textContent = 'The fixed study is unavailable. The simulator still works locally.';
    }
    section.hidden = false;
  }
  showStudy();
  return () => {
    controller.abort();
    revision++;
    pause();
  };
}

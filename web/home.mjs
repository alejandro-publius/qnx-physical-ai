import { icon } from './icons.mjs';
import { display } from './bench.mjs';
import { sample, sweep, DEFAULT_CASE } from '../lab/bench.mjs';
import { simulate, preset } from './scheduler.mjs';
import { simulateLine, DEFAULT_LINE } from './line.mjs';

const experiment = { ...DEFAULT_CASE, segment: 'b', stuck: 'on', start: 0, end: 9999 };
const lines = [
  [
    'forks',
    'branch',
    'Review a change request',
    'Two smaller tests pass. Only one still catches the bug. Inspect the evidence and fork the test.',
  ],
  [
    'studio',
    'chip',
    'Test four devices',
    'Flip a sensor bit, drop a display write or miss a key release. Inspect the resulting C output.',
  ],
  [
    'review',
    'repo',
    'Review a project',
    'Go from a changed source file to a test of the affected code.',
  ],
  [
    'build',
    'builder',
    'Read compiler output',
    'Compare two logs. See which diagnostics are new or repeated.',
  ],
  [
    'traces',
    'activity',
    'Compare recordings',
    'Find the first wrong value and the event where the display recovered.',
  ],
  [
    'results',
    'history',
    'Verify a test run',
    'Check one campaign or compare two from their original reports.',
  ],
  [
    'compare',
    'branch',
    'Trace a regression',
    'Compare six revisions. Carry the first bad update into Replay and reduce it to three events.',
  ],
  [
    'audit',
    'match',
    'Check a repository',
    'Compare source folders or ZIPs, inspect dependency changes and build a workflow from the APIs you use.',
  ],
  [
    'playground',
    'pulse',
    'Meet a deadline',
    'Change the scheduling policy while three threads compete for one processor.',
  ],
  [
    'twin',
    'ipc',
    'Sort a conveyor line',
    'Delay a barcode message. Compare arrival order with parcel ID matching.',
  ],
  [
    'registry',
    'builder',
    'Build a QNX workflow',
    'Choose timing or IPC checks, set p99 limits and export a runnable test.',
  ],
  [
    'exchange',
    'stack',
    'Share a project',
    'Combine cases, workflow recipes and simulations. Inspect a pack or make your own.',
  ],
];

export function mountHome({ main, openItem, offline }) {
  const root = document.createElement('div');
  root.className = 'hq';
  const summary = sweep(experiment).find((r) => r.segment === 'b' && r.stuck === 'on');
  const finish = (after) => simulate(preset(), after).tasks[0].finish;
  const wrong = (policy) => simulateLine({ ...DEFAULT_LINE, policy }).stats.wrong;
  const labels = {
    playground: `Control finishes in ${finish(false)} → ${finish(true)} ms from start`,
    twin: `${wrong('fifo')} → ${wrong('tracked')} wrong destinations`,
  };
  root.innerHTML = `<section class="hq-hero">
    <div class="hq-copy">
      <h1>One stuck pin.<br>${summary.wrong.toLocaleString('en-US')} wrong readings.</h1>
      <p>Every reading still looks like a number. Toggle the upper-right segment to see what a four-digit display can hide.</p>
      <div class="row wrap"><button class="blue" id="hq-open">Inspect first fault ${icon('arrow', 16)}</button><a href="#review">Open project review</a></div>
    </div>
    <div class="hq-hardware">
      <div class="hq-meta"><span>Virtual display</span><span>Segment B</span></div>
      <div id="hq-readout"></div>
      <div class="hq-signal" role="status" aria-atomic="true"></div>
      <div class="hq-controls">
        <button id="hq-switch" aria-pressed="true"><span aria-hidden="true"></span>Stuck on</button>
        <div><button id="hq-prev" aria-label="Previous count">${icon('left', 16)}</button>
        <output id="hq-count"></output><button id="hq-next" aria-label="Next count">${icon('arrow', 16)}</button></div>
      </div>
    </div>
  </section>
  <div class="hq-method">${icon('info', 16)}<span>Browser simulation across 10,000 counts. Compare it with two C programs recorded on a host with virtual pins. <a href="#devices">Open display workbench</a></span></div>
  <div class="hq-title"><h2>Developer tools</h2><span>QNX OS 8.0</span></div>
  <div class="hq-directory">${lines.map(([key, symbol, title, desc]) => `<a href="#${key}"><span>${icon(symbol, 22)}</span><div><h3>${title}</h3><p>${desc}</p>${labels[key] ? `<small>Model · ${labels[key]}</small>` : ''}</div>${icon('arrow', 17)}</a>`).join('')}</div>
  <section class="hq-local"><h2>Run on your machine</h2><p>${offline ? 'This standalone copy uses browser models and recorded host results. You can export workflow ZIPs here. Open the Hub checkout to compile and run C.' : 'The local Hub compiles its bundled C programs. Your source files stay in the browser.'} Native measurements require a prepared QNX 8 runner.</p>
  ${offline ? '<code>node hub.mjs serve</code>' : '<a class="link" href="#codelab">Start the codelab</a>'}</section>`;
  main.replaceChildren(root);
  let n = 5,
    enabled = true;
  const el = (s) => root.querySelector(s);
  function update() {
    const row = sample(experiment, n);
    el('#hq-readout').innerHTML = display(
      enabled ? row.observedMasks : row.controlMasks,
      enabled ? experiment : null,
    );
    el('.hq-signal').textContent =
      `Sent ${row.expected}  ·  Displayed ${enabled ? row.observed : row.expected}`;
    el('#hq-count').textContent = row.expected;
    el('#hq-switch').setAttribute('aria-pressed', String(enabled));
    el('#hq-next').disabled = n === 9999;
    el('#hq-prev').disabled = n === 0;
  }
  el('#hq-switch').onclick = () => {
    enabled = !enabled;
    update();
  };
  el('#hq-prev').onclick = () => {
    n = Math.max(0, n - 1);
    update();
  };
  el('#hq-next').onclick = () => {
    n = Math.min(9999, n + 1);
    update();
  };
  el('#hq-open').onclick = () => openItem('bench', experiment);
  update();
}

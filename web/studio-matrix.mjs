import { icon } from './icons.mjs';

const startup = [
  [0x0c, 0, 'Enter shutdown'],
  [0x0f, 0, 'Disable display test'],
  [0x0b, 7, 'Scan eight rows'],
  [0x09, 0, 'Disable decoding'],
  [0x0a, 1, 'Set intensity'],
  [0x0c, 1, 'Enable display'],
];
function lastStep(fault) {
  if (fault === -1) return 0;
  return fault > 0 && fault <= 14 ? fault : 30;
}
const chaseRow = step => Math.floor((step - 15) / 2) + 1;
const stuck = fault => fault >= 16 && fault % 2 === 0;

// A closed-form prediction at each step, independent of the C register map.
// Only a missed OFF can leave an earlier row lit during a later pulse.
function expectedWrite(fault, step) {
  const ok = step !== fault;
  if (step <= 14) {
    const [reg, byte] = step <= 6 ? startup[step - 1] : [step - 6, 0];
    return { ms: 0, reg, byte, ok, rows: 0 };
  }
  const reg = chaseRow(step);
  const ms = 100 * Math.floor((step - 14) / 2);
  const byte = step % 2 ? 255 : 0;
  const pulse = byte && ok ? 1 << (reg - 1) : 0;
  const residual = stuck(fault) && step >= fault ? 1 << (chaseRow(fault) - 1) : 0;
  return { ms, reg, byte, ok, rows: pulse | residual };
}

function exact(record, expected) {
  return record !== null && typeof record === 'object' && Object.getPrototypeOf(record) === Object.prototype &&
    Reflect.ownKeys(record).length === Object.keys(expected).length &&
    Object.keys(expected).every(key => Object.hasOwn(record, key) && Object.is(record[key], expected[key]));
}

export function validateStudy(study) {
  const runs = study?.runs;
  if (!Array.isArray(runs) || runs.length !== 32 || !exact(study, { runs }))
    throw Error('Expected the control, configuration failure and 30 SPI write failures.');
  let observed = 0;
  for (let fault = -1; fault <= 30; ++fault) {
    const run = runs[fault + 1];
    const writes = run?.writes;
    const complete = fault === 0 || fault > 14;
    const expected = {
      fault, writes, configured: fault !== -1, cleanup: complete,
      messages: fault === 0 ? 0 : fault > 0 && !complete ? 2 : 1,
      elapsedMs: complete ? 800 : 0, exit: complete ? 0 : 1,
    };
    if (!Array.isArray(writes) || writes.length !== lastStep(fault) || !exact(run, expected))
      throw Error('Unexpected MAX7219 result for fault ' + fault);
    for (let step = 1; step <= writes.length; ++step) {
      if (!exact(writes[step - 1], expectedWrite(fault, step)))
        throw Error('Unexpected SPI write ' + step + ' for fault ' + fault);
    }
    if (fault > 0 && run.exit === 0) ++observed;
  }
  return { cases: 30, observed, label: 'Failed writes with exit 0' };
}

export function validateScenario(input) {
  const fault = input?.fault;
  const step = input?.step;
  if (Object.is(fault, -0) || Object.is(step, -0) || !Number.isInteger(fault) || fault < -1 || fault > 30 || !Number.isInteger(step) ||
      step < 0 || step > lastStep(fault) || !exact(input, { fault, step }))
    throw Error('Select a matrix fault and a step reached in that recording.');
  return { fault, step };
}

function result(run) {
  if (run.fault === -1) return 'SPI setup failed';
  if (run.exit !== 0) return 'Chase never started';
  if (!run.fault) return 'All rows off';
  return run.writes.at(-1).rows ? '8 LEDs left on' : 'One flash missed';
}

export function describeScenario(study, input) {
  const { fault } = validateScenario(input);
  const run = study.runs[fault + 1];
  if (fault === 0) return 'All eight rows flashed and went dark. The sample returned ' + run.exit + '.';
  const cause = fault === -1 ? 'SPI configuration failed' : 'Write ' + fault + ' failed';
  const effect = fault <= 14 ? 'all LEDs stayed dark'
    : 'row ' + chaseRow(fault) + (run.writes.at(-1).rows ? ' stayed lit (8 LEDs)' : ' never lit');
  return cause + ' and ' + effect + '. The sample returned ' + run.exit + (run.cleanup ? '.' : ' without cleanup.');
}

const rows = Array.from({ length: 8 }, (_, i) => i + 1);
const actions = ['Clear', 'Turn on', 'Turn off'];
function selection(fault) {
  if (fault <= 6) return { row: 0, action: -1 };
  if (fault <= 14) return { row: fault - 6, action: 0 };
  return { row: chaseRow(fault), action: fault % 2 ? 1 : 2 };
}

const hex = n => '0x' + n.toString(16).padStart(2, '0').toUpperCase();

function command(step) {
  if (!step) return 'Configure SPI';
  if (step <= 6) return startup[step - 1][2];
  if (step <= 14) return 'Clear row ' + (step - 6);
  return 'Row ' + chaseRow(step) + (step % 2 ? ' on' : ' off');
}

function options(label, start, count) {
  return '<optgroup label="' + label + '">' + Array.from({ length: count }, (_, index) => {
    const step = start + index;
    return `<option value="${step}">${step} · ${command(step)}</option>`;
  }).join('') + '</optgroup>';
}

function display(id) {
  return `<div class="mx-display" id="matrix-${id}">
    <strong></strong>
    <svg viewBox="0 0 224 204" aria-hidden="true">
      <rect x="21" y="1" width="202" height="202" rx="12" class="mx-case"/>
      ${rows.map(row => `<g transform="translate(0 ${18 + (row - 1) * 24})">
        <rect x="25" y="-11" width="194" height="22" rx="10"/>
        <text x="6" y="5" text-anchor="middle">${row}</text>
        ${rows.map(col => `<circle cx="${38 + (col - 1) * 24}" cy="0" r="7.5"/>`).join('')}
      </g>`).join('')}
    </svg>
    <span></span>
  </div>`;
}

function light(panel, title, mask, address, expected) {
  const lit = rows.filter(row => mask & (1 << (row - 1)));
  panel.querySelector('strong').textContent = title;
  panel.querySelector('span').textContent = !lit.length ? 'All dark'
    : lit.length === 1 ? 'Row ' + lit[0] + ' lit' : 'Rows ' + lit.join(' + ') + ' lit';
  panel.querySelectorAll('g').forEach((group, i) => {
    const bit = 1 << i;
    group.classList.toggle('mx-focus', address === i + 1);
    group.classList.toggle('mx-on', !!(mask & bit));
    group.classList.toggle('mx-diff', !!((mask ^ expected) & bit));
  });
}

function explanation(run) {
  const { fault } = run;
  if (!fault) return 'Each row lights for 100 ms. The sample switches off the last row before cleanup.';
  if (fault === -1) return 'Configuration fails before the first SPI write. The sample returns immediately.';
  if (fault <= 14) return (fault <= 6 ? 'Setup' : 'The initial clear') +
    ' checks each write. The first error stops the sample before the row chase or cleanup.';
  return 'The chase logs the error and continues. Row ' + chaseRow(fault) +
    (stuck(fault) ? ' stays on even after SPI cleanup.' : ' misses its 100 ms flash.');
}

export function mountDevice({ main, study, initial, changed }) {
  validateStudy(study);
  let { fault, step } = validateScenario(initial === undefined ? { fault: 22, step: 22 } : initial);
  const root = document.createElement('div');
  root.className = 'matrix-lab';
  root.innerHTML = `
    <section class="mx-stage" aria-label="Synchronized matrix displays">
      <div class="mx-line"><h3>MAX7219 row chase</h3><span id="matrix-time"></span></div>
      <div class="mx-pair">${display('healthy')}${display('test')}</div>
      <div class="mx-line mx-write">
        <strong id="matrix-command"></strong><span id="matrix-bytes"></span>
      </div>
      <input type="range" id="matrix-step" min="0" aria-label="Recorded SPI write">
      <div class="mx-controls">
        <button type="button" id="matrix-play"></button>
        <button type="button" id="matrix-prev" aria-label="Previous write">${icon('left')}</button>
        <button type="button" id="matrix-next" aria-label="Next write">${icon('left')}</button>
        <button type="button" id="matrix-fault-step">To fault</button>
        <button type="button" id="matrix-end">End</button>
      </div>
    </section>
    <section class="mx-settings" aria-label="SPI fault and outcome">
      <div class="mx-line">
        <label for="matrix-fault">Reject one SPI call</label>
        <button type="button" id="matrix-control">Healthy run</button>
      </div>
      <select id="matrix-fault">
        <option value="0">No failure</option>
        <option value="-1">Configure SPI</option>
        ${options('Setup', 1, 6)}${options('Initial clear', 7, 8)}${options('Row chase', 15, 16)}
      </select>
      <span class="mx-label">Row shortcuts</span>
      <div class="mx-actions" role="group" aria-label="Row command to reject">
        ${actions.map((name, i) => `<button type="button" data-action-index="${i}">${name}</button>`).join('')}
      </div>
      <div class="mx-rows" role="group" aria-label="Row to affect">
        ${rows.map(row => `<button type="button" data-matrix-row="${row}" aria-label="Row ${row}">${row}</button>`).join('')}
      </div>
      <div class="mx-result" role="status" aria-atomic="true">
        <span class="mx-label">At program exit</span>
        <div class="mx-line"><h3 id="matrix-reading"></h3><span id="matrix-exit"></span></div>
        <p id="matrix-reason"></p>
        <dl>
          <div><dt>Writes</dt><dd id="matrix-writes"></dd></div>
          <div><dt>Diagnostics</dt><dd id="matrix-messages"></dd></div>
          <div><dt>Cleanup</dt><dd id="matrix-cleanup"></dd></div>
        </dl>
      </div>
    </section>`;
  main.replaceChildren(root);
  const field = name => root.querySelector('#matrix-' + name);
  const rowButtons = root.querySelectorAll('[data-matrix-row]');
  const actionButtons = root.querySelectorAll('[data-action-index]');
  const timeline = field('step');
  let timer, run, row, action;

  function draw() {
    const write = run.writes[step - 1];
    const healthy = study.runs[1].writes[step - 1]?.rows ?? 0;
    const address = step > 6 ? write.reg : 0;
    light(field('healthy'), 'Healthy', healthy, address, healthy);
    light(field('test'), fault ? 'Fault injected' : 'Control', write?.rows ?? 0, address, healthy);
    field('time').textContent = (write?.ms ?? 0) + ' ms virtual';
    const current = step ? `Write ${step}/${run.writes.length} · ${command(step)}` : command(0);
    const refused = write ? !write.ok : !run.configured;
    const status = (write ? hex(write.reg) + ' ' + hex(write.byte) : '10 MHz') +
      (refused ? ' · Rejected' : ' · OK');
    field('command').textContent = current;
    field('bytes').textContent = status;
    field('bytes').classList.toggle('mx-refused', refused);
    timeline.value = step;
    const state = field('test').querySelector('span').textContent;
    timeline.setAttribute('aria-valuetext', current + ' · ' + status + ' · ' + state);
    field('prev').disabled = step === 0;
    field('next').disabled = field('end').disabled = step === run.writes.length;
    field('fault-step').disabled = fault <= 0 || step === fault;
    field('play').innerHTML = timer ? 'Pause' : icon('play', 15) + (step === run.writes.length && step ? 'Replay' : 'Play');
    changed({ fault, step });
  }

  function pause() {
    clearInterval(timer);
    timer = undefined;
  }

  function seek(position) {
    pause();
    step = position;
    draw();
  }

  function select(value, position = value > 0 ? value : lastStep(value)) {
    fault = value;
    run = study.runs[fault + 1];
    field('fault').value = fault;
    ({ row, action } = selection(fault));
    rowButtons.forEach((button, i) => button.setAttribute('aria-pressed', i + 1 === row));
    actionButtons.forEach((button, i) => button.setAttribute('aria-pressed', i === action));
    timeline.max = run.writes.length;
    timeline.disabled = field('play').disabled = !run.writes.length;
    field('reading').textContent = result(run);
    field('exit').textContent = 'Exit ' + run.exit;
    field('reason').textContent = explanation(run);
    field('writes').textContent = run.writes.length + ' / 30';
    field('messages').textContent = run.messages;
    field('cleanup').textContent = run.cleanup ? 'Called' : 'Skipped';
    seek(position);
  }

  const byRow = (row, action) => select(action === 0 ? 6 + row : 12 + 2 * row + action);
  rowButtons.forEach((button, i) => {
    button.onclick = () => byRow(i + 1, action < 0 ? 2 : action);
  });
  actionButtons.forEach((button, i) => {
    button.onclick = () => byRow(row || 1, i);
  });
  field('fault').onchange = event => select(Number(event.target.value));
  field('control').onclick = () => select(0);
  timeline.oninput = () => seek(Number(timeline.value));
  field('prev').onclick = () => seek(step - 1);
  field('next').onclick = () => seek(step + 1);
  field('end').onclick = () => seek(run.writes.length);
  field('fault-step').onclick = () => seek(fault);
  field('play').onclick = () => {
    if (timer) return seek(step);
    if (step === run.writes.length) step = 0;
    timer = setInterval(() => {
      if (++step === run.writes.length) pause();
      draw();
    }, window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 800 : 400);
    draw();
  };
  select(fault, step);
  return pause;
}

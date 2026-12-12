const keys = '123A456B789C*0#D';
const rows = [18, 23, 24, 25];
const columns = [12, 16, 20, 21];
const modes = ['clean', 'idle', 'press', 'release', 'pair'];
const defaultCase = { mode: 'release', key: '5', second: 'D' };

function fields(value, names) {
  return value && Object.getPrototypeOf(value) === Object.prototype &&
    Reflect.ownKeys(value).length === names.length && names.every(name => {
      const field = Object.getOwnPropertyDescriptor(value, name);
      return field?.enumerable && Object.hasOwn(field, 'value');
    });
}

function validKey(key) {
  return typeof key === 'string' && key.length === 1 && keys.includes(key);
}

export function validateScenario(input) {
  if (!fields(input, ['mode', 'key', 'second']) || !modes.includes(input.mode) ||
      !validKey(input.key) || !validKey(input.second) || input.key === input.second)
    throw Error('Choose a keypad mode and two different keys from the pad.');
  return { mode: input.mode, key: input.key, second: input.second };
}

// Closed-form predictions for the 245 ms contact window. A healthy first scan
// waits three 100 ms intervals. Only rows 1 and 2 can be reached twice when
// the release read fails, because the gap between scans is 200 ms.
const high = [...keys].map((_, i) => i.toString(16) + 'H').join('');
function expected(cell, refuseAt) {
  const empty = { trace: high, key: '', end: 40 };
  const next = { ...empty, end: 280 };
  if (cell === -1) return [empty, next];
  const id = cell.toString(16);
  const prefix = high.slice(0, cell * 2);
  const low = id + 'L';
  const key = keys[cell];
  const arrival = 10 * (1 + Math.floor(cell / 4));
  if (refuseAt === 1)
    return [{ ...empty, trace: prefix + id + 'E' + high.slice(cell * 2 + 2) }, next];
  if (refuseAt === 2) {
    const retry = 200 + 2 * arrival;
    return [
      { trace: prefix + low + id + 'E', key, end: arrival },
      retry < 245
        ? { trace: prefix + low.repeat(2) + id + 'H', key, end: retry + 100 }
        : { ...empty, end: arrival + 240 },
    ];
  }
  return [
    { trace: prefix + low.repeat(4) + id + 'H', key, end: arrival + 300 },
    { ...empty, end: arrival + 540 },
  ];
}

export function validateStudy(study) {
  if (!fields(study, ['holdMs', 'gapMs', 'runs']) || study.holdMs !== 245 || study.gapMs !== 200 ||
      !Array.isArray(study.runs) || study.runs.length !== 169)
    throw Error('Expected 169 keypad trials with fixed press and scan timing.');
  let index = 0, observed = 0;
  function check(first, second, refuseAt) {
    const run = study.runs[index++];
    if (!fields(run, ['cells', 'refuseAt', 'scans']) ||
        !Array.isArray(run.cells) || run.cells.length !== 2 ||
        run.cells[0] !== first || run.cells[1] !== second || run.refuseAt !== refuseAt ||
        !Array.isArray(run.scans) || run.scans.length !== 2 ||
        !expected(first, refuseAt).every(({ trace, key, end }, i) => {
          const scan = run.scans[i];
          return fields(scan, ['trace', 'key', 'end']) &&
            scan.trace === trace && scan.key === key && scan.end === end;
        }))
      throw Error('Unexpected keypad stimulus, GPIO trace or return in trial ' + index + '.');
    if (refuseAt === 2 && run.scans[1].key) observed++;
  }
  check(-1, -1, 0);
  for (let cell = 0; cell < keys.length; cell++) {
    for (let refusal = 0; refusal <= 2; refusal++) check(cell, -1, refusal);
    for (let other = cell + 1; other < keys.length; other++) check(cell, other, 0);
  }
  return { cases: keys.length, observed, label: 'Keys repeated after a release read failed' };
}

export function lookup(study, { mode, key, second }) {
  const a = mode === 'idle' ? -1 : keys.indexOf(key);
  const b = mode === 'pair' ? keys.indexOf(second) : -1;
  const refuseAt = mode === 'release' ? 2 : mode === 'press' ? 1 : 0;
  return study.runs.find(run => run.refuseAt === refuseAt &&
    run.cells[0] === (b < 0 ? a : Math.min(a, b)) && run.cells[1] === (b < 0 ? -1 : Math.max(a, b)));
}

export function describeScenario(study, input) {
  const scenario = validateScenario(input);
  const { mode, key, second } = scenario;
  const [first, next] = lookup(study, scenario).scans;
  const [control] = lookup(study, { ...scenario, mode: 'clean' }).scans;
  if (mode === 'idle') return 'With no key held, both scans returned no key.';
  if (mode === 'clean')
    return `One ${study.holdMs} ms press returned ${first.key} once at ${first.end} ms, after release.`;
  if (mode === 'pair')
    return `With ${key} and ${second} held together, only ${first.key} registered. The scanner stops at the first key in row order, then column order.`;
  if (mode === 'press')
    return `The scanner skipped ${key} when the first read failed. Neither scan returned a key, while the clean run returned ${control.key} once.`;
  const revisit = 2 * first.end + study.gapMs;
  return `When the release read failed, the scanner returned ${first.key} at ${first.end} ms instead of ${control.end} ms. ` +
    (next.key ? `It found ${key} still held at ${revisit} ms and returned ${next.key} again.`
              : `It checked ${key} again at ${revisit} ms, after release, so the key registered only once.`);
}

function keypad() {
  const pins = columns.map(pin => `<span data-pin="${pin}">${pin}</span>`).join('');
  return `<div class="kp-grid" role="group" aria-label="Select a key. Numbers along the edges are GPIO pins.">
    <span>GPIO</span>${pins}${rows.map((pin, row) => `
    <span data-pin="${pin}">${pin}</span>
    ${[...keys.slice(4 * row, 4 * row + 4)].map((key, column) =>
      `<button type="button" data-key="${key}" aria-label="Key ${key}, row pin ${pin}, column pin ${columns[column]}">${key}</button>`
    ).join('')}`).join('')}
  </div>`;
}

function scope(hold, gap, scans) {
  const lanes = [
    ['Held', 0, hold, ''],
    ['Scan 1', 0, scans[0].end, scans[0].key],
    ['Scan 2', scans[0].end + gap, scans[1].end, scans[1].key],
  ];
  return lanes.map(([name, start, end, key]) => `
    <div class="kp-lane">
      <span>${name}</span>
      <svg viewBox="0 0 600 24" preserveAspectRatio="none" aria-hidden="true">
        <path class="kp-axis" d="M0 12H600"/>
        ${hold ? `<path class="kp-release" d="M${hold} 0V24"/>` : ''}
        <path class="kp-window" d="M${start} 12H${end}"/>
        ${key ? `<path class="kp-report" d="M${end} 0V24"/>` : ''}
      </svg>
      <span>${end} ms</span><strong>${key || (name === 'Held' ? '' : '–')}</strong>
    </div>`).join('');
}

export function mountDevice({ main, study, initial = defaultCase, changed }) {
  validateStudy(study);
  let state = validateScenario(initial);
  const labels = ['No fault', 'No key', 'Fail on press', 'Fail on release', 'Two keys'];
  const panel = document.createElement('section');
  panel.className = 'kp-lab';
  panel.innerHTML = `
    <div class="kp-device">
      ${keypad()}
      <div class="kp-monitor" role="status" aria-atomic="true">
        <div class="kp-screen">
          <div>Scanner output</div>
          <strong id="keypad-reading"></strong>
          <div class="kp-outcome"></div>
        </div>
        <div class="kp-scope"></div>
        <p>Times from start · 200 ms between scans</p>
      </div>
    </div>
    <div class="kp-controls">
      <h3>Test a key press</h3>
      <p>Choose a key on the pad. Each press lasts 245 ms.</p>
      <div class="kp-options" role="group" aria-label="Keypad test">
        ${modes.map((mode, i) => `<button type="button" ${i === 0 ? 'id="keypad-control"' : ''}
          data-mode="${mode}">${labels[i]}</button>`).join('')}
        <label>Second<select aria-label="Second key">${[...keys].map(key =>
          `<option>${key}</option>`).join('')}</select></label>
      </div>
      <p class="kp-explain"></p>
    </div>`;
  const $ = selector => panel.querySelector(selector);
  const select = $('select');
  function show(input) {
    state = validateScenario(input);
    const { mode, second } = state;
    const { cells, scans } = lookup(study, state);
    const output = scans.map(s => s.key).join('');
    const fault = mode === 'press' || mode === 'release';
    panel.dataset.fault = String(fault);
    $('#keypad-reading').textContent = output || 'None';
    $('.kp-outcome').textContent = {
      clean: 'One entry', idle: 'No press', press: 'Missed press', pair: 'First key only',
      release: output.length === 2 ? 'Double entry' : 'Early return',
    }[mode];
    $('.kp-scope').innerHTML = scope(mode === 'idle' ? 0 : study.holdMs, study.gapMs, scans);
    $('.kp-explain').textContent = describeScenario(study, state);
    for (const button of panel.querySelectorAll('[data-key]'))
      button.setAttribute('aria-pressed', String(cells.includes(keys.indexOf(button.dataset.key))));
    for (const pin of panel.querySelectorAll('[data-pin]'))
      pin.classList.toggle('kp-lit', cells.some(i =>
        [rows[Math.floor(i / 4)], columns[i % 4]].includes(Number(pin.dataset.pin))));
    for (const button of panel.querySelectorAll('[data-mode]'))
      button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
    for (const option of select.options) option.disabled = option.value === state.key;
    select.value = second;
    select.disabled = mode !== 'pair';
    changed({ ...state });
  }
  panel.onclick = event => {
    const { mode, key } = event.target.dataset;
    if (mode) show({ ...state, mode });
    if (key) show({
      mode: state.mode === 'idle' ? 'clean' : state.mode,
      key, second: key === state.second ? state.key : state.second,
    });
  };
  select.onchange = () => show({ ...state, second: select.value });
  main.replaceChildren(panel);
  show(state);
  return () => {
    panel.onclick = null;
    select.onchange = null;
  };
}

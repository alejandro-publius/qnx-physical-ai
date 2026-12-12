// BH1750 values are counts. One count represents 5/6 lx in this sample.
const wholeLux = count => Math.floor(count * 5 / 6);
const reverseWord = count => ((count & 255) << 8) | (count >>> 8);

function matches(actual, expected) {
  if (expected === null || typeof expected !== 'object') return Object.is(actual, expected);
  if (!actual || Object.getPrototypeOf(actual) !== Object.getPrototypeOf(expected)) return false;
  if (Array.isArray(expected) && actual.length !== expected.length) return false;
  return Object.keys(actual).length === Object.keys(expected).length &&
    Object.keys(expected).every(key => Object.hasOwn(actual, key) && matches(actual[key], expected[key]));
}

export function validateStudy(study) {
  // Reconstruct normal and transposed words separately from the two byte positions.
  const sweep = { pairs: 0, exact: 0, zeros: 0, maxLux: 0, changedBySwap: 0, swapToZero: 0 };
  for (let hi = 0; hi <= 255; hi++) {
    for (let lo = 0; lo <= 255; lo++) {
      const count = hi * 256 + lo;
      const normal = wholeLux(count);
      const swapped = wholeLux(lo * 256 + hi);
      sweep.pairs++;
      if (count % 6 === 0) sweep.exact++;
      if (!normal) sweep.zeros++;
      sweep.maxLux = Math.max(normal, sweep.maxLux);
      if (normal !== swapped) sweep.changedBySwap++;
      if (normal && !swapped) sweep.swapToZero++;
    }
  }

  function trace(name, words, error) {
    const output = words.map(word => 'lux: ' + wholeLux(word));
    if (error === 'write') output.push('Failed to write byte');
    if (error === 'read') output.push('Failed to read bytes', 'Failed to read lux');
    return {
      case: name, words, output, writes: 1, reads: words.length + Number(error === 'read'),
      waits: words.length, cleanups: error ? 0 : 1, result: error ? -1 : 0,
    };
  }

  const runs = [
    trace('clean', [256]), trace('swap', [1]), trace('dark', [0]), trace('fraction', [1]),
    trace('stale', [0, 0]), trace('write', [], 'write'), trace('read', [], 'read'),
    trace('later', [0], 'read'),
    trace('alloc-write', [], 'write'), trace('alloc-read', [], 'read'), trace('open', [], 'write'),
  ];
  if (!matches(study, { sweep, runs })) throw Error('Unexpected BH1750 sweep or program trace.');
  return { cases: sweep.pairs, observed: sweep.changedBySwap, label: 'Byte swaps that change reported lux' };
}

const scenarios = {
  swap: { count: 256, thresholdTenths: 1000, fault: 'swap', previous: 0 },
  clean: { count: 256, thresholdTenths: 1000, fault: 'clean', previous: 0 },
  fraction: { count: 1, thresholdTenths: 5, fault: 'clean', previous: 0 },
  same: { count: 257, thresholdTenths: 1000, fault: 'swap', previous: 0 },
};
const faultNames = {
  clean: 'No fault',
  swap: 'Swap bytes',
  stale: 'Repeat previous read',
  read: 'Refuse read',
  write: 'Refuse mode write',
};

export function validateScenario(input) {
  const validCount = n => Number.isInteger(n) && n >= 0 && n <= 65535 && !Object.is(n, -0);
  if (!input || Object.getPrototypeOf(input) !== Object.prototype ||
      Object.keys(input).length !== 4 ||
      !Object.keys(scenarios.clean).every(key => Object.hasOwn(input, key)) ||
      !validCount(input.count) || !validCount(input.previous) ||
      !Number.isInteger(input.thresholdTenths) || input.thresholdTenths < 1 ||
      input.thresholdTenths > 546130 ||
      typeof input.fault !== 'string' || !Object.hasOwn(faultNames, input.fault)) {
    throw Error('Invalid BH1750 counts, threshold or bus fault.');
  }
  const { count, thresholdTenths, fault, previous } = input;
  return { count, thresholdTenths, fault, previous };
}

function deliveredWord(count, fault, previous) {
  if (fault === 'clean') return count;
  if (fault === 'swap') return reverseWord(count);
  if (fault === 'stale') return previous;
  return null;
}

// Compare in sixtieths of a lux so decimal formatting cannot change the decision.
const nominalBright = (count, thresholdTenths) => count * 50 >= thresholdTenths * 6;

export function evaluateLight(input) {
  const { count, thresholdTenths, fault, previous } = validateScenario(input);
  const received = deliveredWord(count, fault, previous);
  const reported = received === null ? null : wholeLux(received);
  return {
    received, reported, reference: wholeLux(count),
    lossSixths: received === null ? null : (received * 5) % 6,
    expectedBright: nominalBright(count, thresholdTenths),
    reportedBright: reported === null ? null : reported * 10 >= thresholdTenths,
  };
}

// The threshold is a browser experiment, separate from the recorded C sweep.
export function thresholdSweep(input) {
  const { fault, thresholdTenths, previous } = validateScenario(input);
  let falseDark = 0, falseBright = 0;
  if (fault === 'read' || fault === 'write') return { falseDark, falseBright, missing: 65536 };
  for (let count = 0; count < 65536; count++) {
    const expected = nominalBright(count, thresholdTenths);
    const bright = wholeLux(deliveredWord(count, fault, previous)) * 10 >= thresholdTenths;
    if (expected && !bright) falseDark++;
    if (!expected && bright) falseBright++;
  }
  return { falseDark, falseBright, missing: 0 };
}

const sixths = ['', '⅙', '⅓', '½', '⅔', '⅚'];
function nominal(count) {
  const whole = wholeLux(count);
  return (whole || !count ? String(whole) : '') + sixths[(count * 5) % 6];
}

export function describeScenario(study, input) {
  const reading = evaluateLight(input);
  const { count, thresholdTenths, fault } = input;
  const threshold = thresholdTenths / 10 + ' lx';
  if (reading.reported === null) {
    const run = study.runs.find(item => item.case === fault);
    return run.output[0] + '. The sample returned ' + run.result +
      ' without cleanup or a reading to compare with ' + threshold + '.';
  }
  const effect = fault === 'swap' ? 'Swapping the bytes' :
    fault === 'stale' ? 'Repeating the previous word' : 'Converting to whole lux';
  return effect + ' gives ' + reading.reported + ' lx for a nominal ' + nominal(count) +
    ' lx. At ' + threshold + ', the model expects ' + (reading.expectedBright ? 'bright' : 'dark') +
    ' and the sample value indicates ' + (reading.reportedBright ? 'bright.' : 'dark.');
}

function verdict(scenario, reading) {
  if (reading.reported === null) return 'No reading';
  if (reading.expectedBright !== reading.reportedBright)
    return reading.reportedBright ? 'False bright' : 'False dark';
  if (reading.reported !== reading.reference) return 'Wrong lux, same decision';
  if (reading.received !== scenario.count) return 'Different bytes, same lux';
  if (scenario.fault !== 'clean') return 'No visible change';
  return 'Clean read';
}

function explanation(study, scenario, reading) {
  const { count, fault } = scenario;
  const { received, lossSixths, reference } = reading;
  if (received === null) return describeScenario(study, scenario);
  const reason = fault === 'stale' ? 'The bus repeats the previous word.' :
    fault === 'swap' && received === count ? 'The bytes are identical.' :
    fault === 'swap' ? 'The reversed bytes pass as a valid read.' : 'The bytes arrive in order.';
  const loss = lossSixths ? ' drops ' + sixths[lossSixths] + ' lx.' : ' keeps the exact value.';
  return reason + ' Integer conversion' + loss +
    (received !== count ? ' The clean sample prints ' + reference + ' lx.' : '');
}

const hex = n => '0x' + n.toString(16).toUpperCase().padStart(2, '0');
function word(value) {
  return ['High', 'Low'].map((label, i) => {
    const byte = value === null ? '—' : hex(i ? value & 255 : value >>> 8);
    return '<span>' + label + '<code>' + byte + '</code></span>';
  }).join('');
}

// A crossed pair is a real transposition. Stale bytes have no path from the current word.
function lines(fault) {
  if (fault === 'stale')
    return '<path d="M12 19H198M12 69H198" stroke-dasharray="5 6"/>';
  if (fault === 'read' || fault === 'write')
    return '<path d="M0 19H78M0 69H78M91 31L109 57M91 57L109 31"/>';
  const path = fault === 'swap' ? 'M0 19C90 19 110 69 198 69' : 'M0 69H198';
  return '<path class="lx-top" d="' +
    (fault === 'swap' ? 'M0 69C90 69 110 19 198 19' : 'M0 19H198') +
    '"/><path class="lx-gap" d="' + path + '"/><path d="' + path + '"/>';
}

function meter(lux, threshold, limit) {
  const mark = (100 * threshold / limit) + '%';
  return '<rect width="100%" height="8" y="5" rx="3" fill="#334660"/>' +
    (lux === null ? '' : '<rect width="' + (100 * lux / limit) +
      '%" height="8" y="5" rx="3" fill="currentColor"/>') +
    '<line x1="' + mark + '" x2="' + mark + '" y1="0" y2="18" stroke="white" stroke-width="2"/>';
}

function channel(id, label) {
  return `<div class="lx-channel">
    <span>${label}</span><strong id="light-${id}"></strong>
    <svg width="100%" height="18" aria-hidden="true"></svg><span></span>
  </div>`;
}

export function mountDevice({ main, study, initial = scenarios.swap, changed }) {
  validateStudy(study);
  let scenario = validateScenario(initial);
  const root = document.createElement('section');
  root.className = 'lx-lab';
  root.innerHTML = `
    <section class="lx-stage" aria-label="Light meter model">
      <div class="row spread wrap"><h2>Light level</h2><span id="light-rule"></span></div>
      <div class="lx-pair">
        ${channel('nominal', 'Nominal input')}${channel('reading', 'Sample output')}
      </div>
      <div class="lx-bus">
        <div id="light-source" class="lx-word"></div>
        <svg viewBox="0 0 200 88" preserveAspectRatio="none" aria-hidden="true"></svg>
        <div id="light-received" class="lx-word"></div>
      </div>
      <div class="lx-caption row spread wrap"><span id="light-count-in"></span><span id="light-count-out"></span></div>
      <div class="lx-result" role="status" aria-atomic="true">
        <strong id="light-outcome"></strong><p id="light-explain"></p>
      </div>
      <div class="lx-sweep row spread wrap">
        <span>Model · All 65,536 counts</span><span id="light-sweep"></span>
      </div>
    </section>
    <section class="lx-controls" aria-label="Light meter settings">
      <div class="row spread wrap"><h2>Virtual sensor</h2>
        <button type="button" id="light-control" data-example="clean">Clean control</button></div>
      <label>I²C transfer<select id="light-fault">${Object.entries(faultNames)
        .map(([id, name]) => `<option value="${id}">${name}</option>`).join('')}</select></label>
      <label id="light-prior" hidden>Previous count<input id="light-previous" type="number" min="0" max="65535" required></label>
      <div class="lx-pair">
        <label>Raw count<input id="light-count" type="number" min="0" max="65535" required></label>
        <label>Threshold (lx)<input id="light-threshold" type="number" min="0.1" max="54613" step="0.1" required></label>
      </div>
      <p id="light-warning" role="alert" hidden></p>
      <div class="lx-sliders">${['High', 'Low'].map((label, i) => `
        <label>${label} byte<input id="light-byte-${i}" type="range" min="0" max="255"><code></code></label>`
      ).join('')}</div>
      <div class="lx-examples row wrap">
        <button type="button" data-example="swap">False zero</button>
        <button type="button" data-example="fraction">Lost fraction</button>
        <button type="button" data-example="same">Equal bytes</button>
      </div>
    </section>`;
  main.replaceChildren(root);
  const field = id => root.querySelector('#light-' + id);
  const stage = root.querySelector('.lx-stage');

  function render(next, active) {
    scenario = validateScenario(next);
    const { count, thresholdTenths, fault, previous } = scenario;
    const reading = evaluateLight(scenario);
    const { received, reported, expectedBright, reportedBright } = reading;
    const threshold = thresholdTenths / 10;
    const limit = 1.1 * Math.max(count * 5 / 6, reported, threshold);
    stage.dataset.alert = String(expectedBright !== reportedBright || received !== count);
    field('rule').textContent = 'Bright ≥ ' + threshold + ' lx';
    field('nominal').textContent = nominal(count) + ' lx';
    field('reading').textContent = reported === null ? 'Error' : reported + ' lx';
    root.querySelectorAll('.lx-channel').forEach((node, i) => {
      const bright = i ? reportedBright : expectedBright;
      node.querySelector('svg').innerHTML = meter(i ? reported : count * 5 / 6, threshold, limit);
      node.lastElementChild.textContent = bright === null ? 'Unknown' : bright ? 'Bright' : 'Dark';
    });
    field('source').innerHTML = word(count);
    field('received').innerHTML = word(received);
    root.querySelector('.lx-bus svg').innerHTML = lines(fault);
    field('count-in').textContent = 'Input · ' + count;
    field('count-out').textContent = received === null ? 'No data' : 'Received · ' + received;
    field('outcome').textContent = verdict(scenario, reading);
    field('explain').textContent = explanation(study, scenario, reading);
    const { falseDark, falseBright, missing } = thresholdSweep(scenario);
    field('sweep').textContent = missing ? 'No readings to classify' :
      falseDark.toLocaleString('en-US') + ' false dark · ' + falseBright.toLocaleString('en-US') + ' false bright';
    field('warning').hidden = true;
    field('prior').hidden = fault !== 'stale';
    for (const [id, value] of Object.entries({ count, threshold, fault, previous })) {
      if (field(id) !== active) field(id).value = value;
    }
    for (const [index, byte] of [count >>> 8, count & 255].entries()) {
      const slider = field('byte-' + index);
      slider.value = byte;
      slider.nextElementSibling.textContent = hex(byte);
    }
    changed({ ...scenario });
  }

  function edit(event) {
    const input = event.target;
    if (!input.validity.valid) {
      field('warning').textContent = 'Showing the last valid values. ' + input.validationMessage;
      field('warning').hidden = false;
      return;
    }
    const id = input.id.slice('light-'.length);
    const next = { ...scenario };
    if (id === 'byte-0') next.count = (input.valueAsNumber << 8) | (scenario.count & 255);
    else if (id === 'byte-1') next.count = (scenario.count & 0xff00) | input.valueAsNumber;
    else if (id === 'threshold') next.thresholdTenths = Math.round(10 * input.valueAsNumber);
    else if (id === 'fault') next.fault = input.value;
    else next[id] = input.valueAsNumber || 0;
    render(next, input);
  }

  root.addEventListener('input', edit);
  root.addEventListener('focusout', event => {
    if (event.target.validity?.valid === false) render(scenario);
  });
  root.querySelectorAll('[data-example]').forEach(button =>
    button.addEventListener('click', () => render(scenarios[button.dataset.example])));
  render(scenario);
  return () => root.remove();
}

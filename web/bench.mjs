import { DEFAULT_CASE, SEGMENTS, report, sample, validateCase, verifyReport } from '../lab/bench.mjs';

const names = ['Top', 'Upper right', 'Lower right', 'Bottom', 'Lower left', 'Upper left', 'Middle'];
const places = ['Ones', 'Tens', 'Hundreds', 'Thousands'];
const outcomes = {
  clean: 'Clean',
  silent: 'Silent fault',
  wrong: 'Wrong digit',
  unreadable: 'Invalid pattern',
};
const countText = (n) => n.toLocaleString('en-US');
const segmentName = (s) => s.toUpperCase() + ' · ' + names[SEGMENTS.indexOf(s)];

// Render actual pin masks, including invalid patterns which have no decimal glyph.
export function display(masks, fault) {
  const slots = ['24 5', '44 23', '44 59', '24 77', '4 59', '4 23', '24 41'];
  return `<svg class="bw-led" viewBox="-2 -2 ${56 * masks.length + 4} 86" aria-hidden="true">
    ${masks
      .map(
        (mask, pos) => `<g transform="translate(${56 * pos} 0)">
      ${slots
        .map((xy, bit) => {
          const chosen = fault?.position === pos && fault.segment === SEGMENTS[bit];
          return `<path transform="translate(${xy}) rotate(${[1, 2, 4, 5].includes(bit) ? 90 : 0})"
          class="${mask & (1 << bit) ? 'lit' : 'dark'}${
            chosen ? ' pin' : ''
          }" d="M-16 0l4-4h24l4 4-4 4h-24Z"/>`;
        })
        .join('')}
      ${mask & 128 ? '<circle cx="52" cy="77" r="3" class="lit"/>' : ''}
    </g>`,
      )
      .join('')}</svg>`;
}

function screen(label, id) {
  return `<div class="bw-screen">
    <div>${label}</div><div id="bench-${id}-led"></div>
    <span id="bench-${id}"></span></div>`;
}

function sweepCells() {
  return SEGMENTS.map(
    (segment, i) => `<div>
    <strong>${segment.toUpperCase()}</strong><small>${names[i]}</small>
    ${['off', 'on']
      .map(
        (state) => `<button type="button" data-bench-sweep="${segment}-${state}">
      <span>${
        state === 'off' ? 'Off' : 'On'
      }</span><b></b><svg viewBox="0 0 100 5" preserveAspectRatio="none" aria-hidden="true"></svg>
    </button>`,
      )
      .join('')}</div>`,
  ).join('');
}

export function mountBench({ main, recording, campaign, scenario }) {
  const root = document.createElement('section');
  root.className = 'bench';
  root.innerHTML = `
    <div class="page-title">
      <div><div class="kicker">Devices · Browser model</div><h1>Display workbench</h1>
        <p>See how a broken segment turns an 8 into a 0, then test other faults.</p></div>
      <div class="row wrap">
        <input id="bench-file" type="file" accept=".json,application/json" hidden>
        <button type="button" data-bench="import">Import JSON</button>
        <button type="button" class="blue" data-bench="export">Export case</button>
      </div>
    </div>
    <p class="bw-notice" role="status"></p>
    <div class="bw-main">
      <section class="bw-stage" aria-label="Simulated counter" tabindex="-1">
        <div class="row spread wrap"><h2>Live comparison</h2><span id="bench-phase"></span></div>
        <div class="bw-screens">${screen('Clean signal', 'expected')}${screen(
          'Test signal',
          'observed',
        )}</div>
        <div id="bench-status" aria-live="polite" aria-atomic="true">
          <strong id="bench-kind"></strong><p id="bench-reason"></p>
        </div>
        <div class="bw-play">
          <div class="row spread wrap">
            <div class="row">
              <button type="button" data-bench="play">Play</button>
              <button type="button" data-bench="prev" aria-label="Previous count">‹</button>
              <button type="button" data-bench="next" aria-label="Next count">›</button>
            </div>
            <label>Count <input type="number" id="bench-count" min="0" required></label>
          </div>
          <input type="range" id="bench-timeline" aria-label="Current count" min="0">
          <div class="row spread"><span>0</span><button data-bench="jump" type="button"></button><span id="bench-limit"></span></div>
        </div>
      </section>
      <section class="block bw-config">
        <div class="row spread"><h2>Fault settings</h2><button type="button" class="plain" data-bench="reset">Reset</button></div>
        <div class="bw-pair">
          <label>Display<select id="bench-digits"><option value="1">1 digit</option><option value="4">4 digits</option></select></label>
          <label>Digit position<select id="bench-position"></select></label>
        </div>
        <label>Segment<select id="bench-segment">${SEGMENTS.map(
          (s) => `<option value="${s}">${segmentName(s)}</option>`,
        ).join('')}</select></label>
        <div class="bw-toggle" role="group" aria-label="Forced segment state">
          <button type="button" data-bench-stuck="off">Stuck off</button>
          <button type="button" data-bench-stuck="on">Stuck on</button>
        </div>
        <div class="bw-pair">
          <label>First count<input type="number" id="bench-start" min="0" required></label>
          <label>Duration (counts)<input type="number" id="bench-duration" min="1" required></label>
        </div>
        <p class="tiny" id="bench-window"></p>
        <button type="button" data-bench="full" class="ghost-blue">Test the full range</button>
      </section>
    </div>
    <section class="block bw-section">
      <div class="row spread wrap"><h2>Selected fault</h2>
        <button type="button" data-bench="report">Export report</button></div>
      <dl class="bw-summary"></dl>
      <div class="bw-jumps row wrap">
        <button data-bench="issue" type="button"></button>
        <button data-bench="recovery" type="button"></button>
      </div>
    </section>
    <section class="block bw-section">
      <div class="row spread wrap"><h2>Segment sweep</h2><span id="bench-trials" class="tiny"></span></div>
      <p id="bench-caption"></p>
      <div class="bw-sweep">${sweepCells()}</div>
      <div class="bw-key row wrap"><span>Wrong digit</span><span>Invalid pattern</span><span>No visible change</span></div>
      <div class="row spread wrap bw-result">
        <div><strong id="bench-explain"></strong>
          <p class="tiny">A wrong reading forms a different number. An invalid pattern has no digit and appears as “?”.</p></div>
        <button type="button" data-bench="inspect">View on display</button>
      </div>
    </section>
    <section class="block bw-section">
      <div class="row spread wrap"><h2>Can a wrong value look valid?</h2>
        <button type="button" data-bench="plausible" class="blue">Reproduce 0005 → 0009</button>
      </div>
      <p>Force the upper-right segment on for the entire range. Every 5 on the right reads as 9 and every 6 reads as 8. All ten thousand outputs still look like numbers.</p>
      <div class="row wrap"><button type="button" data-bench="campaign">Check all 70 host cases</button>
        <button type="button" data-bench="evidence" hidden>Download results</button></div>
      <p id="bench-proof" role="status"></p>
    </section>
    <section class="block bw-section bw-records">
      <div class="row spread wrap">
        <div><h2>Compare with recorded C runs</h2>
          <p>Two unchanged QNX Raspberry Pi examples ran on macOS with virtual pins. These fixed recordings are separate from your browser simulation.</p></div>
        <button type="button" data-bench="recording" aria-expanded="false" aria-controls="bench-host">Show recordings</button>
      </div>
      <div id="bench-host" hidden></div>
    </section>`;
  main.replaceChildren(root);
  const $ = (selector) => root.querySelector(selector);
  const field = (name) => $('#bench-' + name);
  const action = (name) => $('[data-bench="' + name + '"]');
  const notice = (text) => {
    $('.bw-notice').textContent = text;
  };
  let config,
    count,
    results,
    timer,
    disposed = false,
    revision = 0;
  let max;
  const label = (n) => String(n).padStart(config.digits, '0');
  function draw() {
    const frame = sample(config, count);
    field('expected-led').innerHTML = display(frame.controlMasks);
    field('observed-led').innerHTML = display(frame.observedMasks, frame.active ? config : null);
    field('expected').textContent = frame.expected;
    field('observed').textContent = frame.observed;
    $('.bw-stage').dataset.kind = frame.kind;
    field('phase').textContent = frame.active
      ? 'Fault active'
      : count < config.start
        ? 'Before fault'
        : 'After fault';
    field('kind').textContent = outcomes[frame.kind];
    const pin =
      'Segment ' +
      config.segment.toUpperCase() +
      ' (' +
      names[SEGMENTS.indexOf(config.segment)].toLowerCase() +
      ')';
    field('reason').textContent = {
      clean: `Both signals show ${frame.expected}. The fault is inactive.`,
      silent: `${pin} would already be ${config.stuck}. Both signals show ${frame.expected}.`,
      wrong: `${pin} is stuck ${config.stuck}. The counter reads ${frame.observed} instead of ${frame.expected}.`,
      unreadable: `${pin} is stuck ${config.stuck}. The highlighted pattern cannot form a decimal digit.`,
    }[frame.kind];
    field('timeline').value = field('count').value = count;
    action('prev').disabled = count === 0;
    action('next').disabled = count === max;
  }
  function pause() {
    clearInterval(timer);
    timer = null;
    action('play').textContent = 'Play';
    field('status').setAttribute('aria-live', 'polite');
  }
  function seek(n) {
    pause();
    count = Math.max(0, Math.min(n, max));
    draw();
  }
  function drawSweep() {
    const { summary, sweep } = results;
    const range = label(config.start) + (config.end === config.start ? '' : '–' + label(config.end));
    field('trials').textContent =
      '14 faults · ' + countText(14 * summary.active) + ' simulated readings';
    field('caption').textContent = `${
      places[config.digits - config.position - 1]
    } digit, count ${range}. Each button shows how many readings changed out of ${countText(
      summary.active,
    )}. Choose one to inspect it.`;
    for (const row of sweep) {
      const key = row.segment + '-' + row.stuck;
      const button = $('[data-bench-sweep="' + key + '"]');
      const message = `${segmentName(row.segment)}, stuck ${row.stuck}. ${countText(
        row.wrong,
      )} wrong, ${countText(row.unreadable)} invalid, ${countText(row.silent)} unchanged.`;
      button.title = message;
      button.setAttribute('aria-label', message);
      button.setAttribute('aria-pressed', String(key === config.segment + '-' + config.stuck));
      button.querySelector('b').textContent = countText(row.wrong + row.unreadable);
      let left = 0;
      button.querySelector('svg').innerHTML = ['wrong', 'unreadable', 'silent']
        .map((kind) => {
          const width = (100 * row[kind]) / summary.active;
          const rect = `<rect x="${left}" y="0" width="${width}" height="5" class="bw-${kind}"/>`;
          left += width;
          return rect;
        })
        .join('');
    }
    field('explain').textContent = `${segmentName(config.segment)}, stuck ${
      config.stuck
    } · ${countText(summary.wrong)} wrong, ${countText(summary.unreadable)} invalid, ${countText(
      summary.silent,
    )} unchanged`;
  }
  function load(input) {
    const next = validateCase(input);
    const measurements = report(next);
    pause();
    revision++;
    notice('');
    config = next;
    results = measurements;
    const { summary } = results;
    max = summary.values - 1;
    field('digits').value = config.digits;
    field('position').innerHTML = Array.from(
      { length: config.digits },
      (_, i) => `<option value="${i}">${places[config.digits - i - 1]}</option>`,
    ).join('');
    field('position').value = config.position;
    field('position').disabled = config.digits === 1;
    field('segment').value = config.segment;
    for (const b of root.querySelectorAll('[data-bench-stuck]'))
      b.setAttribute('aria-pressed', String(b.dataset.benchStuck === config.stuck));
    field('count').max = field('timeline').max = field('start').max = max;
    field('start').value = config.start;
    field('duration').max = max - config.start + 1;
    field('duration').value = summary.active;
    field('window').textContent = `Active from ${label(config.start)} through ${label(
      config.end,
    )}, inclusive.`;
    field('limit').textContent = max;
    action('jump').textContent = 'Fault starts at ' + label(config.start);
    action('full').disabled = summary.active === summary.values;
    $('.bw-summary').innerHTML = [
      ['Wrong digit', summary.wrong],
      ['Invalid pattern', summary.unreadable],
      ['Silent fault', summary.silent],
      ['Outside fault', summary.clean],
    ]
      .map(([name, n]) => `<div><dt>${name}</dt><dd>${countText(n)}</dd></div>`)
      .join('');
    for (const [key, name, value] of [
      ['issue', 'First mismatch', summary.firstMismatch],
      ['recovery', 'Next correct reading', summary.recovery],
    ]) {
      action(key).disabled = value === null;
      action(key).textContent = name + ' · ' + (value === null ? 'None' : label(value));
    }
    drawSweep();
    seek(summary.firstMismatch ?? config.start);
  }
  function inspect(n) {
    seek(n);
    const stage = $('.bw-stage');
    stage.focus({ preventScroll: true });
    stage.scrollIntoView({ block: 'nearest' });
  }

  function exportJSON(filename, data) {
    const anchor = document.createElement('a');
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2) + '\n'], { type: 'application/json' }),
    );
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  field('file').onchange = async (event) => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    const prior = revision;
    try {
      if (file.size > 65536) throw Error('Choose a case or report under 64 KiB.');
      const input = JSON.parse(await file.text());
      if (disposed || prior !== revision) return;
      load(input?.schema === 'qnx-hub/bench-report-v1' ? verifyReport(input).config : input);
      notice('Imported the settings and recalculated every result in this browser.');
    } catch (e) {
      if (!disposed && prior === revision) notice('Import failed. ' + e.message);
    }
  };
  field('digits').onchange = (e) => {
    const digits = Number(e.target.value);
    const start = Math.min(config.start, 10 ** digits - 1);
    const position = digits - 1;
    load({ ...config, digits, position, start, end: Math.min(config.end, 10 ** digits - 1) });
  };
  field('position').onchange = (e) => load({ ...config, position: Number(e.target.value) });
  field('segment').onchange = (e) => load({ ...config, segment: e.target.value });
  field('timeline').oninput = (e) => seek(Number(e.target.value));
  for (const name of ['count', 'start', 'duration']) {
    field(name).onchange = (e) => {
      const el = e.target;
      if (!el.checkValidity()) {
        notice(`Use a whole number from ${el.min} to ${el.max} for ${name}.`);
        el.value =
          name === 'count' ? count : name === 'start' ? config.start : results.summary.active;
        return;
      }
      const value = Math.max(0, el.valueAsNumber);
      notice('');
      if (name === 'count') return seek(value);
      if (name === 'duration') return load({ ...config, end: config.start + value - 1 });
      const end = Math.min(max, value + results.summary.active - 1);
      const clipped = end - value + 1 < results.summary.active;
      load({ ...config, start: value, end });
      if (clipped) notice('Duration shortened to fit the counter range.');
    };
  }
  field('count').onfocus = pause;
  async function host(button) {
    const box = field('host');
    if (!box.hidden) {
      box.hidden = true;
      button.setAttribute('aria-expanded', 'false');
      button.textContent = 'Show recordings';
      return;
    }
    button.disabled = true;
    try {
      if (!recording) {
        const res = await fetch('/sample-report.json');
        if (!res.ok) throw Error();
        recording = await res.json();
      }
      if (disposed) return;
      if (
        recording.target !== 'host' ||
        !Array.isArray(recording.displays) ||
        recording.displays.length !== 2
      )
        throw Error();
      const rows = [1, 4].map((width) => {
        const row = recording.displays.find((item) => item.digits === width);
        const { control, fault } = row;
        if (
          control.values !== 10 ** width ||
          control.mismatches !== 0 ||
          fault.values !== control.values ||
          fault.mismatches !== 1 ||
          fault.expected !== '8'.padStart(width, '0') ||
          fault.observed !== '0'.repeat(width) ||
          fault.next !== '9'.padStart(width, '0')
        )
          throw Error();
        return `<li><strong>${width}-digit sample</strong>
          <span>${countText(control.values)} clean readings</span>
          <span>${fault.expected} → ${fault.observed} · Recovered at ${fault.next}</span>
          <button type="button" data-bench-reference="${width}">Try in model</button></li>`;
      });
      box.innerHTML = `<p>The host model disabled the middle segment of the ones digit for one reading. Neither test used a QNX target or a physical board.</p><ul>${rows.join(
        '',
      )}</ul>`;
      box.hidden = false;
      button.setAttribute('aria-expanded', 'true');
      button.textContent = 'Hide recordings';
    } catch {
      recording = null;
      notice('The recorded host experiment could not be loaded.');
    } finally {
      button.disabled = false;
    }
  }
  async function compareCampaign(button) {
    const proof = field('proof');
    button.disabled = true;
    proof.textContent = 'Checking all segment and position combinations…';
    try {
      if (!campaign) campaign = await fetch('/bench-study.json').then((r) => r.json());
      if (disposed) return;
      const totals = { cases: 0, counts: 0, wrong: 0, unreadable: 0, silent: 0 };
      if (campaign.target !== 'host' || campaign.displays.length !== 2) throw Error();
      for (const digits of [1, 4]) {
        const trials = campaign.displays.find((d) => d.digits === digits).campaign;
        if (trials.length !== 14 * digits) throw Error();
        for (let position = 0; position < digits; position++) {
          const model = report({
            ...DEFAULT_CASE,
            digits,
            position,
            start: 0,
            end: 10 ** digits - 1,
          });
          for (const simulated of model.sweep) {
            const saved = trials.find(
              (c) =>
                c.position === position &&
                c.segment === simulated.segment &&
                c.stuck === simulated.stuck,
            );
            if (
              !saved ||
              !['wrong', 'unreadable', 'silent', 'firstMismatch'].every(
                (k) => simulated[k] === saved[k],
              )
            )
              throw Error();
            totals.cases++;
            totals.counts += 10 ** digits;
            for (const k of ['wrong', 'unreadable', 'silent']) totals[k] += simulated[k];
          }
        }
      }
      if (Object.keys(totals).some((k) => totals[k] !== campaign.totals[k])) throw Error();
      proof.textContent = `All ${totals.cases} simulations match the recorded host summaries. Across ${countText(totals.counts)} readings there were ${countText(totals.wrong)} wrong digits, ${countText(totals.unreadable)} invalid patterns and ${countText(totals.silent)} unchanged outputs. The C runs used virtual pins.`;
      action('evidence').hidden = false;
    } catch {
      action('evidence').hidden = true;
      proof.textContent = 'Host evidence unavailable or inconsistent with this model.';
    } finally {
      button.disabled = false;
    }
  }
  root.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button || button.disabled) return;
    const { bench, benchStuck, benchSweep, benchReference } = button.dataset;
    if (bench === 'play') {
      if (timer) return pause();
      if (count === max) seek(0);
      button.textContent = 'Pause';
      field('status').setAttribute('aria-live', 'off');
      timer = setInterval(() => {
        if (!root.isConnected || disposed) return pause();
        count++;
        draw();
        if (count === max) pause();
      }, 650);
      return;
    }
    pause();
    if (benchStuck) return load({ ...config, stuck: benchStuck });
    if (benchSweep) {
      const [segment, stuck] = benchSweep.split('-');
      return load({ ...config, segment, stuck });
    }
    if (benchReference) {
      const digits = Number(benchReference);
      load({ ...DEFAULT_CASE, digits, position: digits - 1 });
      return inspect(config.start);
    }
    switch (bench) {
      case 'plausible':
        load({ ...DEFAULT_CASE, segment: 'b', stuck: 'on', start: 0, end: 9999 });
        return inspect(5);
      case 'campaign':
        return compareCampaign(button);
      case 'evidence':
        return exportJSON('bench-study.json', campaign);
      case 'prev':
        return seek(count - 1);
      case 'next':
        return seek(count + 1);
      case 'jump':
        return seek(config.start);
      case 'reset':
        return load(DEFAULT_CASE);
      case 'inspect':
      case 'issue':
        return inspect(results.summary.firstMismatch ?? config.start);
      case 'recovery':
        return inspect(results.summary.recovery);
      case 'full':
        return load({ ...config, start: 0, end: max });
      case 'recording':
        return host(button);
      case 'import':
        return field('file').click();
      case 'export':
        return exportJSON('display-case.json', config);
      case 'report':
        return exportJSON('display-report.json', results);
    }
  });
  load(scenario ?? DEFAULT_CASE);
  return () => {
    disposed = true;
    pause();
  };
}

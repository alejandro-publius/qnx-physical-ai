import { evaluate, validateCase } from '../replay/model.mjs';
import { simulatePair, reduceCase } from '../replay/reduce.mjs';

const applications = { scoreboard: 'Scoreboard', platform: 'Station sign' };
const $ = (selector) => document.querySelector(selector);

// Previews never count as measurements. Real outputs come from the C processes.
export function preview(scenario) {
  return simulatePair(scenario);
}

export function describeEvents({ events }) {
  let current;
  return events.map((event) => {
    let reason = 'First update';
    if (current) {
      if (event.generation < current.generation)
        return [
          'Old session',
          `Session ${current.generation} is active. Keep ${current.value} and ignore the delayed ${event.value} from session ${event.generation}.`,
        ];
      if (event.generation === current.generation && event.sequence <= current.sequence)
        return [
          'Repeat or older',
          `Message ${event.sequence} is no newer than ${current.sequence}. Keep ${current.value}.`,
        ];
      reason = event.generation > current.generation ? 'Reconnect' : 'New value';
    }
    current = event;
    return [
      reason,
      reason === 'Reconnect'
        ? `Session ${event.generation} replaces the previous session. Its sequence can start over at ${event.sequence}.`
        : `Use ${event.value} from message ${event.sequence} in session ${event.generation}.`,
    ];
  });
}

// The default pair uses two positions. GPIO recordings preserve leading zeroes.
const digits = [
  'abcdef',
  'bc',
  'abdeg',
  'abcdg',
  'bcfg',
  'acdfg',
  'acdefg',
  'abc',
  'abcdefg',
  'abcdfg',
];
const segments = ['M7 4h26', 'M36 8v24', 'M36 40v24', 'M7 68h26', 'M4 40v24', 'M4 8v24', 'M7 36h26'];
function led(value, width = 2) {
  if (!/^\d{1,4}$/.test(String(value))) throw Error('Invalid display value.');
  return `<svg viewBox="-1 0 ${50 * width - 8} 72" class="rp-led" aria-hidden="true">${[...String(value).padStart(width, '0')].map((x, i) => `<g transform="translate(${50 * i},0)">${segments.map((d, j) => `<path d="${d}" opacity="${digits[+x].includes('abcdefg'[j]) ? 1 : 0.075}"/>`).join('')}</g>`).join('')}</svg><span class="rp-sr">${value}</span>`;
}

export function createReplayView({
  main,
  dlg,
  modal,
  btn,
  request,
  h,
  download,
  jsonFile,
  chooseFile,
  readJSON,
  fail,
  notify,
  go,
  recordings,
  saveCase,
}) {
  let incoming, reduced, parent;
  let original,
    scenario,
    pair,
    notes,
    saved = [],
    consumer = 'scoreboard',
    index = 0;
  let generation = 0,
    timer,
    startAtFirst = true,
    busy = false,
    seen = new Map();
  const key = () => consumer + JSON.stringify(scenario);
  const button = (action, ...args) => btn('rp-' + action, ...args);
  const size = () => scenario.events.length;
  function pause() {
    clearInterval(timer);
    timer = null;
    const play = $('#rp-play');
    if (play) play.textContent = 'Play';
  }
  function stop() {
    pause();
    generation++;
  }
  function load(input, app = consumer, record) {
    const next = validateCase(input);
    stop();
    scenario = next;
    consumer = app;
    if (record) seen.set(key(), record);
    pair = record ?? seen.get(key()) ?? preview(scenario);
    notes = describeEvents(scenario);
    index = (pair.legacy.firstMismatch ?? pair.fixed.firstMismatch ?? size()) - 1;
    startAtFirst = true;
  }
  async function open() {
    if (!original) {
      const epoch = generation;
      main.innerHTML = '<p class="page-title">Loading replay…</p>';
      const sample = recordings
        ? recordings.scoreboard.fixed.scenario
        : await fetch('/replay/late-score.json').then((r) => r.json());
      if (epoch !== generation) return;
      original = validateCase(sample);
      if (recordings) {
        for (const app of Object.keys(applications))
          seen.set(app + JSON.stringify(original), recordings[app]);
      }
      if (!scenario && !incoming) load(original);
    }
    if (incoming) {
      parent = undefined;
      load(incoming, 'scoreboard');
      incoming = undefined;
    }
    mount();
  }
  function suggestReduction() {
    const model = simulatePair(scenario);
    for (const mode of ['legacy', 'fixed']) {
      if (pair[mode].actual.some((v, i) => v !== model[mode].actual[i])) {
        throw Error(
          'The recording differs from the two display models. A model reduction could change the defect. Preserve the full case.',
        );
      }
    }
    reduced = reduceCase(scenario);
    const { kept, removed, explanation, checks, minimality } = reduced;
    const result = simulatePair(reduced.scenario);
    modal(
      'Smallest failing case',
      `
      <p>${h(explanation)}</p>
      <div class="ws-reduction"><strong>${size()} → ${kept.length} events</strong>
      <span>${h(minimality)} for the two display models · ${checks} state checks</span></div>
      <ol class="ws-kept">${kept
        .map((n, i) => {
          const e = scenario.events[n - 1],
            a = result.legacy.actual[i],
            b = result.fixed.actual[i];
          return `<li><b>Event ${n}</b><span>Session ${e.generation} · message ${e.sequence}</span>
        <strong class="${a !== b ? 'bad' : 'good'}">${a !== b ? 'Original ' + a + ' · patched ' + b : 'Both ' + b}</strong></li>`;
        })
        .join('')}</ol>
      <p>${removed.length ? 'Removed events ' + removed.join(', ') + '.' : 'No more events can be removed.'}
      ${recordings ? 'Edited inputs use the browser model. Export the case to verify it in C.' : 'Run both versions to check this sequence in C.'}</p>
      <div class="row wrap">${removed.length ? button('apply-min', 'Use reduced case', 'check', 'blue') : ''}
      ${button('save-min', 'Download JSON', 'download')}${button('share-min', 'Save to Casebook', 'stack')}</div>`,
      true,
    );
  }
  function screen(title, report) {
    const n = report.actual[index],
      bad = n !== report.expected[index];
    return `<section class="rp-screen ${bad ? 'rp-bad' : ''}">
      <div><strong>${title}</strong><span>${bad ? 'Mismatch' : 'Match'}</span></div>
      <div class="rp-display">${
        consumer === 'scoreboard'
          ? `<div class="rp-name"><small>HOME</small>Bay City</div>`
          : `<div class="rp-name"><small>PLATFORM</small>Northbound</div>`
      }${led(n)}</div>
      <div class="rp-rule">${report.passed ? `All ${size()} events match` : `First mismatch at event ${report.firstMismatch}`}</div>
    </section>`;
  }
  function draw() {
    const e = scenario.events[index],
      [kind, why] = notes[index];
    const expected = pair.fixed.expected[index];
    $('#rp-stage').innerHTML = screen('Original', pair.legacy) + screen('Patched', pair.fixed);
    $('#rp-detail').innerHTML = `<strong>${kind} · Event ${index + 1}</strong><span>${why}</span>`;
    $('#rp-position').textContent = `${index + 1} / ${size()}`;
    $('#rp-current').innerHTML =
      `<dt>Session</dt><dd>${e.generation}</dd><dt>Message</dt><dd>${e.sequence}</dd><dt>Incoming value</dt><dd>${e.value}</dd><dt>Expected display</dt><dd>${expected}</dd>`;
    const steps = $('#rp-track');
    const active = steps.children[index];
    for (const b of steps.children) b.setAttribute('aria-pressed', String(b === active));
    if (
      active.offsetLeft < steps.scrollLeft ||
      active.offsetLeft + active.offsetWidth > steps.scrollLeft + steps.clientWidth
    )
      steps.scrollLeft = active.offsetLeft - (steps.clientWidth - active.offsetWidth) / 2;
    $('#rp-prev').disabled = index === 0;
    $('#rp-next').disabled = index === size() - 1;
  }
  async function virtualDisplays(epoch) {
    let report = recordings?.displayLab;
    if (!report) {
      const response = await fetch('/sample-report.json');
      if (!response.ok) throw Error('The virtual display recording is unavailable.');
      report = await response.json();
    }
    if (epoch !== generation || dlg.open) return;
    const samples = [1, 4].map((width) => report.displays?.find((row) => row.digits === width));
    if (
      report.target !== 'host' ||
      !samples.every(
        (row) =>
          row &&
          row.control?.values === 10 ** row.digits &&
          row.fault?.values === row.control.values &&
          row.control.mismatches === 0 &&
          row.fault.mismatches === 1 &&
          [row.fault.expected, row.fault.observed, row.fault.next].every(
            (n) => typeof n === 'string' && n.length === row.digits && /^\d+$/.test(n),
          ),
      )
    )
      throw Error('The recording does not contain both complete host experiments.');
    modal(
      'Virtual displays',
      `<p>Two unchanged QNX Raspberry Pi counter samples ran on a Mac with simulated GPIO pins. These recordings are independent of your replay case. No QNX target or physical board was used.</p>
      <label class="field">Counter program<select id="rp-digits"><option value="1">One digit · 0–9</option><option value="4">Four digits · 0000–9999</option></select></label>
      <div id="rp-sample" aria-live="polite" aria-atomic="true"></div>
      <div class="rp-record row wrap"><a id="rp-original" target="_blank" rel="noopener noreferrer">View original C source ↗</a>
        <button type="button" id="rp-sample-save">Download host recording (JSON)</button></div>`,
      true,
    );
    $('#rp-sample-save').onclick = () => jsonFile('sample-report.json', report);
    const selector = $('#rp-digits');
    function show() {
      const { digits: width, control, fault } = samples[selector.selectedIndex];
      const file = width === 1 ? '7-segment-display' : '4-digit-7-segment-display';
      $('#rp-original').href =
        'https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/blob/4d3db29046f3a732508f976bcb94970326838aba/' +
        file +
        '/c/src/' +
        file +
        '.c';
      const card = (
        name,
        value,
        run,
      ) => `<section class="rp-screen ${run.mismatches ? 'rp-bad' : ''}">
        <div><strong>${name}</strong></div>${led(value, width)}
        <div class="rp-rule">${run.mismatches} ${run.mismatches === 1 ? 'mismatch' : 'mismatches'} in ${run.values.toLocaleString('en-US')} values</div></section>`;
      $('#rp-sample').innerHTML = `<div class="rp-counter-pair">
        ${card('Clean run', fault.expected, control)}${card('Injected fault', fault.observed, fault)}
        </div><p>The virtual board briefly switched off the middle segment of the last digit. The display read <b>${h(fault.observed)}</b> instead of <b>${h(fault.expected)}</b>. The next value, <b>${h(fault.next)}</b>, displayed correctly.</p>`;
    }
    selector.onchange = show;
    show();
  }
  function mount() {
    pause();
    const verified = Boolean(pair.source);
    const source =
      {
        preview: 'Local C · POSIX pipes',
        import: 'Imported pair · ' + pair.fixed.target + ' · Origin unverified',
        recording: 'Recorded C · POSIX pipes',
      }[pair.source] || 'Browser model · No C run';
    main.innerHTML = `<section class="replay">
      <div class="page-title"><div><div class="kicker">QNX Hub &nbsp; / &nbsp; Replay</div><h1>Fork a failure</h1>
      <p>Can a delayed message roll back a display after reconnecting?</p></div>
      <div class="row wrap">${button('import', 'Import case', 'fileup')}${button('fork', 'Fork case', 'branch')}${recordings ? button('displays', 'Virtual displays', 'chip', 'blue') : button('bundle', 'Export workflow', 'download', 'blue')}</div></div>
      <div class="rp-grid"><div class="rp-console">
        <div class="row spread wrap"><strong id="rp-name">${h(scenario.id)}</strong><span id="rp-source">${h(source)}</span></div>
        <div id="rp-stage"></div>
        <div class="rp-controls">${button('play', 'Play', null, '', 'id="rp-play"')}${button('prev', '', 'left', '', 'id="rp-prev" aria-label="Previous event"')}${button('next', '', 'arrow', '', 'id="rp-next" aria-label="Next event"')}
        <span id="rp-position"></span><span class="rp-mark">Mismatch</span></div>
        <div id="rp-track" role="group" aria-label="Event timeline">${scenario.events
          .map((e, i) => {
            const bad = [pair.legacy, pair.fixed].some(
              (report) => report.expected[i] !== report.actual[i],
            );
            return button(
              'step',
              String(i + 1),
              null,
              bad ? 'rp-diff' : '',
              `data-i="${i}" aria-label="Event ${i + 1}${bad ? ', mismatch' : ''}"`,
            );
          })
          .join('')}</div>
        <div id="rp-detail" aria-live="polite"></div>
      </div>
      <aside class="block rp-panel"><label class="field">Display program<select id="rp-consumer">${Object.entries(
        applications,
      )
        .map(
          ([key, value]) =>
            `<option value="${key}" ${consumer === key ? 'selected' : ''}>${value}</option>`,
        )
        .join('')}</select></label>
        <dl id="rp-current"></dl>
        ${recordings ? button('case', 'Download case', 'download', 'blue') : button('run', busy ? 'Running C programs…' : 'Run both versions', 'play', 'blue', busy ? 'disabled' : '')}
        <p class="tiny">${recordings ? 'The original case uses recorded host runs. Edited cases use a browser model.' : 'Compile the two versions locally. Use a prepared QNX 8 runner for native message passing.'}</p>
        ${verified ? button('report', 'Save paired report', 'file') : ''}
      </aside></div>
      <section class="ws-triage row spread wrap">
        <div><h2>Regression test</h2><p>${pair.legacy.passed ? 'The original output has no mismatch to minimize.' : 'Keep the first wrong value and the return to normal behavior.'}</p></div>
        <div class="row wrap">${parent ? button('restore', 'Restore original', 'history') : ''}
        ${button('reduce', 'Minimize case', 'filter', '', pair.legacy.passed ? 'disabled' : '')}
        ${button('store', 'Save to Casebook', 'stack')}</div>
      </section>
      <section class="rp-samples row spread wrap">
        <div><h2>Virtual displays</h2><p>See how one missing segment changes a counter in two Raspberry Pi samples.</p></div>
        <div class="row wrap">${button('displays', 'View recordings', 'chip', '', 'aria-haspopup="dialog"')}<a class="link" href="#devices">Inject a fault →</a></div></section>
      <section class="block rp-log"><div class="row spread wrap"><h2>Event log</h2><div class="row wrap">
        ${button('reset', 'Reset case', 'history')}${button('clean', 'Try clean stream', 'check')}
        ${recordings ? '' : button('case', 'Case JSON', 'download')}</div></div>
      <div class="scroll"><table><thead><tr><th>Event</th><th>Session</th><th>Message</th><th>Input</th><th>Expected</th><th>Original</th><th>Patched</th></tr></thead>
      <tbody>${scenario.events.map((e, i) => `<tr><td>${i + 1} · ${notes[i][0]}</td><td>${e.generation}</td><td>${e.sequence}</td><td>${e.value}</td><td>${pair.fixed.expected[i]}</td>${[pair.legacy, pair.fixed].map((r) => `<td class="${r.actual[i] === r.expected[i] ? '' : 'bad'}">${r.actual[i]}${r.actual[i] === r.expected[i] ? '' : ' ×'}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
      ${verified ? `<div class="digest">Case SHA-256 &nbsp;<code>${h(pair.fixed.caseSha256)}</code></div>` : ''}
      </section>
      <section class="block rp-log"><h2>Try the case in another project</h2>
      <p>Feed each update to your own program in order. Record one displayed value per event, even when the value stays the same. Check the array here without uploading your code.</p>
      <div class="row wrap">${button('check', 'Check observed values', 'fileup')}${recordings ? '' : button('pair', 'Import paired report', 'fileup') + btn('transport', 'Match transport.h', 'match')}</div>
      <div id="rp-check" role="status"></div></section>
    </section>`;
    $('#rp-consumer').onchange = (e) => {
      load(scenario, e.target.value);
      mount();
      $('#rp-consumer').focus();
    };
    draw();
  }
  async function history(box) {
    const records = await request('replay/history');
    if (!box.isConnected || !records.length) return;
    saved = records;
    box.innerHTML = `<section class="block rp-history"><h2>Replay</h2>${saved.map(({ source, savedAt, legacy: a, fixed: b }, i) => `<button data-act="rp-open" data-i="${i}" class="result"><span><b>${h(a.scenario.id)} · ${applications[a.consumer]}</b><small>${source === 'import' ? 'Imported' : 'Local'} · ${h(a.target)} · ${h(new Date(savedAt).toLocaleString())}</small></span><strong class="${b.passed ? 'good' : 'bad'}">${a.passed ? 'Pass' : 'Fail'} → ${b.passed ? 'Pass' : 'Fail'}</strong></button>`).join('')}</section>`;
  }
  async function action(el) {
    const epoch = generation;
    const body = { scenario, consumer };
    const take = (callback) =>
      chooseFile('.json', async ([file]) => {
        const input = await readJSON(file);
        if (epoch === generation) await callback(input);
      });
    if (el.dataset.act !== 'rp-play') pause();
    switch (el.dataset.act) {
      case 'rp-store':
        return saveCase(scenario);
      case 'rp-reduce':
        return suggestReduction();
      case 'rp-save-min':
        return jsonFile(reduced.scenario.id + '.json', reduced.scenario);
      case 'rp-share-min':
        dlg.close();
        return saveCase(reduced.scenario);
      case 'rp-apply-min':
        parent = scenario;
        load(reduced.scenario);
        dlg.close();
        return mount();
      case 'rp-restore':
        load(parent);
        parent = undefined;
        return mount();
      case 'rp-displays':
        return virtualDisplays(epoch);
      case 'rp-play':
        if (timer) return pause();
        if (startAtFirst || index === size() - 1) {
          startAtFirst = false;
          index = 0;
          draw();
        }
        if (size() === 1) return;
        el.textContent = 'Pause';
        timer = setInterval(() => {
          index++;
          draw();
          if (index === size() - 1) pause();
        }, 1050);
        return;
      case 'rp-step':
        startAtFirst = false;
        index = Number(el.dataset.i);
        return draw();
      case 'rp-next':
        startAtFirst = false;
        index = Math.min(index + 1, size() - 1);
        return draw();
      case 'rp-prev':
        startAtFirst = false;
        index = Math.max(index - 1, 0);
        return draw();
      case 'rp-reset':
        parent = undefined;
        load(original);
        return mount();
      case 'rp-clean':
        parent = undefined;
        load({
          ...original,
          id: 'clean-stream',
          events: original.events.filter((_, i) => i !== 4 && i !== 6),
        });
        return mount();
      case 'rp-case':
        return jsonFile(scenario.id + '.json', scenario);
      case 'rp-report':
        return jsonFile(scenario.id + '-' + consumer + '.json', {
          legacy: pair.legacy,
          fixed: pair.fixed,
        });
      case 'rp-import':
        return take((input) => {
          load(input);
          parent = undefined;
          mount();
        });
      case 'rp-pair':
        return take(async (input) => {
          const rec = await request('replay/import', input);
          if (epoch !== generation) return notify('Report saved in Runs.');
          load(rec.fixed.scenario, rec.fixed.consumer, rec);
          mount();
        });
      case 'rp-open': {
        const rec = saved[+el.dataset.i];
        parent = undefined;
        load(rec.fixed.scenario, rec.fixed.consumer, rec);
        return go('replay');
      }
      case 'rp-check': {
        modal(
          'Check another display',
          `<p>Paste an array of ${size()} observed values for <b>${h(scenario.id)}</b>. Use integers from 0 to 99.</p>
          <label class="field">Observed values<textarea id="rp-values" rows="3" placeholder="[7, 8, …]"></textarea></label>
          <div class="row wrap">${button('evaluate', 'Compare', 'check', 'blue')}${button('array', 'Load JSON', 'fileup')}</div>
          <div role="status" id="rp-observed"></div>`,
        );
        return;
      }
      case 'rp-array':
        return take((data) => {
          if ($('#rp-values')) $('#rp-values').value = JSON.stringify(data);
        });
      case 'rp-evaluate': {
        const box = $('#rp-observed');
        box.textContent = '';
        const r = evaluate(scenario, JSON.parse($('#rp-values').value)),
          i = r.firstMismatch - 1;
        box.innerHTML = r.passed
          ? `<p class="good">All ${size()} values match.</p>`
          : `<p class="bad">Mismatch at event ${i + 1}. Expected ${r.expected[i]}, observed ${r.actual[i]}.</p>`;
        return;
      }
      case 'rp-run': {
        if (busy) return;
        busy = true;
        el.disabled = true;
        el.textContent = 'Running both…';
        try {
          const rec = await request('replay/run', body);
          if (epoch === generation) load(scenario, consumer, rec);
          else notify('Replay saved in Runs.');
        } finally {
          busy = false;
          if ($('#rp-stage')) mount();
        }
        return;
      }
      case 'rp-fork': {
        modal(
          'Fork case',
          `<p>Edit any event or add a row. Higher sessions replace older sessions. Within a session, the message number must increase.</p>
          <label class="field">Case ID<input id="rp-id" maxlength="48" value="${h(scenario.id.slice(0, 43).replace(/-$/, ''))}-fork"></label>
          <label class="field">Session, message, value · one event per line<textarea id="rp-editor" rows="9" spellcheck="false">${scenario.events.map((e) => [e.generation, e.sequence, e.value].join(', ')).join('\n')}</textarea></label>
          <div class="row wrap">${button('apply', 'Preview fork', 'branch', 'blue')}<span class="tiny">Up to 64 events</span></div>`,
        );
        return;
      }
      case 'rp-apply': {
        const events = $('#rp-editor')
          .value.trim()
          .split(/\r?\n/)
          .map((line, i) => {
            if (!/^\s*\d+\s*,\s*\d+\s*,\s*\d+\s*$/.test(line))
              throw new Error('Use three comma-separated integers on line ' + (i + 1) + '.');
            const [generation, sequence, value] = line.split(',').map(Number);
            return { generation, sequence, value };
          });
        load({ ...scenario, id: $('#rp-id').value.trim(), events });
        dlg.close();
        return mount();
      }
      case 'rp-bundle': {
        const b = await request('replay/bundle', body);
        if (epoch !== generation || dlg.open) return;
        modal(
          'Export regression test',
          `<p><b>${h(scenario.id)} · ${applications[consumer]}</b></p>
          <p>The default Action checks the patched C example on Ubuntu. To test your own program, set <code>REPLAY_INPUT</code> to <code>observations</code> and supply fresh output as described in <code>.qnx-replay/README.md</code>.</p>
          <p>Review both hidden folders before adding them to a project. A native QNX run needs the CLI and a prepared target.</p>
          <div class="digest">Manifest SHA-256 <code>${h(b.digest)}</code></div>
          <details><summary>GitHub Actions workflow</summary><pre>${h(b.workflow)}</pre></details>
          ${button('zip', 'Download ZIP', 'download', 'blue')}`,
          true,
        );
        return;
      }
      case 'rp-zip': {
        const bytes = await request('replay/zip', body);
        return download(body.scenario.id + '-' + body.consumer + '.zip', bytes);
      }
    }
  }
  return {
    open,
    stop,
    history,
    action,
    pick(input) {
      incoming = validateCase(input);
    },
  };
}

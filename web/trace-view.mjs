import { compareTraces, inspectTrace, TRACE_HEADER, TRACE_BYTES } from './traces.mjs';
import { describeEvents } from './replay.mjs';
import { icon } from './icons.mjs';

const sessions = new WeakMap();
const sides = ['before', 'after'];
const labels = { before: 'Before', after: 'After' };
const numberOf = (n, noun) => n + ' ' + noun + (n === 1 ? '' : 's');

function editor(side) {
  const id = 'trace-' + side;
  return `<div class="tr-input">
    <div class="row spread wrap">
      <label for="${id}">${labels[side]}</label>
      <button type="button" data-trace-file="${side}" aria-label="Choose ${labels[side]} CSV">${icon('file', 15)}Choose file</button>
      <input type="file" id="${id}-file" accept=".csv,text/csv,text/plain" hidden>
    </div>
    <textarea id="${id}" aria-describedby="trace-format" spellcheck="false" autocomplete="off" rows="7" placeholder="${TRACE_HEADER}&#10;1,1,7,7"></textarea>
    <p id="${id}-status" class="tiny" role="status"></p>
  </div>`;
}

function verdict({ before, after }) {
  if (!after) return before.passed ? 'The control matches at every event' : 'The control differs from the reference';
  if (after.passed) return before.passed ? 'Both runs match at every event' : 'After matches at every event';
  return before.passed ? 'After diverges at event ' + after.firstMismatch : 'Both runs have mismatches';
}

function observation(run, i) {
  const wrong = run.actual[i] !== run.expected[i];
  const marker = wrong ? '×' : run.recoveries.includes(i + 1) ? '↗' : '';
  return `<span class="${wrong ? 'tr-miss' : marker ? 'tr-recovered' : ''}">${run.actual[i]}${marker && '<small>' + marker + '</small>'}</span>`;
}

function overview(report, embedded) {
  const { before, after, scenario, source, delta } = report;
  const custom = source === 'supplied-csv';
  const context = custom ? (embedded ? 'Review CSV' : 'Imported CSV') + ' · Supplied observations' :
    'Host C example · Warehouse counter · ' + (after ? 'Legacy vs fixed' : 'Legacy control');
  const description = after
    ? `${delta.resolved.length} resolved · ${delta.introduced.length} introduced · ${delta.persistent.length} persistent`
    : 'One recording with the delayed update and duplicate removed.';
  const steps = scenario.events.map(({ value }, i) => {
    const text = (name, run) => name + ' ' + run.actual[i] +
      (run.mismatches.includes(i + 1) ? ' mismatch' : run.recoveries.includes(i + 1) ? ' recovery' : ' match');
    const title = `Event ${i + 1}, input ${value}, expected ${before.expected[i]}, ` +
      text(after ? 'Before' : 'Control', before) + (after ? ', ' + text('After', after) : '');
    return `<button type="button" tabindex="-1" data-trace-step="${i + 1}" aria-controls="trace-event" aria-pressed="false" aria-label="${title}">
      <span>${i + 1}</span><span>${value}</span><span>${before.expected[i]}</span>
      ${observation(before, i)}${after ? observation(after, i) : ''}
    </button>`;
  }).join('');
  return `<section class="tr-board" aria-labelledby="trace-verdict">
    <div id="trace-summary">
      <div class="row tr-source">${icon('pulse', 17)}${context}</div>
      <h2 id="trace-verdict" tabindex="-1">${verdict(report)}</h2>
      <p>${numberOf(scenario.events.length, 'event')}${after ? ' · ' : '. '}${description}</p>
    </div>
    <div class="tr-matrix">
      <div class="tr-labels" aria-hidden="true">
        <span>Event</span><span>Input</span><span>Expected</span><span>${after ? 'Before' : 'Control'}</span>${after ? '<span>After</span>' : ''}
      </div>
      <div id="trace-steps" role="toolbar" aria-label="Inspect events with the left and right arrow keys">${steps}</div>
    </div>
    <div class="row wrap tr-key">
      <span>Select an event to inspect its values.</span>
      <span><b>×</b> Mismatch</span><span><b>↗</b> Recovery</span>
    </div>
  </section>
  <div class="tr-grid">
    <section class="block tr-inspector" aria-labelledby="trace-position">
      <div class="row wrap spread">
        <h2 id="trace-position"></h2>
        <div class="row tr-arrows">
          <button type="button" id="trace-prev" aria-label="Previous event">${icon('left', 16)}</button>
          <button type="button" id="trace-next" aria-label="Next event">${icon('arrow', 16)}</button>
        </div>
      </div>
      <div id="trace-event" aria-live="polite" aria-atomic="true"></div>
    </section>
    <section class="block tr-runs" aria-labelledby="trace-run-title">
      <h2 id="trace-run-title">Recorded values</h2>
      ${runSummary(before, after ? 'Before' : 'Control')}${after ? runSummary(after, 'After') : ''}
      <p>Recovery requires a later, newer update that matches with a change in the expected or observed value.</p>
    </section>
  </div>
  <div class="block tr-handoff row spread wrap">
    <div><h2>Reuse the inputs</h2>
      <p id="trace-scope">Replay uses its own display examples. Only the inputs transfer. Your application does not run here.</p></div>
    <button type="button" class="ghost-blue" id="trace-replay" aria-describedby="trace-scope">${icon('play', 16)}Open in Replay</button>
  </div>`;
}

function runSummary(run, name) {
  const jump = (label, n) => `<button type="button" class="plain" data-trace-jump="${n}">${label} at event ${n}${icon('arrow', 14)}</button>`;
  return `<div class="tr-run"><div class="row spread wrap"><strong>${name}</strong>
    <span class="${run.passed ? 'good' : 'bad'}">${run.passed ? 'All match' :
      run.mismatches.length + (run.mismatches.length === 1 ? ' mismatch' : ' mismatches')}</span></div>
    ${run.passed ? '' : jump('First mismatch', run.firstMismatch) +
      (run.firstRecovery ? jump('First recovery', run.firstRecovery) : '<p>No recovery recorded.</p>')}
  </div>`;
}

function detail({ scenario, before, after }, n) {
  const i = n - 1;
  const { generation, sequence, value } = scenario.events[i];
  const [title, note] = describeEvents(scenario)[i];
  function reading(run, name) {
    const state = run.mismatches.includes(n) ? 'Mismatch' : run.recoveries.includes(n) ? 'Recovery' : 'Match';
    return `<div><span>${name}</span><strong>${run.actual[i]}</strong><small class="${state === 'Mismatch' ? 'bad' : 'good'}">${state}</small></div>`;
  }
  return `<p class="tr-inputs">Session ${generation} · Sequence ${sequence} · Input ${value}</p>
    <div class="tr-reading">
      <div><span>Expected</span><strong>${before.expected[i]}</strong><small>Reference</small></div>
      ${reading(before, after ? 'Before' : 'Control')}${after ? reading(after, 'After') : ''}
    </div>
    <h3>${title}</h3><p>${note}</p>`;
}

function download(report) {
  const link = document.createElement('a');
  const data = new Blob([JSON.stringify(report, null, 2) + '\n'], { type: 'application/json' });
  link.href = URL.createObjectURL(data);
  link.download = 'trace-comparison.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

export function mountTraces({ main, openReplay, study, pair, useProject }) {
  const root = document.createElement('div');
  root.id = 'trace-view';
  const $ = selector => root.querySelector(selector);
  root.innerHTML = `<div class="page-title">
    <div><h1>Trace comparison</h1><p>Check two recordings of the same inputs against Replay’s display rule.</p></div>
    <div class="row wrap tr-actions">
      <button type="button" id="trace-review" hidden>Review supplied CSV</button>
      <button type="button" id="trace-demo">${icon('history', 16)}Load example</button>
      <button type="button" id="trace-control">Try control</button>
      <button type="button" id="trace-export">${icon('download', 16)}Export JSON</button>
      <button type="button" id="trace-import" class="blue">${icon('fileup', 16)}Import CSV</button>
    </div>
  </div>
  <section class="block tr-editor" id="trace-editor" aria-labelledby="trace-editor-title" hidden>
    <h2 id="trace-editor-title">Compare your recordings</h2>
    <p id="trace-format">Paste or choose two CSV files with the exact header <code>${TRACE_HEADER}</code>.
      Keep the same inputs in arrival order. Record the display after each event, including ignored updates.</p>
    <p>Use 1–64 events. Generation and sequence range from 1 to 999. Input and observed values range from 0 to 99. Use digits and commas only.</p>
    <div class="tr-fields">${sides.map(editor).join('')}</div>
    <div id="trace-error" class="alert" role="alert" hidden></div>
    <div class="row wrap">
      <button type="button" class="blue" id="trace-compare">Compare traces</button>
      <button type="button" id="trace-cancel">Cancel</button>
    </div>
  </section>
  <div id="trace-results"></div>
  <p class="tr-note">${icon('mutex', 15)}<span>The comparison runs locally. JSON exports include every input and observed value. A match checks the recorded numbers only. It cannot verify timing, the recording’s origin or a QNX run.</span></p>`;
  main.replaceChildren(root);

  let session = sessions.get(main);
  const revision = { before: 0, after: 0 };
  const busy = new Set();
  const field = side => $('#trace-' + side);
  const status = side => $('#trace-' + side + '-status');
  function error(message = '') {
    $('#trace-error').hidden = !message;
    $('#trace-error').textContent = message;
  }

  function select(n) {
    const report = session.report;
    const length = report.scenario.events.length;
    session.n = n;
    const active = $(`[data-trace-step="${n}"]`);
    const previous = $('#trace-steps [aria-pressed="true"]');
    if (previous) {
      previous.tabIndex = -1;
      previous.setAttribute('aria-pressed', 'false');
    }
    active.tabIndex = 0;
    active.setAttribute('aria-pressed', 'true');
    const track = $('#trace-steps');
    const left = active.offsetLeft - track.scrollLeft;
    if (left < 0 || left + active.offsetWidth > track.clientWidth)
      track.scrollLeft = active.offsetLeft + (active.offsetWidth - track.clientWidth) / 2;
    $('#trace-position').textContent = 'Event ' + n + ' of ' + length;
    $('#trace-prev').disabled = n === 1;
    $('#trace-next').disabled = n === length;
    $('#trace-event').innerHTML = detail(report, n);
  }

  function editing(on) {
    for (const side of sides) {
      revision[side]++;
      field(side).value = on ? session.csv?.[side] ?? '' : '';
      status(side).textContent = '';
    }
    busy.clear();
    error();
    $('#trace-compare').disabled = false;
    $('#trace-editor').hidden = !on;
    $('#trace-results').hidden = $('.tr-actions').hidden = on;
    if (on) field('before').focus();
  }

  function show(report, csv, embedded = false) {
    const n = report.after?.firstMismatch ?? report.before.firstMismatch ?? 1;
    session = { report, csv, n, embedded };
    sessions.set(main, session);
    render();
  }

  function render() {
    editing(false);
    const { report } = session;
    $('#trace-review').hidden = !pair || session.embedded;
    $('#trace-demo').hidden = report.source === 'host-example';
    $('#trace-control').hidden = report.source !== 'host-example';
    $('#trace-results').innerHTML = overview(report, session.embedded);
    select(session.n);
  }

  function demo(control) {
    const report = control ? inspectTrace(study.control) : compareTraces(study.legacy, study.fixed);
    show({ ...report, source: control ? 'host-control' : 'host-example' });
  }

  for (const side of sides) {
    const input = $('#trace-' + side + '-file');
    $(`[data-trace-file="${side}"]`).onclick = () => input.click();
    field(side).oninput = () => {
      revision[side]++;
      busy.delete(side);
      $('#trace-compare').disabled = !!busy.size;
      status(side).textContent = '';
      error();
    };
    input.onchange = async () => {
      const file = input.files[0];
      input.value = '';
      if (!file) return;
      const ticket = ++revision[side];
      field(side).value = '';
      busy.add(side);
      $('#trace-compare').disabled = true;
      status(side).textContent = 'Reading CSV…';
      error();
      try {
        if (file.size > TRACE_BYTES) throw Error('Select a CSV of 16 KiB or less.');
        const csv = await file.text();
        if (ticket !== revision[side]) return;
        field(side).value = csv;
        status(side).textContent = file.name;
      } catch (err) {
        if (ticket !== revision[side]) return;
        status(side).textContent = '';
        error(labels[side] + ' — ' + err.message);
      } finally {
        if (ticket === revision[side]) {
          busy.delete(side);
          $('#trace-compare').disabled = !!busy.size;
        }
      }
    };
  }
  $('#trace-import').onclick = () => editing(true);
  $('#trace-cancel').onclick = () => {
    editing(false);
    $('#trace-import').focus();
  };
  function loadPair({ before, after }, embedded = false) {
    try {
      show(compareTraces(before, after), { before, after }, embedded);
      if (!embedded) $('#trace-verdict').focus();
    } catch (err) {
      if (embedded) {
        if (!session) demo(false);
        editing(true);
        field('before').value = before ?? '';
        field('after').value = after ?? '';
      }
      error(err.message);
    }
  }
  $('#trace-compare').onclick = () => loadPair({ before: field('before').value, after: field('after').value });
  $('#trace-review').onclick = () => loadPair(pair, true);
  $('#trace-demo').onclick = () => demo(false);
  $('#trace-control').onclick = () => demo(true);
  $('#trace-export').onclick = () => download(session.report);
  $('#trace-results').onkeydown = e => {
    if (!e.target.closest('[data-trace-step]') || e.altKey || e.metaKey || e.ctrlKey) return;
    const last = session.report.scenario.events.length;
    const positions = { Home: 1, End: last, ArrowLeft: Math.max(1, session.n - 1), ArrowRight: Math.min(last, session.n + 1) };
    if (!Object.hasOwn(positions, e.key)) return;
    e.preventDefault();
    select(positions[e.key]);
    $('#trace-steps [aria-pressed="true"]').focus();
  };
  $('#trace-results').onclick = e => {
    const btn = e.target.closest('button');
    if (!btn || btn.disabled) return;
    if (btn.dataset.traceStep) select(Number(btn.dataset.traceStep));
    if (btn.dataset.traceJump) {
      select(Number(btn.dataset.traceJump));
      $('#trace-steps [aria-pressed="true"]').focus();
    }
    if (btn.id === 'trace-prev') select(session.n - 1);
    if (btn.id === 'trace-next') select(session.n + 1);
    if (btn.id === 'trace-replay') openReplay(structuredClone(session.report.scenario));
  };
  // A direct request from the review selects its attached evidence. Ordinary
  // navigation back to Traces preserves the last run and selected event.
  if (pair && (useProject || !session)) loadPair(pair, true);
  else if (session) render();
  else demo(false);
  return () => {
    for (const side of sides) revision[side]++;
  };
}

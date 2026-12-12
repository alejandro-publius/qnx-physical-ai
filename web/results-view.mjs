import { icon } from './icons.mjs';
import { STEPS } from './recipe.mjs';
import { compareResults, inspectResults, legacyControl, readResultFiles } from './results.mjs';

const labels = { pass: 'Pass', fail: 'Fail', incomplete: 'Incomplete', skipped: 'Skipped' };
const outcome = status => `<span class="res-${status} res-status">${labels[status]}</span>`;
function targetName({ target, preflight }) {
  const label = preflight.status === 'pass' ? 'Reported QNX' : 'Requested QNX';
  return target === 'host' ? 'Host C' : label + ' · ' + target;
}
const quantity = n => n.toLocaleString('en-US');
const title = (job, pins) => job.ref ? pins.recipes[job.ref].name :
  job.consumer === 'scoreboard' ? 'Scoreboard replay' : 'Platform replay';
const digest = (label, value) => `<div><dt>${label}</dt><dd><code>${value}</code></dd></div>`;

// The inspector renders only local labels and validated enums, numbers,
// identifiers, timestamps and hashes. File and parser errors use textContent.
function overview({ summary, reports, manifestSha256, pinned, name }) {
  const { target, checks, status, preflight } = summary;
  const completed = Object.keys(reports).length;
  const count = value => checks.filter(job => job.status === value).length;
  const host = target === 'host';
  const identity = preflight.status === 'pass' ?
    `${preflight.system} ${preflight.release} · ${preflight.processor}` : 'Preflight incomplete';
  const detail = preflight.status === 'pass' ? '' :
    `<p class="res-notice">${preflight.detail}</p>`;
  return `<section class="res-overview" aria-label="Campaign outcome">
    <div>
      <div class="res-origin">${icon('chip', 16)} ${name} · ${identity}</div>
      <h2>${targetName(summary)} ${outcome(status)}</h2>
      <p>${host ? 'Host check only. No QNX execution.' :
        'The target label comes from the runner. QNX execution is unconfirmed.'}</p>
    </div>
    <div class="res-counts">${[['Reports', completed + '/' + checks.length], ['Passed', count('pass')],
      ['Failed', count('fail')]].map(([label, value]) => `<div>${label}<strong>${value}</strong></div>`).join('')}</div>
    ${detail}
  </section>
  <details class="res-proof">
    <summary>Files and verdicts agree · ${pinned ? 'Manifest matches supplied SHA-256' : 'No independent SHA-256 supplied'}</summary>
    <dl>${digest('Manifest SHA-256', manifestSha256)}</dl>
    <p>Checks use this Hub build’s recipes, replay sources and expected values. A matching digest cannot authenticate the runner or its measurements.</p>
  </details>`;
}

function comparison(reference, active, pins) {
  const { shared, changes, unpaired } = compareResults(reference, active);
  const summary = shared.length === 0 ? 'No shared reports.' :
    `${shared.length} shared report${shared.length === 1 ? '' : 's'} · ${changes.length} difference${changes.length === 1 ? '' : 's'}`;
  const rows = changes.map(row => {
    const name = title(active.summary.checks.find(job => job.file === row.file), pins);
    return `<li>${name} · ${row.probe || row.mode + ' event ' + row.event} · ${row.before} → ${row.after}</li>`;
  }).join('');
  return `<div class="res-comparison">
    <strong>${summary}</strong>
    <p>${reference.name} → ${active.name}. Compare probe correctness and display values only. Timings and limits are excluded.</p>
    ${reference.manifestSha256 === active.manifestSha256 ? '<p>Both selections have the same manifest digest.</p>' : ''}
    ${reference.summary.status === 'incomplete' || active.summary.status === 'incomplete' ?
      '<p>At least one run is incomplete. Missing results remain unknown.</p>' : ''}
    ${rows ? `<ul>${rows}</ul>` : ''}
    ${unpaired.length ? `<details><summary>${unpaired.length} reports appear in only one run</summary>
      <ul>${unpaired.map(file => `<li>${file} · ${active.reports[file] ? active.name : reference.name}</li>`).join('')}</ul></details>` : ''}
  </div>`;
}

function probes(report) {
  return `<p>${quantity(report.samples)} samples per probe · ${report.createdAt}</p>
    <div tabindex="0" role="region" aria-label="Probe measurements" class="res-table">
      <table><caption>Timings in nanoseconds</caption>
        <thead><tr>${['Probe', 'Correctness', 'p50', 'p99', 'Max', 'p99 limit'].map(label =>
          `<th scope="col">${label}</th>`).join('')}</tr></thead>
        <tbody>${report.results.map(row =>
          `<tr><th scope="row">${STEPS[row.id].name}</th>
            <td>${outcome(row.status)}</td>
            <td>${quantity(row.p50_ns)}</td><td><strong>${quantity(row.p99_ns)}</strong></td>
            <td>${quantity(row.max_ns)}</td>
            <td>${row.budgetNs === null ? 'None' :
              quantity(row.budgetNs) + (row.withinBudget ? ' · met' : ' <strong class="bad">· exceeded</strong>')}</td>
          </tr>`).join('')}</tbody>
      </table>
    </div>
    <p>A probe must pass its correctness check and meet any example p99 limit. Use your project’s own limits for acceptance.</p>`;
}

function replay(report, job) {
  const { fixed, legacy } = report;
  const values = [
    ['Input', fixed.scenario.events.map(event => event.value)],
    ['Expected', fixed.expected],
    ['Legacy', legacy.actual],
    ['Fixed', fixed.actual],
  ];
  const mismatch = legacy.actual.findIndex((n, i) => n !== legacyControl[i]);
  const legacyNote = job.reproduced ? 'Legacy reproduced the expected failure at event 5.' :
    `Legacy departed from the control at event ${mismatch + 1}. It should show ${legacyControl[mismatch]}.`;
  const fixedNote = fixed.passed ? 'Fixed matched all eight expected values.' :
    `Fixed first disagreed at event ${fixed.firstMismatch}.`;
  return `<p>${legacyNote} ${fixedNote}</p>
    <div class="res-table" tabindex="0" role="region" aria-label="Replay observations">
      <table class="res-replay">
        <caption>Display after each update</caption>
        <thead><tr><th scope="col">Event</th>${fixed.actual.map((_, i) =>
          `<th scope="col">${i + 1}</th>`).join('')}</tr></thead>
        <tbody>${values.map(([label, row]) => `<tr><th scope="row">${label}</th>${row.map((n, i) => {
          const wrong = (label === 'Legacy' && n !== legacyControl[i]) || (label === 'Fixed' && n !== fixed.expected[i]);
          return `<td class="${wrong ? 'res-wrong' : ''}">${n}${wrong ? '!' : ''}</td>`;
        }).join('')}</tr>`).join('')}</tbody>
      </table>
    </div>
    <p>Event 5 carries a late 9 from the old session. The repaired display should hold 12 and advance to 13 at event 6. An exclamation mark flags a difference from the required behavior.</p>`;
}

function detail(job, report, pins) {
  const top = `<div class="row spread wrap"><h2 id="results-selected">${title(job, pins)}</h2>${outcome(job.status)}</div>
    <div class="res-filename"><code>${job.file}</code>${job.ref ? ' · v' + job.ref.split('@')[1] : ' · ' + pins.scenario.id}</div>`;
  if (!report) return top + `<p>${job.status === 'skipped' ?
    'The run stopped before reaching this check.' :
    'This check did not finish. Inspect the runner diagnostics and repeat the campaign in a new folder.'}</p>`;
  return top + (job.ref ? probes(report) : replay(report, job)) +
    `<details><summary>Report and source digests</summary><dl>
      ${digest('Report SHA-256', job.sha256)}
      ${job.ref ? digest('Bundle SHA-256', report.digest) :
        digest('Case SHA-256', report.fixed.caseSha256) +
        digest('Legacy runtime SHA-256', report.legacy.runtimeSha256) +
        digest('Fixed runtime SHA-256', report.fixed.runtimeSha256)}
    </dl></details>`;
}

export async function mountResults({ main, study, pins }) {
  const root = document.createElement('div');
  root.id = 'results-view';
  root.innerHTML = `<div class="page-title">
      <div><h1>Check a test run</h1>
        <p>Choose a target-check folder or select its manifest and reports together. Files stay in this tab.</p>
      </div>
      <div class="row wrap">
        <button type="button" id="results-open-files">${icon('fileup', 16)}Select files</button>
        <button type="button" id="results-open-folder" class="blue">${icon('folder', 17)}Open folder</button>
        <input type="file" hidden multiple accept=".json" id="results-files" aria-label="Campaign files">
        <input type="file" hidden multiple webkitdirectory id="results-folder" aria-label="Campaign folder">
      </div>
    </div>
    <details class="res-options"><summary>Require a target or digest for the next import</summary>
      <div>
        <label>Required target<select id="results-target"><option value="">Any supported target</option>
          <option value="host">Host C</option><option value="x86_64">QNX · x86_64</option>
          <option value="aarch64le">QNX · aarch64le</option></select></label>
        <label>Manifest SHA-256<input id="results-pin" placeholder="64 hexadecimal characters from a trusted source"
          autocomplete="off" spellcheck="false"></label>
      </div>
      <p>Use a digest received separately. These requirements clear after a successful import.</p>
    </details>
    <p role="status" id="results-message">Checking included run…</p>
    <div class="res-controls" hidden>
      <label>Inspect<select id="results-run"></select></label>
      <label>Compare with<select id="results-compare"></select></label>
      <button type="button" id="results-reset">Clear imports</button>
    </div>
    <div id="results-output"></div>`;
  main.replaceChildren(root);
  const $ = selector => root.querySelector(selector);
  const message = $('#results-message');
  const runs = [];
  let active, reference, selected, serial = 0;

  function showMessage(text, error = false) {
    message.textContent = text;
    message.classList.toggle('bad', error);
  }

  function select(file) {
    selected = file;
    const job = active.summary.checks.find(item => item.file === file);
    for (const button of root.querySelectorAll('[data-result-check]'))
      button.setAttribute('aria-pressed', String(button.dataset.resultCheck === file));
    $('#results-detail').innerHTML = detail(job, active.reports[file], pins);
  }

  function render() {
    $('.res-controls').hidden = !runs.some(run => run.id !== 0);
    const options = (items, current) => items.map(run =>
      `<option value="${run.id}" ${run === current ? 'selected' : ''}>${run.name} · ${targetName(run.summary)} · ${run.manifestSha256.slice(0, 8)}</option>`).join('');
    $('#results-run').innerHTML = options(runs, active);
    $('#results-compare').innerHTML = '<option value="">No comparison</option>' +
      options(runs.filter(run => run !== active), reference);
    const { checks } = active.summary;
    $('#results-output').innerHTML = overview(active) + (reference ? comparison(reference, active, pins) : '') +
      `<div class="res-body">
        <section class="res-list" aria-labelledby="results-checks">
          <h2 id="results-checks">Checks</h2>
          ${checks.map(job => `<button type="button" data-result-check="${job.file}" aria-controls="results-detail">
            <span>${title(job, pins)}</span> ${outcome(job.status)}</button>`).join('')}
        </section>
        <section id="results-detail" aria-live="polite" aria-labelledby="results-selected"></section>
      </div>`;
    const first = checks.find(job => job.status === 'fail' || job.status === 'incomplete') ||
      checks.find(job => job.consumer) || checks[0];
    select(selected || first.file);
  }

  function activate(run, other) {
    active = run;
    reference = other;
    selected = undefined;
    render();
  }

  function busy(value) {
    for (const element of root.querySelectorAll('button, input, select')) element.disabled = value;
  }

  async function load(input) {
    if (!input.files.length) return;
    const sha256 = $('#results-pin').value.trim() || undefined;
    const expect = $('#results-target').value || undefined;
    busy(true);
    showMessage('Checking files…');
    try {
      const files = await readResultFiles(input.files);
      const checked = await inspectResults(files, pins, { sha256, expect });
      const run = { ...checked, id: ++serial, name: 'Import ' + serial };
      runs.push(run);
      const evicted = runs.filter(item => item.id !== 0).length > 2;
      if (evicted) runs.splice(runs.findIndex(item => item.id !== 0), 1);
      $('#results-pin').value = '';
      $('#results-target').value = '';
      $('.res-options').open = false;
      activate(run, runs.includes(active) ? active : runs.find(item => item !== run));
      showMessage(run.name + ' loaded.' + (evicted ? ' The oldest import was cleared.' : ''));
    } catch (error) {
      showMessage('Import rejected. ' + error.message + (active ? ' Still showing ' + active.name + '.' : ''), true);
    } finally {
      input.value = '';
      busy(false);
    }
  }

  for (const type of ['files', 'folder']) {
    const input = $('#results-' + type);
    $('#results-open-' + type).onclick = () => input.click();
    input.onchange = () => load(input);
  }
  $('#results-open-folder').hidden = !('webkitdirectory' in $('#results-folder'));
  $('#results-output').onclick = event => {
    const button = event.target.closest('[data-result-check]');
    if (button) {
      select(button.dataset.resultCheck);
      const panel = $('#results-detail');
      if (panel.getBoundingClientRect().top > globalThis.innerHeight - 120)
        panel.scrollIntoView({ block: 'start' });
    }
  };
  $('#results-run').onchange = event => {
    const next = runs.find(run => run.id === Number(event.target.value));
    activate(next, next === reference ? active : reference);
    showMessage('');
  };
  $('#results-compare').onchange = event => {
    reference = runs.find(run => String(run.id) === event.target.value);
    render();
  };
  $('#results-reset').onclick = () => {
    const included = runs.find(run => run.id === 0);
    runs.length = 0;
    if (included) {
      runs.push(included);
      activate(included);
    } else {
      active = reference = undefined;
      $('.res-controls').hidden = true;
      $('#results-output').replaceChildren();
    }
    showMessage('Imports cleared.');
  };

  busy(true);
  try {
    const included = { ...await inspectResults(study, pins), name: 'Included run', id: 0 };
    runs.push(included);
    activate(included);
    showMessage('');
  } catch (error) {
    showMessage('Cannot open the included run. ' + error.message, true);
  } finally {
    busy(false);
  }
}

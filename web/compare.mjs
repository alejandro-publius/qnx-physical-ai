import { analyzeStudy } from '../replay/study.mjs';
import { icon } from './icons.mjs';

// Keep a study available when returning from Replay, without storing local files on disk.
const compareSessions = new WeakMap();
const compareEscape = (value) =>
  String(value).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const compareStatus = { pass: 'Pass', fail: 'Fail', unknown: 'Unknown' };

function compareConclusion({ commits, firstFailure, lastPassBeforeFailure, counts, exact }) {
  if (firstFailure === null) {
    return counts.unknown
      ? ['No observed failure', 'Missing observations leave part of this history unchecked.']
      : ['All revisions match', 'Every recorded value matches the expected display.'];
  }
  const failed = commits[firstFailure];
  const at = failed.id.slice(0, 8);
  const before = commits[lastPassBeforeFailure].id.slice(0, 8);
  if (exact) return [`First regression at ${at}`, `The preceding revision ${before} passed. ${failed.subject}`];
  return [`First observed failure at ${at}`, lastPassBeforeFailure + 1 === firstFailure
    ? `The preceding revision ${before} passed. A gap earlier in the history could hide another failure.`
    : `The last known pass was ${before}. Missing observations prevent identifying the first failing revision.`];
}

function compareSummary(study) {
  const { scenario, path, commits, firstFailure, lastPassBeforeFailure, exact, counts, transitions } = study;
  const id = (i) => i === null ? null : commits[i].id;
  return {
    caseId: scenario.id, path, counts, exact,
    firstFailure: id(firstFailure),
    lastPassBeforeFailure: id(lastPassBeforeFailure),
    transitions: transitions.map(({ from, to, type, exact }) => ({
      from: id(from), to: id(to), type, exact,
    })),
    commits: commits.map(({ id, subject, status, reason, actual, firstMismatch }) => ({
      id, subject, status, reason, firstMismatch,
      ...(firstMismatch === null ? {} : {
        expected: study.expected[firstMismatch - 1],
        observed: actual[firstMismatch - 1],
      }),
    })),
  };
}

function compareDownload(name, value) {
  const data = new Blob([JSON.stringify(value, null, 2) + '\n'], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(data);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

function compareOverview({ study, file }) {
  const h = compareEscape;
  const { commits, firstFailure, counts, transitions, expected, scenario, path } = study;
  const [headline, explanation] = compareConclusion(study);
  const failure = firstFailure === null ? null : commits[firstFailure];
  const latest = commits.at(-1);
  const changes = transitions.map(({ from, to, type, exact }) => {
    const label = type === 'recovery' ? 'Recovery' : to === firstFailure ? 'Regression' : 'Recurrence';
    const span = exact ? '' : h(commits[from].id.slice(0, 8)) + ' … ';
    return `<button type="button" class="cmp-change ${type === 'recovery' ? 'cmp-pass' : 'cmp-fail'}" data-jump="${to}">
      ${label}${exact ? '' : ' interval'} <code>${span}${h(commits[to].id.slice(0, 8))}</code></button>`;
  }).join('');
  return `<section class="cmp-banner" aria-labelledby="cmp-verdict">
    <div class="cmp-result">
      <div class="cmp-source">${icon('branch', 16)}
        ${file === null ? 'Demo history · Synthetic Git commits · Host C recordings' : 'Local study · ' + h(file)}
      </div>
      <h2 id="cmp-verdict">${h(headline)}</h2>
      <p>${h(explanation)}</p>
    </div>
    ${failure ? `<div class="cmp-signal">
      <span>Event ${failure.firstMismatch}</span>
      <div><small>Expected</small><strong>${h(expected[failure.firstMismatch - 1])}</strong></div>
      <div><small>Observed</small><strong>${h(failure.actual[failure.firstMismatch - 1])}</strong></div>
    </div>` : ''}
    ${changes ? `<div class="cmp-changes" role="group" aria-label="Jump to a change">${changes}</div>` : ''}
  </section>
  <div class="cmp-context"><strong>${h(scenario.id)}</strong><code>${h(path)}</code>
    <span class="cmp-label cmp-${latest.status}">Latest · ${h(latest.id.slice(0, 8))} · ${compareStatus[latest.status]}</span>
  </div>
  <div class="cmp-grid">
    <section class="block cmp-revisions" aria-labelledby="cmp-revs">
      <h2 id="cmp-revs">Revision history</h2>
      <p>${counts.pass} passed · ${counts.fail} failed · ${counts.unknown} unknown</p>
      <ol id="cmp-history" aria-label="Revisions, oldest first">
        ${commits.map(({ id, status, subject }, n) => `
          <li><button type="button" class="cmp-commit cmp-${status}" data-commit="${n}"
            aria-controls="cmp-detail" aria-pressed="false">
            <span class="cmp-node" aria-hidden="true">${status === 'pass' ? icon('check', 13) : status === 'fail' ? icon('x', 13) : '?'}</span>
            <span class="cmp-sha">${h(id.slice(0, 8))}</span>
            <span class="cmp-label">${compareStatus[status]}</span>
            <span class="cmp-subject">${h(subject)}</span>
          </button></li>`).join('')}
      </ol>
    </section>
    <section class="block cmp-details" aria-labelledby="cmp-selected">
      <div id="cmp-detail"></div>
      <div class="cmp-open">
        <p id="cmp-model">Replay runs these inputs through its own display model. The recorded Git results stay here.</p>
        <button type="button" id="cmp-replay" aria-describedby="cmp-model">${icon('play', 15)}Open in Replay</button>
      </div>
    </section>
  </div>`;
}

function compareDetail({ study, selected }) {
  const h = compareEscape;
  const { commits, scenario, expected } = study;
  const { id, status, subject, firstMismatch, actual, reason } = commits[selected];
  const message = status === 'unknown'
    ? 'No observation. ' + (reason || 'This revision has no recorded output.')
    : status === 'pass'
      ? 'All recorded events match the expected display.'
      : `First mismatch at event ${firstMismatch}. Expected ${expected[firstMismatch - 1]}, observed ${actual[firstMismatch - 1]}.`;
  return `<div class="cmp-selection"><h2 id="cmp-selected" tabindex="-1">${h(subject)}</h2>
    <span class="cmp-label cmp-${status}">${compareStatus[status]}</span></div>
    <code class="cmp-full-id">${h(id)}</code>
    <p class="cmp-note cmp-${status}" id="cmp-mismatch">${h(message)}</p>
    <div class="cmp-table" role="region" tabindex="0" aria-label="Event observations">
      <table id="cmp-events">
        <caption>Display after each event</caption>
        <thead><tr><th scope="col">Event</th><th scope="col">Session</th><th scope="col">Message</th>
          <th scope="col">Input</th><th scope="col">Expected</th><th scope="col">Observed</th><th scope="col">Result</th></tr></thead>
        <tbody>${scenario.events.map(({ generation, sequence, value }, index) => {
          const match = actual === null ? 'unknown' : actual[index] === expected[index] ? 'yes' : 'no';
          return `<tr data-event="${index + 1}" data-match="${match}">
            <th scope="row">${index + 1}</th><td>${h(generation)}</td><td>${h(sequence)}</td><td>${h(value)}</td>
            <td>${h(expected[index])}</td><td>${actual === null ? '—' : h(actual[index])}</td>
            <td>${match === 'yes' ? 'Match' : match === 'no' ? 'Mismatch' : 'Unknown'}</td></tr>`;
        }).join('')}</tbody>
      </table>
    </div>`;
}

export async function mountCompare({ main, openReplay, demo }) {
  const root = document.createElement('div');
  root.id = 'compare-view';
  const $ = (selector) => root.querySelector(selector);
  const button = (id, title, glyph, attr = '') =>
    `<button type="button" id="cmp-${id}" ${attr}>${icon(glyph, 16)}${title}</button>`;
  root.innerHTML = `<div class="page-title">
    <div><h1>Compare revisions</h1><p>Find when a display changed and whether the fix held.</p></div>
    <div class="row wrap cmp-actions">
      ${button('reset', 'Load demo', 'history')}
      ${button('export', 'Export study', 'download', 'disabled')}
      ${button('summary', 'Export verdict', 'file', 'disabled')}
      ${button('import', 'Import study', 'fileup', 'class="blue"')}
      <input type="file" accept=".json,application/json" id="cmp-file" aria-label="Study JSON" hidden>
    </div>
  </div>
  <div id="cmp-error" class="alert" role="alert" hidden></div>
  <div id="cmp-live" role="status" class="cmp-sr"></div>
  <div id="cmp-results"><p>Loading the example history…</p></div>
  <section class="block cmp-guide" aria-labelledby="cmp-how">
    <h2 id="cmp-how">${icon('terminal', 18)} Compare your own repository</h2>
    <p>Commit <code>observations.json</code> in the repository under test. Include the same <code>scenario</code>
      and an <code>actual</code> array with one displayed value per event. Start with a passing revision.</p>
    <p>From the QNX Hub directory, replace the example path and both placeholders with full commit IDs.</p>
    <pre><code>node hub.mjs study /path/to/repo &lt;good-sha&gt; &lt;bad-sha&gt; observations.json &gt; study.json</code></pre>
    <p>Hub reads up to 64 first-parent revisions without running repository code. Import <code>study.json</code>
      to inspect the results locally. Export the study to reopen it later, or the verdict for a compact review.</p>
  </section>`;
  main.replaceChildren(root);
  let session = compareSessions.get(main);
  let request = 0;
  function errorMessage(message) {
    $('#cmp-error').hidden = !message;
    $('#cmp-error').textContent = message;
  }
  function select(index, focus = false) {
    session.selected = index;
    const previous = $('#cmp-history [aria-pressed="true"]');
    previous?.setAttribute('aria-pressed', 'false');
    const active = $(`#cmp-history [data-commit="${index}"]`);
    active.setAttribute('aria-pressed', 'true');
    $('#cmp-detail').innerHTML = compareDetail(session);
    const selected = session.study.commits[index];
    $('#cmp-live').textContent = `${selected.id.slice(0, 8)}. ${$('#cmp-mismatch').textContent}`;
    const list = $('#cmp-history');
    if (active.offsetTop < list.scrollTop || active.offsetTop + active.offsetHeight > list.scrollTop + list.clientHeight)
      list.scrollTop = active.offsetTop - (list.clientHeight - active.offsetHeight) / 2;
    const table = $('.cmp-table');
    const bad = table.querySelector('[data-match="no"]');
    if (bad) table.scrollTop = Math.max(0, bad.offsetTop - table.clientHeight / 2);
    if (focus) $('#cmp-selected').focus();
  }
  function render() {
    $('#cmp-results').innerHTML = compareOverview(session);
    $('#cmp-export').disabled = $('#cmp-summary').disabled = false;
    $('#cmp-reset').hidden = session.file === null;
    select(session.selected);
  }
  async function load(file = null) {
    const ticket = ++request;
    errorMessage('');
    const results = $('#cmp-results');
    results.setAttribute('aria-busy', 'true');
    try {
      let raw;
      if (file) {
        if (file.size > 256 * 1024) throw Error('Choose a study of 256 KiB or less.');
        raw = JSON.parse(await file.text());
      } else if (demo !== undefined) raw = demo;
      else {
        const response = await fetch('/demo-study.json');
        if (!response.ok) throw Error('Demo unavailable. Retry or import a local study.');
        raw = await response.json();
      }
      if (ticket !== request || root.parentNode !== main) return;
      const study = analyzeStudy(raw);
      session = { raw, file: file?.name ?? null, study, selected: study.firstFailure ?? study.commits.length - 1 };
      compareSessions.set(main, session);
      render();
    } catch (error) {
      if (ticket !== request || root.parentNode !== main) return;
      errorMessage(error instanceof SyntaxError ? 'Invalid JSON. Select a study exported by QNX Hub.' : error.message);
      if (!session) results.replaceChildren();
    } finally {
      if (ticket === request) results.removeAttribute('aria-busy');
    }
  }
  $('#cmp-file').onchange = (event) => {
    const file = event.target.files[0];
    event.target.value = '';
    if (file) load(file);
  };
  root.addEventListener('click', async (event) => {
    const el = event.target.closest('button');
    if (!el || el.disabled) return;
    try {
      if (el.hasAttribute('data-commit')) select(Number(el.dataset.commit));
      if (el.hasAttribute('data-jump')) select(Number(el.dataset.jump), true);
      switch (el.id) {
        case 'cmp-import': $('#cmp-file').click(); break;
        case 'cmp-reset': await load(); break;
        case 'cmp-export': compareDownload('study.json', session.raw); break;
        case 'cmp-summary': compareDownload('verdict.json', compareSummary(session.study)); break;
        case 'cmp-replay': await openReplay(structuredClone(session.study.scenario)); break;
      }
    } catch (error) {
      errorMessage(error.message);
    }
  });
  if (session) render();
  else await load();
}

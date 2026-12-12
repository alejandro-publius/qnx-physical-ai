import { icon } from './icons.mjs';
import {
  analyzeBuildLogs, buildGuide, redactedBuildReport, BUILD_EXAMPLE, BUILD_LOG_BYTES,
} from './build-log.mjs';

const sides = ['after', 'before'];
const labels = { before: 'Before', after: 'After', new: 'New', repeated: 'Repeated', missing: 'No longer seen' };
const count = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');

function editor(side) {
  return `<div class="bl-editor" id="build-drop-${side}">
    <div class="row spread wrap">
      <label for="build-${side}">${labels[side]} <span>${side === 'before' ? 'Optional baseline' : 'Current build'}</span></label>
      <button id="build-open-${side}" aria-label="Choose ${side} log">${icon('fileup', 15)} Choose file</button>
      <input type="file" hidden id="build-file-${side}" accept=".txt,.log,.out,.err,text/plain">
    </div>
    <textarea id="build-${side}" rows="${side === 'before' ? 4 : 7}" autocomplete="off" autocapitalize="off" spellcheck="false" wrap="off"
      placeholder="Paste output or drop a log here" aria-describedby="build-help"></textarea>
  </div>`;
}

function findingRow(item) {
  const { title, check, url } = buildGuide(item.code);
  const side = item.status === 'missing' ? 'before' : 'after';
  const jump = (name, n) => `<button class="plain" data-side="${name}" data-line="${n}">${labels[name]} line ${n} ${icon('up', 13)}</button>`;
  const row = document.createElement('article');
  row.className = 'bl-finding';
  row.dataset.status = item.status;
  // Only known classifications, trusted guidance and numeric fields in markup.
  row.innerHTML = `<div class="bl-meta row wrap">
    <strong class="bl-${item.severity}">${item.severity}</strong>
    <span>${item.stage}${item.occurrences > 1 ? ' · ×' + item.occurrences : ''}</span>
    <span>${labels[item.status] || ''}</span>
  </div>
  <h3>${title}</h3><code class="bl-message"></code>
  <div class="bl-location row wrap"><code></code>${jump(side, item.logLine)}${item.previous ? jump('before', item.previous.logLine) : ''}</div>
  <p>${check}</p>
  <a target="_blank" rel="noopener noreferrer" href="${url}">${item.code === 'configure' ? 'CMake toolchains' : 'QNX 8.0 reference'} ${icon('external', 14)}</a>`;
  row.querySelector('.bl-message').textContent = item.message;
  const place = row.querySelector('.bl-location code');
  place.textContent = [item.file, item.line, item.column].filter(v => v != null).join(':');
  place.hidden = !item.file;
  return row;
}

function save(report, example) {
  const link = document.createElement('a');
  const json = JSON.stringify(redactedBuildReport(report, example), null, 2) + '\n';
  link.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  link.download = 'qnx-build-log.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

export function mountBuild({ main, openAudit, comparison }) {
  const root = document.createElement('div');
  root.id = 'build-view';
  root.innerHTML = `<div class="page-title">
    <div><h1>Build logs</h1><p>Find the first error, check a QNX 8.0 fix and compare the next build.</p></div>
    <button id="build-example">${icon('play', 15)} Load example</button>
  </div>
  <div class="bl-grid">
    <div>
      <section class="bl-inputs" aria-label="Build output">
        ${sides.map(editor).join('')}
        <p id="build-help">Plain UTF-8 text · 4 MiB per log · Stays in this tab</p>
        <div class="row wrap">
          <button id="build-analyze" class="blue">${icon('search', 16)} Analyze logs</button>
          <button id="build-clear">Clear both</button>
        </div>
      </section>
      <p id="build-error" role="alert"></p>
      <div class="bl-aside">
        <h2>Check the source</h2>
        <p>Review project files for platform-specific APIs, build flags and dependencies. Leaving this view clears the logs.</p>
        <button id="build-audit" class="plain">Open compatibility review ${icon('arrow', 15)}</button>
      </div>
    </div>
    <section class="block bl-output" aria-labelledby="build-heading">
      <div class="row spread wrap"><h2 id="build-heading">Diagnostics</h2>
        <button id="build-export" disabled>${icon('download', 16)} Redacted JSON</button>
      </div>
      <p id="build-status" role="status" aria-atomic="true"></p>
      <div id="build-intro">
        <h3>Start with the current build</h3>
        <p>Paste qcc, GCC, Clang, linker or CMake output in After. Include the lines above the final exit status.</p>
        <h3>Compare an earlier attempt</h3>
        <p>Add a Before log from the same target. Matching diagnostics are grouped by message and location, even when a line moves.</p>
        <h3>Try the socket example</h3>
        <p>Load an authored pair of logs to see how a missing header can hide a later link failure. The example uses no recorded QNX results.</p>
      </div>
      <div id="build-analysis" hidden>
        <div id="build-metrics"></div>
        <p id="build-caution"></p>
        <div class="bl-tools row wrap">
          <input type="search" id="build-search" aria-label="Search diagnostics" placeholder="Search files or messages" autocomplete="off">
          <select id="build-filter" aria-label="Filter diagnostics">
            <option value="all">All diagnostics</option><option value="error">Errors</option><option value="warning">Warnings</option>
            <option value="new">New</option><option value="repeated">Repeated</option><option value="missing">No longer seen</option>
          </select>
        </div>
        <div id="build-results"></div>
        <button id="build-more" hidden>Show more</button>
      </div>
      <p class="bl-privacy">${icon('info', 16)} JSON includes counts, file aliases, line numbers and checks. It omits log text, paths and diagnostic messages.</p>
    </section>
  </div>`;
  main.replaceChildren(root);
  const el = selector => root.querySelector(selector);
  const field = side => el('#build-' + side);
  const status = el('#build-status'), error = el('#build-error'), results = el('#build-results');
  const filter = el('#build-filter'), search = el('#build-search'), more = el('#build-more');
  const pending = new Map();
  let report, example = false, limit;

  function invalidate(message = '') {
    report = null;
    error.textContent = '';
    status.textContent = message;
    results.replaceChildren();
    el('#build-export').disabled = true;
    el('#build-analysis').hidden = true;
    el('#build-intro').hidden = false;
    el('#build-analyze').disabled = pending.size > 0;
  }

  function showRows(reset = true) {
    if (!report) return;
    if (reset) limit = 20;
    const query = search.value.toLowerCase().trim();
    const rows = report.findings.filter(item =>
      ['all', item.severity, item.status].includes(filter.value) &&
      [item.file, item.message, item.stage, buildGuide(item.code).title].join(' ').toLowerCase().includes(query));
    // Keep error priority local to the view. Export in the same order as the CLI.
    const rank = f => f.status === 'missing' ? 2 : f.severity === 'error' ? 0 : 1;
    rows.sort((a, b) => rank(a) - rank(b));
    results.replaceChildren(...rows.slice(0, limit).map(findingRow));
    if (!rows.length) results.textContent = report.findings.length
      ? 'No matches. Adjust the search or filter.'
      : 'No recognized diagnostics. Include the full compiler or linker output.';
    more.hidden = rows.length <= limit;
    more.textContent = 'Show more · ' + Math.max(0, rows.length - limit) + ' left';
  }

  function analyze() {
    if (pending.size) return;
    invalidate();
    try {
      const after = field('after').value, before = field('before').value;
      report = analyzeBuildLogs({ after, before: before.trim() ? before : undefined });
    } catch (e) {
      error.textContent = e.message;
      return;
    }
    const { after, before, delta, findings } = report;
    const skipped = after.skipped + (before?.skipped || 0);
    const summary = delta
      ? `${delta.new} new · ${delta.repeated} repeated · ${delta.missing} no longer seen`
      : count(findings.length, 'distinct diagnostic');
    status.textContent = (example ? 'Authored example · ' : '') + summary;
    el('#build-metrics').innerHTML = [before, after].map((log, i) => log
      ? `<div><strong>${i ? 'After' : 'Before'}</strong><span>${count(log.errors, 'error')}</span><span>${count(log.warnings, 'warning')}</span><span>${count(log.duplicates, 'duplicate')}</span></div>`
      : '').join('');
    el('#build-caution').textContent = (skipped ? 'Partial analysis. Skipped ' + count(skipped, 'long line') + '. ' : '') +
      (delta ? 'An earlier failure can hide a later one. ' : '') + 'Verify the full output and build exit status before concluding it passed.';
    search.value = '';
    filter.value = 'all';
    for (const option of filter.options) option.hidden = !delta && Object.hasOwn(labels, option.value);
    el('#build-analysis').hidden = false;
    el('#build-intro').hidden = true;
    el('#build-export').disabled = false;
    showRows();
  }

  function replace(logs, demo = false) {
    pending.clear();
    example = demo;
    for (const side of sides) field(side).value = logs?.[side] || '';
    if (logs) analyze();
    else invalidate();
  }

  async function load(side, files) {
    const token = {};
    pending.set(side, token);
    invalidate('Reading log…');
    try {
      if (files.length !== 1) throw Error('Choose one file per build.');
      if (files[0].size > BUILD_LOG_BYTES) throw Error('Choose a smaller log, up to 4 MiB per build.');
      const bytes = await files[0].arrayBuffer();
      if (pending.get(side) !== token) return;
      const value = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      if (!value.trim() || value.includes('\0')) throw Error('Choose a nonempty plain text log.');
      // A real import starts a separate comparison from the authored pair.
      if (example) {
        for (const key of sides) field(key).value = '';
        example = false;
      }
      field(side).value = value;
      pending.delete(side);
      if (!pending.size && field('after').value.trim()) analyze();
      else invalidate(pending.size ? 'Reading log…' : 'Add the current build in After.');
    } catch (e) {
      if (pending.get(side) !== token) return;
      pending.delete(side);
      invalidate();
      error.textContent = e.name === 'Error' ? e.message : 'Could not read the file. Choose plain UTF-8 text.';
    }
  }

  for (const side of sides) {
    const drop = el('#build-drop-' + side), file = el('#build-file-' + side);
    el('#build-open-' + side).onclick = () => file.click();
    file.onchange = () => {
      if (file.files.length) load(side, [...file.files]);
      file.value = '';
    };
    field(side).oninput = event => {
      pending.delete(side);
      if (example && ['insertFromPaste', 'insertFromDrop'].includes(event.inputType))
        field(side === 'before' ? 'after' : 'before').value = '';
      example = false;
      invalidate('Select Analyze logs to review your changes.');
    };
    drop.ondragover = event => {
      if (!event.dataTransfer.types.includes('Files')) return;
      event.preventDefault();
      drop.classList.add('bl-over');
    };
    drop.ondragleave = () => drop.classList.remove('bl-over');
    drop.ondrop = event => {
      drop.classList.remove('bl-over');
      if (!event.dataTransfer.files.length) return;
      event.preventDefault();
      load(side, [...event.dataTransfer.files]);
    };
  }
  results.onclick = event => {
    const jump = event.target.closest('button[data-side]');
    if (!jump) return;
    const input = field(jump.dataset.side);
    const index = Number(jump.dataset.line) - 1;
    const value = input.value;
    let start = 0;
    for (let i = 0; i < index; i++) start = value.indexOf('\n', start) + 1;
    const end = value.indexOf('\n', start);
    input.focus();
    input.setSelectionRange(start, end < 0 ? value.length : end);
    input.scrollTop = (index - 1) * parseFloat(getComputedStyle(input).lineHeight);
    input.scrollLeft = 0;
  };
  search.oninput = filter.onchange = () => showRows();
  more.onclick = () => { limit += 20; showRows(false); };
  el('#build-clear').onclick = () => { replace(); field('after').focus(); };
  el('#build-example').onclick = () => replace(BUILD_EXAMPLE, true);
  el('#build-analyze').onclick = analyze;
  el('#build-export').onclick = () => { if (report) save(report, example); };
  el('#build-audit').onclick = () => openAudit();
  replace(comparison);
  return () => replace();
}

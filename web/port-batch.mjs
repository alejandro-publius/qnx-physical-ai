import { checkReport, reportLimit } from './port-report.mjs';

const libraries = ['sqlite', 'zlib', 'curl', 'libpng'];
const targets = { 'qnx-x86_64': 'QNX 8.0 · x86_64', 'qnx-aarch64': 'QNX 8.0 · AArch64', host: 'Host only' };
const maxFiles = 10;
const guestPlatform = 'QNX 8.0.0 · x86_64';
const guestLabel = 'Recorded ' + guestPlatform + ' · QEMU';
const provenance = 'Build ≠ run. Results are self-reported. A match cannot authenticate a machine.';
const guestScope = 'These cases cover one QEMU boot. They cannot establish compatibility with a physical board.';

// A header or library name can route a file to a row, never establish a match.
// Verify both sides against the same source and exact, ordered case definitions.
export function compareBatch(baselines, texts, target) {
  if (!Object.hasOwn(targets, target)) throw Error('Select one target.');
  if (texts.length > maxFiles) throw Error('Choose up to 10 files at once.');
  const ids = [...libraries, 'control'];
  const refs = new Map(baselines.map(ref => [ref.id, ref]));
  if (baselines.length !== ids.length || ids.some(id => !refs.has(id)))
    throw Error('Missing or duplicate host reference.');
  const groups = new Map(ids.map(id => [id, []]));
  let unidentified = 0;
  for (const text of texts) {
    if (typeof text !== 'string' || text.length > reportLimit) { unidentified++; continue; }
    const [header, detail] = text.split(/\r?\n/, 2);
    const declared = /^library=([a-z]+)\b/.exec(detail)?.[1];
    const digest = /^hub_port=1 source=([a-f0-9]{64}) /.exec(header)?.[1];
    const id = groups.has(declared) ? declared : baselines.find(ref => ref.digest === digest)?.id;
    if (id) groups.get(id).push(text);
    else unidentified++;
  }
  const rows = ids.map(id => {
    const { name, digest, host } = refs.get(id);
    const reference = checkReport(id, digest, host, 'host');
    const row = { id, name, digest, reference: reference.version, cases: reference.rows.map(r => r.case) };
    const files = groups.get(id);
    if (!files.length) return { ...row, state: 'missing' };
    if (files.length > 1) return { ...row, state: 'duplicate', reason: 'Duplicate. Choose one result for this test.' };
    try {
      const { version, system, release, arch } = checkReport(id, digest, files[0], target);
      // Only QNX release strings are restricted to numeric components.
      const platform = (system === 'QNX' ? 'QNX ' + release : system) + ' · ' + arch;
      return { ...row, state: 'matched', version, platform };
    } catch (error) {
      return { ...row, state: 'rejected', reason: error.message.split(' Expected case=')[0] };
    }
  });
  const outstanding = rows.filter(r => r.id !== 'control' && r.state !== 'matched').map(r => r.name);
  const matched = libraries.length - outstanding.length;
  const platforms = new Set(rows.filter(r => r.state === 'matched').map(r => r.platform));
  const warning = platforms.size < 2 ? '' : target === 'host' ?
    'These files span different host systems or architectures. Compare one platform at a time.' :
    'These files span different QNX releases. Compare one release at a time.';
  const issues = unidentified + rows.filter(r => r.reason).length + Number(Boolean(warning));
  const complete = !outstanding.length && !issues;
  const caseCount = rows.reduce((n, row) =>
    n + (row.id !== 'control' && row.state === 'matched' ? row.cases.length : 0), 0);
  // Equal outcomes alone cannot give a local report the provenance of the bundled recording.
  const recordedQnx = complete && rows.every(row =>
    row.platform === guestPlatform && groups.get(row.id)[0] === refs.get(row.id).qnx);
  return { target, rows, matched, caseCount, outstanding, unidentified, issues, warning, complete, recordedQnx };
}

function summary(batch) {
  const count = batch.matched + ' of 4 libraries matched · ' + batch.caseCount + ' cases matched';
  return count + (batch.issues ? ' · ' + batch.issues + (batch.issues === 1 ? ' issue' : ' issues') : '');
}

// Whitelist the fields in the review. Neither raw headers nor file metadata belong here.
export function batchReview(batch, example = false) {
  const matched = batch.rows.filter(row => row.state === 'matched');
  if (!matched.length) throw Error('Choose a matching result before downloading a review.');
  if (example === 'qnx' && !batch.recordedQnx) throw Error('Expected the complete recorded QNX run.');
  if (example === true && batch.target !== 'host') throw Error('Expected Mac results.');
  const origin = example === 'qnx' ? guestLabel + '. ' + guestScope :
    example === true ? 'Bundled Mac results (example).' : 'Results from locally selected files.';
  const lines = ['# QNX Hub library checks', '', 'Target — ' + targets[batch.target],
    '', origin,
    '', '**' + summary(batch) + '**', '', 'Outstanding libraries — ' + (batch.outstanding.join(', ') || 'none'),
    '', 'Runner control (optional) — ' + batch.rows.find(row => row.id === 'control').state,
    '', provenance, ''];
  if (batch.warning) lines.push(batch.warning, '');
  if (batch.unidentified) lines.push('Unrecognized or unreadable files — ' + batch.unidentified, '');
  for (const row of batch.rows) {
    if (row.reason) lines.push('- ' + row.name + ' — ' + row.state);
  }
  for (const row of matched) {
    lines.push('', '## ' + row.name, '',
      (example === 'qnx' ? '- QNX guest version ' : '- Returned version ') + row.version + ' · ' + row.platform,
      '- Recorded Mac version ' + row.reference,
      '- ' + row.cases.length + (row.cases.length === 1 ? ' row' : ' rows') + ' matched — ' + row.cases.join(', '),
      '- Test source SHA-256 `' + row.digest + '`');
  }
  return lines.join('\n') + '\n';
}

async function readResult(file) {
  if (!/\.txt$/i.test(file.name) || file.size > reportLimit) return null;
  try {
    // Preserve a BOM so it cannot silently bypass the plain ASCII check.
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer());
  } catch {
    return null;
  }
}

export async function openBatch({ dlg, modal, h, chooseFile, request, download, fail }) {
  modal('Check results', `<section id="port-batch">
    <p>Compare the test source and each outcome with the Mac recording. To check your own run, choose one .txt file per test, up to 4 KiB each. Files stay on your device.</p>
    <div class="port-actions">
      <label for="batch-target">Target</label>
      <select id="batch-target">${Object.entries(targets).map(([key,label]) =>
        `<option value="${key}">${label}</option>`).join('')}</select>
      <button id="batch-choose" class="blue" type="button" disabled>Choose files</button>
      <button id="batch-qnx" class="plain" type="button" hidden>View QNX run</button>
      <button id="batch-example" class="plain" type="button" disabled>Try Mac results</button>
    </div>
    <p id="batch-status" role="status">Checking host references…</p>
    <div class="port-table"><table aria-label="Library comparison">
      <thead><tr><th scope="col">Test</th><th scope="col">Mac</th>
        <th scope="col" id="batch-source">QNX guest</th><th scope="col">Cases</th></tr></thead>
      <tbody id="batch-rows"></tbody></table></div>
    <p id="batch-issues" role="alert"></p>
    <div class="batch-end"><p id="batch-scope"></p>
      <button type="button" id="batch-download" disabled>Download review</button></div>
  </section>`, true);
  const root = dlg.querySelector('#port-batch');
  const get = id => root.querySelector('#batch-' + id);
  const target = get('target');
  let refs, texts = [], example = false, batch, job = 0;
  const active = () => dlg.open && root.isConnected;
  function refresh() {
    batch = compareBatch(refs, texts, target.value);
    const guest = example === 'qnx';
    get('qnx').hidden = guest && target.value === 'qnx-x86_64';
    get('example').hidden = example === true && target.value === 'host';
    get('download').disabled = !batch.rows.some(r => r.state === 'matched');
    get('source').textContent = guest ? 'QNX guest' : example ? 'Mac example' : 'Your run';
    get('scope').textContent = guest ? 'Build ≠ run. ' + guestScope + ' A match cannot authenticate a machine.' : provenance;
    get('status').textContent = guest ? guestLabel + ' · ' + summary(batch)
      : example ? 'Bundled Mac results · ' + summary(batch)
      : texts.length ? summary(batch) + ' · Local files' : 'The runner control is optional.';
    const unreadable = batch.unidentified ? batch.unidentified +
      (batch.unidentified === 1 ? ' file was' : ' files were') +
      ' unreadable or unrecognized. Choose complete .txt results up to 4 KiB each.' : '';
    get('issues').textContent = [batch.warning, unreadable].filter(Boolean).join(' ');
    get('rows').innerHTML = batch.rows.map(row => {
      const count = row.cases.length;
      const result = row.state === 'matched' ?
        `<td>${h(row.version)}${example ? '' : '<small>' + h(row.platform) + '</small>'}</td>
         <td><strong>${count} of ${count} matched</strong></td>` :
        `<td colspan="2">${h(row.reason || (row.id === 'control' ? 'Optional' : texts.length ? 'Missing' : '—'))}</td>`;
      return `<tr data-id="${row.id}" data-state="${row.state}">
        <th scope="row">${h(row.name)}</th>
        <td>${h(row.reference)}</td>${result}</tr>`;
    }).join('');
  }
  function showRecording(kind) {
    ++job;
    example = kind;
    target.value = kind === 'qnx' ? 'qnx-x86_64' : 'host';
    texts = refs.map(ref => kind === 'qnx' ? ref.qnx : ref.host);
    refresh();
  }
  try {
    refs = await request('port-baselines');
    if (!active()) return;
    showRecording('qnx');
    if (!batch.recordedQnx) throw Error('Expected a complete QNX recording.');
  } catch (error) {
    if (active()) {
      get('status').textContent = 'Recorded results unavailable.';
      get('rows').replaceChildren();
      get('download').disabled = true;
      fail(error);
    }
    return;
  }
  get('choose').disabled = get('example').disabled = false;
  get('qnx').onclick = () => { showRecording('qnx'); get('example').focus(); };
  get('example').onclick = () => { showRecording(true); get('qnx').focus(); };
  get('choose').onclick = () => chooseFile('.txt', async files => {
    const requestId = ++job;
    example = false;
    texts = [];
    refresh();
    if (files.length > maxFiles) {
      get('issues').textContent = 'Choose up to 10 files at once.';
      return;
    }
    get('status').textContent = 'Checking files…';
    const read = await Promise.all(files.map(readResult));
    if (!active() || job !== requestId) return;
    texts = read;
    refresh();
  }, true);
  target.onchange = refresh;
  get('download').onclick = () => download('Hub-' + batch.target + '-review.md',
    new Blob([batchReview(batch, example)], { type: 'text/markdown;charset=utf-8' }));
  dlg.addEventListener('close', () => { ++job; texts = []; batch = null; root.remove(); }, { once: true });
}

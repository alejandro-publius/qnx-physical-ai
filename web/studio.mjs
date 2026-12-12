import { icon } from './icons.mjs';
import { archive } from './portable.mjs';
import { devices, deviceIds, sourceLink, revision } from './studio-sources.mjs';
import { checkRecording, deviceCase, validateDeviceCase } from './studio-case.mjs';
import { mountDevice as climate } from './studio-climate.mjs';
import { mountDevice as matrix } from './studio-matrix.mjs';
import { mountDevice as keypad } from './studio-keypad.mjs';
import { mountDevice as light } from './studio-light.mjs';
import { mountComparison } from './studio-compare.mjs';

const scenes = { climate, matrix, keypad, light };
const sessions = new WeakMap();
const count = (n) => n.toLocaleString('en-US');
const marks = {
  climate:
    '<path d="M10 13V5a3 3 0 0 0-6 0v8a5 5 0 1 0 6 0ZM7 9v8m0 0v.1M18 4c0 2-3 4-3 6a3 3 0 0 0 6 0c0-2-3-4-3-6Z"/>',
  matrix: Array.from(
    { length: 16 },
    (_, i) =>
      `<circle cx="${4.5 + 5 * (i % 4)}" cy="${4.5 + 5 * Math.floor(i / 4)}" r="1.5" stroke="none" fill="currentColor"/>`,
  ).join(''),
  keypad:
    '<rect x="3" y="2" width="18" height="20" rx="4"/><path d="M7 7h.5M12 7h.5M17 7h.5M7 12h.5M12 12h.5M17 12h.5M7 17h.5M12 17h.5M17 17h.5"/>',
  light:
    '<circle cx="12" cy="12" r="5"/><path d="M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2"/>',
};
const symbol = (id) =>
  `<svg width="23" height="23" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8">${marks[id]}</svg>`;
const escaped = (s) =>
  String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
const json = (value) => JSON.stringify(value, null, 2) + '\n';

export function changeFiles(changes, id) {
  if (!deviceIds.includes(id) || changes.revision !== revision)
    throw Error('Check the sample revision.');
  const { patch, ...row } = changes.devices[id];
  const name = id + '.patch';
  const guide = `# ${row.title}

This proposed patch targets ${row.source} at revision ${revision}.
${sourceLink(id)}

Review the change in a disposable checkout of the sample repository.
Compare the original file SHA-256 against result.json. From the sample
root run git apply --check with the full path to ${name}. Use git apply
with the same path in that copy to try the change. No build is included.

${row.metric} went from ${row.before} to ${row.after} in ${row.cases} trials.
${row.controls} control cases were checked. ${row.detail} ${row.limit}

These results come from host C with virtual I/O. Rebuild with the
corresponding QNX Hub checkout using node scripts/studio-changes.mjs
followed by the path to an unmodified sample checkout.
`;
  return {
    [name]: patch,
    'README.md': guide,
    'NOTICE.txt': changes.notice,
    'Apache-2.0.txt': changes.license,
    'result.json': json({ revision, id, ...row }),
  };
}

function results(entry, metric, row) {
  const { id } = entry;
  const file = devices[id].source.split('/').at(-1);
  return `<div class="lab-trail">
    <section><h3>Original C run</h3>
      <div class="lab-total">${count(metric.observed)} <span>of ${count(metric.cases)}</span></div>
      <p>${escaped(metric.label)}.</p>
      <a href="${sourceLink(id)}" rel="noreferrer" target="_blank">${file} ${icon('external', 14)}</a>
    </section>
    <section><div class="lab-change-title"><h3>${escaped(row.title)}</h3><span>Tested on host</span></div>
      <div class="lab-total">${row.before} ${icon('arrow', 18)} <b>${row.after}</b> <span>of ${row.cases}</span></div>
      <p>${escaped(row.metric)}. ${escaped(row.detail)} ${row.controls} controls checked.</p>
      <p class="lab-limit">${escaped(row.limit)}</p>
      <button id="lab-patch" aria-expanded="false" aria-controls="lab-code">${icon('branch', 16)} Inspect patch ${icon('down', 14)}</button>
    </section>
  </div>
  <section id="lab-code" hidden>
    <div class="row wrap spread"><h3>Proposed change · ${file}</h3>
    <button id="lab-export-change" class="blue">${icon('download', 16)} Download patch ZIP</button></div>
    <p>Both versions were compiled against the same virtual device. These counts apply to the recorded trials, independent of your current selection.</p>
    <pre id="lab-diff" tabindex="0" aria-label="Proposed patch">${row.patch
      .trimEnd()
      .split('\n')
      .map(
        (line) =>
          `<span class="${line.startsWith('+') ? 'lab-insert' : line.startsWith('-') ? 'lab-remove' : line.startsWith('@@') ? 'lab-hunk' : ''}">${escaped(line)}</span>`,
      )
      .join('\n')}</pre>
    <p>Review against commit <code>${revision}</code> in a separate checkout. The ZIP contains the diff, findings, source hashes and notices.</p>
  </section>
  <details class="lab-method"><summary>Source hashes and reproduction</summary>
    <p>The pinned QNX example ran on a host with simulated I/O. Change a control to inspect the recordings or model predictions. This page never runs native code.</p>
    <pre tabindex="0">node scripts/studio.mjs check "$samples"\nnode scripts/studio-changes.mjs "$samples"</pre>
    <dl>${Object.entries({ ...entry.hashes, Patch: row.patchSha256, 'Patched C': row.patchedSha256 })
      .map(([k, v]) => `<dt>${escaped(k)}</dt><dd>${escaped(v)}</dd>`)
      .join('')}</dl>
    <button id="lab-study">${icon('download', 15)} Save original study</button>
  </details>`;
}

export function mountStudio({ main, reference, changes, scenario, jsonFile, download, toPack }) {
  const state = sessions.get(main) || { device: 'climate', cases: {} };
  const metrics = {};
  for (const id of deviceIds) metrics[id] = checkRecording(id, reference.devices[id]);
  const root = document.createElement('div');
  root.className = 'studio';
  root.innerHTML = `<div class="page-title">
    <div><h1>Hardware lab</h1><p>Four public QNX C examples · Host recordings with virtual I/O</p></div>
    <div class="row wrap lab-actions"><input hidden id="lab-file" type="file" accept=".json,application/json">
      <button id="lab-load">${icon('fileup', 16)} Load case</button>
      <button id="lab-save">${icon('download', 16)} Save case</button>
      <button id="lab-add" class="blue">${icon('plus', 16)} Add to pack</button>
    </div></div>
    <div class="lab-switch" role="group" aria-label="Devices and recorded runs">
    ${deviceIds.map((id) => `<button data-lab="${id}">${symbol(id)}<span>${devices[id].name}<small>${devices[id].part} · ${devices[id].bus}</small></span></button>`).join('')}
    <button data-lab="compare">${icon('branch', 21)}<span>Compare runs<small>Host or target</small></span></button>
    </div>
    <p id="lab-notice" role="status"></p>
    <div class="lab-prompt"><h2 id="lab-question"></h2>
      <button id="lab-reset">${icon('history', 15)} Reset fault</button></div>
    <div id="lab-scene"></div>
    <div id="lab-results"></div>`;
  main.replaceChildren(root);
  const $ = (selector) => root.querySelector(selector);
  const choose = Array.from(root.querySelectorAll('[data-lab]'));
  const stage = $('#lab-scene'),
    bottom = $('#lab-results'),
    note = $('#lab-notice');
  let clean,
    version = 0,
    loadVersion = 0;
  // A deliberate edit takes precedence over a slower local file read.
  for (const type of ['click', 'change', 'input', 'keydown'])
    stage.addEventListener(
      type,
      () => {
        loadVersion++;
      },
      true,
    );
  function unmount() {
    version++;
    if (typeof clean === 'function') clean();
    clean = undefined;
  }
  function show(id, provided) {
    unmount();
    const current = version;
    state.device = id;
    note.textContent = '';
    for (const button of choose)
      button.setAttribute('aria-pressed', String(button.dataset.lab === id));
    const compare = id === 'compare';
    $('#lab-reset').hidden = compare;
    for (const key of ['#lab-save', '#lab-add']) $(key).disabled = compare;
    stage.replaceChildren();
    bottom.replaceChildren();
    $('#lab-question').textContent = compare
      ? 'Did the same inputs produce the same outputs?'
      : devices[id].question;
    if (compare) {
      clean = mountComparison({ main: stage, reference, jsonFile });
      return;
    }
    if (provided) state.cases[id] = provided;
    const entry = reference.devices[id],
      row = changes.devices[id];
    clean = scenes[id]({
      main: stage,
      study: entry.study,
      initial: state.cases[id]?.input,
      changed: (input) => {
        if (current === version) state.cases[id] = deviceCase(id, input);
      },
    });
    bottom.innerHTML = results(entry, metrics[id], row);
    $('#lab-patch').onclick = () => {
      const pane = $('#lab-code');
      pane.hidden = !pane.hidden;
      $('#lab-patch').setAttribute('aria-expanded', String(!pane.hidden));
      if (!pane.hidden) pane.scrollIntoView({ block: 'nearest' });
    };
    $('#lab-export-change').onclick = () =>
      download('qnx-' + id + '-change.zip', archive(changeFiles(changes, id)));
    $('#lab-study').onclick = () => jsonFile(id + '-study.json', entry);
  }
  sessions.set(main, state);
  for (const button of choose)
    button.onclick = () => {
      if (button.dataset.lab !== state.device) show(button.dataset.lab);
    };
  $('#lab-reset').onclick = () => show(state.device, deviceCase(state.device));
  $('#lab-load').onclick = () => $('#lab-file').click();
  $('#lab-save').onclick = () =>
    jsonFile('device-' + state.device + '.json', state.cases[state.device]);
  $('#lab-add').onclick = () => toPack(state.cases[state.device]);
  $('#lab-file').onchange = async (event) => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    const ticket = ++loadVersion,
      previous = version;
    try {
      if (file.size > 4096) throw Error('Choose a saved device case up to 4 KiB.');
      const raw = await file.text();
      if (ticket !== loadVersion || previous !== version) return;
      const next = validateDeviceCase(JSON.parse(raw));
      show(next.device, next);
      note.textContent = 'Loaded ' + devices[next.device].name.toLowerCase() + ' case.';
    } catch (error) {
      if (ticket === loadVersion && previous === version)
        note.textContent =
          error instanceof SyntaxError
            ? 'Choose a device case exported from this lab.'
            : error.message;
    }
  };
  if (scenario) {
    const imported = validateDeviceCase(scenario);
    show(imported.device, imported);
  } else show(state.device);
  return unmount;
}

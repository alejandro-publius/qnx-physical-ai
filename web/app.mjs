import { caseStorage } from './case-storage.mjs';
import { navigation } from './navigation.mjs';
import { icon as I } from './icons.mjs';
import { matchSources, composeMatch, SOURCE_LIMITS, inspectCompatibility } from './match.mjs';
import { createWorkspace, tools } from './workspace.mjs';
import { installHere } from './install.mjs';

const $ = (s) => document.querySelector(s);
const main = $('main'),
  dlg = $('#dialog'),
  feedback = $('#feedback');
const session = $('meta[name="hub-session"]')?.content;
// A standalone review can also include user-supplied project metadata and reports.
const standalone = null;
const h = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const pretty = (o) => JSON.stringify(o, null, 2);
const uniq = (r) => r.id + '@' + r.version;
const categories = ['Timing', 'IPC', 'Concurrency', 'Diagnostics'];
const targets = { host: 'Host preview', x86_64: 'QNX 8 · x86_64', aarch64le: 'QNX 8 · aarch64le' };
const order = [
  'posix-baseline',
  'mailbox-pair',
  'clock-check',
  'shared-memory',
  'pulse-delivery',
  'pipe-check',
  'lock-path',
  'message-reply',
  'board-bringup',
];
const views = {
  registry: ['grid', 'Registry'],
  ...tools,
  builder: ['builder', 'Builder'],
  ...(standalone ? {} : { runs: ['history', 'Runs'], codelab: ['book', 'Codelab'] }),
};
const selectPage = navigation($('#nav'), views);
const getLocal = (key, fallback) => {
  try {
    return JSON.parse(caseStorage().getItem('hub:' + key)) ?? fallback;
  } catch {
    return fallback;
  }
};
function put(key, value) {
  try {
    caseStorage().setItem('hub:' + key, JSON.stringify(value));
  } catch {
    notify('Browser storage unavailable. Changes last for this tab.');
  }
}
let catalog,
  runs = [],
  current,
  draft,
  preview,
  live,
  plan,
  currentTarget,
  match = null,
  timer;
let q = '',
  filter = 'All',
  compat = 'all',
  onlySaved = false,
  saved = new Set(getLocal('saved', [])),
  rating = 0;
const step = (id) => catalog.steps[id];
const isNative = (r) => r.steps.some((i) => step(i).native);
const pick = (id) => catalog.recipes.find((r) => r.id === id);
const byKey = (key) => runs.find((r) => r.key === key);
const nameFor = (r) =>
  r.id === 'mailbox-pair'
    ? 'ipc'
    : r.id === 'board-bringup'
      ? 'chip'
      : r.steps.length >= 3
        ? 'stack'
        : r.steps.at(-1);
const glyph = (r) => `<span class="glyph ${nameFor(r)}">${I(nameFor(r), 23)}</span>`;
const count = (n, s) => n + ' ' + s + (n === 1 ? '' : 's');
const ns = (n) =>
  n == null
    ? '—'
    : n >= 1000000
      ? (n / 1000000).toLocaleString('en-US', { maximumFractionDigits: 6 }) + ' ms'
      : n >= 1000
        ? (n / 1000).toLocaleString('en-US', { maximumFractionDigits: 3 }) + ' µs'
        : n + ' ns';
const badge = (r) =>
  `<span class="dot-tag ${isNative(r) ? 'native' : ''}">${isNative(r) ? 'QNX only' : 'Host + QNX'}</span>`;
const jsonFile = (name, data) =>
  download(name, new Blob([pretty(data) + '\n'], { type: 'application/json' }));
const btn = (act, label, icon, kind = '', extra = '') =>
  `<button type="button" class="${kind}" data-act="${act}" ${extra}>${icon ? I(icon, 16) : ''}${h(label)}</button>`;
const iconBtn = (act, label, icon, extra = '', filled = false) =>
  `<button type="button" class="icon-btn" data-act="${act}" title="${h(label)}" aria-label="${h(label)}" ${extra}>${I(icon, 18, filled)}</button>`;

function notify(msg) {
  clearTimeout(timer);
  feedback.textContent = msg;
  feedback.classList.add('show');
  timer = setTimeout(() => feedback.classList.remove('show'), 4500);
}
function fail(e) {
  if (e.name === 'AbortError') return;
  const box = dlg.open ? dlg.querySelector('.alert') : null;
  if (box) {
    box.textContent = e.message;
    box.hidden = false;
  } else notify(e.message);
}
function modal(title, html, wide = false) {
  dlg.className = wide ? 'wide' : '';
  dlg.innerHTML = `<div class="modal-head"><h2 id="modal-title">${h(title)}</h2>${iconBtn('close', 'Close', 'x')}</div><div class="modal-body"><div role="alert" class="alert" hidden></div>${html}</div>`;
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = 0;
}
function download(name, blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
async function request(path, body) {
  if (standalone) return standalone.request(path, body);
  const res = await fetch('/api/' + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'x-qnx-hub': session, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error((await res.json()).error);
  return path === 'zip' || path === 'replay/zip' ? res.blob() : res.json();
}
async function refresh() {
  [catalog, runs] = await Promise.all([request('catalog'), request('history')]);
  if (standalone) {
    $('#env').textContent = 'Offline demo';
    $('#env').title = 'What runs offline?';
  } else
    $('#env').innerHTML =
      `<span class="online ${catalog.env.compiler && catalog.env.bash ? '' : 'off'}"></span>${catalog.env.compiler && catalog.env.bash ? 'Host ready' : 'Check setup'}${I('down', 14)}`;
  $('#create').innerHTML = I('plus', 18) + ' New workflow';
}
function go(to) {
  if (location.hash === '#' + to) render();
  else location.hash = to;
}
const workspace = createWorkspace({
  main,
  recordings: standalone?.recordings,
  recipes: () => catalog.recipes,
  openBuilder: (recipe) => {
    draft = recipe;
    go('builder');
  },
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
});
const replay = workspace.replay;
function render() {
  const fragment = location.hash.slice(1);
  if (fragment === 'main') {
    history.replaceState(null, '', '#' + (current || 'home'));
    main.focus();
    if (current) return;
  }
  ++compileId;
  workspace.stop();
  dlg.close();
  current = Object.hasOwn(views, fragment) ? fragment : standalone?.recordings.startForks ? 'forks' : standalone?.recordings.startStudio ? 'studio' : standalone?.recordings.startReview ? 'review' : 'home';
  selectPage(current);
  document.title = views[current][1] + ' · QNX Hub';
  if (Object.hasOwn(tools, current)) workspace.show(current);
  else ({ registry, builder, runs: historyPage, codelab })[current]();

  window.scrollTo(0, 0);
}
function registry() {
  main.innerHTML = `<section class="hero">
   <div class="hero-text"><div class="eyebrow"><span></span> QNX 8.0 &nbsp;/&nbsp; Community tools</div>
   <h1>Workflow registry</h1>
   <p>Find, test and install reusable checks for QNX projects.</p>
   <div class="row">${btn('match', 'Match my code', 'match', 'bright')}<a class="hero-link" href="#compare">Find a regression ${I('arrow', 16)}</a></div></div>
 </section>
 <div class="ws-paths" aria-label="Developer tools">
 <a href="#compare">${I('branch', 22)}<div><b>Compare revisions</b><span>Find the first wrong update in Git.</span></div>${I('arrow', 16)}</a>
 <a href="#devices">${I('chip', 22)}<div><b>Test a virtual device</b><span>See which faults look like valid digits.</span></div>${I('arrow', 16)}</a>
 <a href="#cases">${I('stack', 22)}<div><b>Browse test cases</b><span>Run a saved case or fork your own.</span></div>${I('arrow', 16)}</a>
 </div>
 <section class="catalog" aria-label="Workflow catalog"><div class="catalog-head">
  <div class="row"><h2>Workflows</h2><span id="count"></span></div>
  <div class="row tools">
   <label class="search">${I('search', 18)}<input id="search" autocomplete="off" type="search" value="${h(q)}" placeholder="Search workflows…" aria-label="Search workflows"><kbd>/</kbd></label>
   <label class="target">${I('filter', 17)}<select id="compat" aria-label="Filter by target">
   ${Object.entries({ all: 'All targets', host: 'Host compatible', native: 'QNX only' })
     .map(([id, l]) => `<option value="${id}" ${id === compat ? 'selected' : ''}>${l}</option>`)
     .join('')}</select>${I('down', 15)}</label>
  </div>
 </div><div class="row categories" id="categories"></div><div id="cards" class="cards"></div></section>`;
  $('#search').oninput = (e) => {
    q = e.target.value;
    showCards();
  };
  $('#compat').onchange = (e) => {
    compat = e.target.value;
    showCards();
  };
  showCards();
}
function showCards() {
  $('#categories').innerHTML =
    ['All', ...categories]
      .map((c) => btn('category', c, '', 'pill', `data-id="${c}" aria-pressed="${filter === c}"`))
      .join('') +
    '<span class="divider"></span>' +
    btn('only-saved', 'Saved', 'save', 'pill', 'aria-pressed="' + onlySaved + '"') +
    btn('import-recipe', 'Import recipe', 'fileup', 'plain import-recipe');
  const list = catalog.recipes
    .filter(
      (r) =>
        (!onlySaved || saved.has(r.id)) &&
        (filter === 'All' || r.category === filter) &&
        (compat === 'all' || (compat === 'native') === isNative(r)) &&
        [r.id, r.name, r.description, r.author, r.category, ...r.steps.map((id) => step(id).name)]
          .join(' ')
          .toLowerCase()
          .includes(q.toLowerCase().trim()),
    )
    .sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  $('#count').textContent = list.length;
  $('#cards').innerHTML =
    list
      .map((r) => {
        const save = saved.has(r.id);
        const reviews = (catalog.reviews ?? []).filter((note) => note.workflow === uniq(r));
        const rating = reviews.length
          ? (reviews.reduce((sum, v) => sum + v.rating, 0) / reviews.length).toFixed(1)
          : null;
        return `<article class="card" data-id="${r.id}">
   <div class="row spread"><div class="row">${glyph(r)}<span class="type">${h(r.category)}</span></div>
   ${iconBtn('save', (save ? 'Unsave ' : 'Save ') + r.name, 'save', 'aria-pressed="' + save + '"', save)}</div>
   <div class="card-title"><h3><button type="button" class="title-btn" data-act="details">${h(r.name)}</button></h3><span class="v">v${r.version}</span></div>
   <p>${h(r.description)}</p>
   <div class="meta">${badge(r)}<span>${count(r.steps.length, 'probe')}</span>${rating ? '<span>★ ' + h(rating) + '/5</span>' : ''}</div>
   <div class="card-actions">${btn('details', 'Configure', '', 'open-card') + (standalone || isNative(r) ? btn('install', 'Install', 'download', 'ghost-blue') : btn('run', 'Run preview', 'play', 'ghost-blue'))}</div></article>`;
      })
      .join('') ||
    `<div class="empty"><h3>${onlySaved ? 'No saved matches' : 'No matching workflows'}</h3><p>${onlySaved ? 'Bookmark a workflow to see it here.' : 'Try another search term or target.'}</p>${btn('reset', 'Clear filters')}</div>`;
}
function stepList(r) {
  return r.steps
    .map(
      (id, i) =>
        `<div class="step-line"><span class="mono num">0${i + 1}</span><div><b>${h(step(id).name)}</b>${step(id).native ? ' <span class="tag">QNX</span>' : ''}<p>${h(step(id).description)}</p></div><span class="mono">${r.budgetNs[id] ? '≤ ' + ns(r.budgetNs[id]) : 'Measure'}</span></div>`,
    )
    .join('');
}
function details(r) {
  live = r;
  const reviews = (catalog.reviews ?? []).filter((note) => note.workflow === uniq(r));
  rating = 0;
  const versions = catalog.versions[r.id] ?? [r];
  modal(
    r.name,
    `<div class="row spread"><div class="row">${glyph(r)}<div><b>${h(r.author)}</b><p class="tiny">${h(r.id)} · ${h(r.category)}</p></div></div>
 <select id="version" aria-label="Version">${versions.map((v) => `<option ${v.version === r.version ? 'selected' : ''} value="${v.version}">v${v.version}</option>`).join('')}</select></div>
 <p>${h(r.description)}</p><div class="row meta-info">${badge(r)}<span>${r.samples} samples per probe</span></div>
 <div class="section-label">Run order <span>p99 limit</span></div>${stepList(r)}
 <div class="row wrap btns">${btn('install', 'Install workflow', 'download', 'blue')}${standalone || isNative(r) ? '' : btn('run', 'Run preview', 'play')}${btn('remix', 'Remix', 'branch')}${btn('json', 'Recipe JSON', 'file')}</div>
 <details><summary>Reviews for v${r.version} (${reviews.length})</summary>
 ${reviews.map((note) => `<div class="review"><b>@${h(note.reviewer)} · ${note.rating}/5</b><p>${h(note.text)}</p></div>`).join('')}
 <p class="tiny">Add a review to this checkout. Names are self-reported. A Git contribution shares it with other checkouts.</p>
 <label class="field">Reviewer handle<input id="reviewer" maxlength="39" placeholder="your-handle" value="${h(getLocal('reviewer', ''))}"></label>
 <div id="rating" class="row"></div><label class="field">Notes<textarea id="notes" maxlength="600" placeholder="What did you test?"></textarea></label>
 <div class="row">${btn('review', 'Save locally', 'check')}${btn('share-review', 'Export review', 'download')}</div></details>`,
  );
  $('#version').onchange = (e) => details(versions.find((v) => v.version === e.target.value));
  if (standalone) dlg.querySelector('details').remove();
  else drawRating();
}
function drawRating() {
  $('#rating').innerHTML = [1, 2, 3, 4, 5]
    .map((n) =>
      iconBtn(
        'rate',
        count(n, 'star'),
        'star',
        'data-n="' + n + '" aria-pressed="' + (n === rating) + '"',
        n <= rating,
      ),
    )
    .join('');
}
function environment() {
  if (standalone)
    return modal(
      'Offline demo',
      '<p>This file includes four recorded C runs, virtual devices, a scheduler model and a local source scanner. Edit a workflow or replay and download a standalone ZIP to run in your project.</p><p>To compile C on this computer, use the full Hub checkout with Node 22.14+, Bash and a C11 compiler.</p><pre>node hub.mjs serve</pre><p>QNX measurements need a separate runner with QNX SDP 8 and a target.</p>',
    );
  const e = catalog.env;
  modal(
    'Local setup',
    `<p>${h(e.platform)} · ${h(e.arch)} · Node ${h(e.node)}</p>
 <div class="section-label">Host preview</div>${[
   ['C compiler', e.compiler],
   ['Bash', e.bash],
 ]
   .map(([k, v]) => status(k, v))
   .join('')}
 <div class="section-label">QNX runner prerequisites</div>${[
   ['qcc on PATH', e.qcc],
   ['SDP environment', e.sdp],
   ['QNXHUB_SSH configured', e.sshAlias],
 ]
   .map(([k, v]) => status(k, v))
   .join('')}
 <p>Only local tool availability is checked. Native bundles run on a separately prepared runner. No SSH connection has been attempted.</p>
 <a class="link" href="#codelab" data-act="lab">Set up a native run →</a>`,
  );
}
function status(k, v) {
  return `<div class="row spread checkline"><b>${k}</b><span class="${v ? 'good' : 'muted'}">${v ? 'Detected' : 'Not detected'}</span></div>`;
}

function newDraft(r) {
  if (!r)
    return {
      id: 'my-workflow',
      name: 'My workflow',
      author: 'Local author',
      version: '1.0.0',
      category: 'Diagnostics',
      description: 'Measure a custom set of system checks.',
      steps: ['clock'],
      budgetNs: {},
      samples: 200,
    };
  const v = structuredClone(r);
  v.id = r.id.slice(0, 55).replace(/-+$/, '') + '-remix';
  v.name = r.name.slice(0, 70) + ' remix';
  v.version = '1.0.0';
  v.author = 'Local author';
  return v;
}
function builder() {
  draft ??= newDraft();
  main.innerHTML = `<div class="page-title"><div><h1>Workflow builder</h1><p>Choose probes, set timing limits and export a versioned workflow.</p></div>
 <div class="row">${btn('import-recipe', 'Import recipe', 'fileup')}${standalone ? btn('json', 'Export recipe', 'file', 'blue') : btn('publish', 'Publish locally', 'plus', 'blue')}</div></div>
 <div class="build-grid">
 <section class="block"><h2>Recipe details</h2>
 <div class="form-grid">
 ${[
   ['name', 'Name', 80],
   ['id', 'Workflow ID', 64],
   ['version', 'Version', 50],
   ['author', 'Author', 64],
 ]
   .map(
     ([k, l, n]) =>
       `<label class="field">${l}<input maxlength="${n}" data-field="${k}" value="${h(draft[k])}"></label>`,
   )
   .join('')}
 <label class="field">Category<select data-field="category">${categories.map((c) => `<option ${c === draft.category ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
 <label class="field">Samples per probe<input type="number" min="20" max="5000" data-field="samples" value="${draft.samples}"></label>
 <label class="field span">Description<input maxlength="240" data-field="description" value="${h(draft.description)}"></label></div>
 <h2 class="spacer">Probes</h2><p class="tiny">Choose a probe to add or remove it. Native probes run on QNX 8.</p>
 <div class="probes">${Object.entries(catalog.steps)
   .map(
     ([
       id,
       s,
     ]) => `<button type="button" aria-pressed="${draft.steps.includes(id)}" class="probe" data-id="${id}" data-act="toggle-step">
  <span class="row">${I(id, 19)}<b>${h(s.name)}</b> ${s.native ? '<span class="tag">QNX</span>' : ''}${I(draft.steps.includes(id) ? 'check' : 'plus', 17)}</span>
  <span>${h(s.description)}</span></button>`,
   )
   .join('')}</div></section>
 <section class="block outline"><div class="row spread"><h2>Run order</h2>${badge(draft)}</div>
 <p class="tiny">Set a p99 limit in nanoseconds or leave it blank to measure only. Lower limits can fail a run.</p>
 ${
   draft.steps
     .map(
       (id, i) => `<div class="sort-step">
  <div class="row"><span class="num mono">0${i + 1}</span><b>${step(id).name}</b>
  <div class="row">${iconBtn('move', 'Move ' + step(id).name + ' up', 'up', `data-i="${i}" data-shift="-1" ${i === 0 ? 'disabled' : ''}`)}${iconBtn('move', 'Move ' + step(id).name + ' down', 'down', `data-i="${i}" data-shift="1" ${i === draft.steps.length - 1 ? 'disabled' : ''}`)}${iconBtn('toggle-step', 'Remove ' + step(id).name, 'x', `data-id="${id}"`)}</div></div>
  <label class="row limit">p99<input type="number" min="1" max="10000000000" data-limit="${id}" value="${draft.budgetNs[id] ?? ''}" placeholder="No limit" aria-label="${step(id).name} p99 limit in ns">ns</label></div>`,
     )
     .join('') || '<p>Select at least one probe.</p>'
 }
 <div class="row btns wrap">${btn('install', 'Install', 'download', 'blue')}${!standalone && !isNative(draft) ? btn('run', 'Run preview', 'play') : ''}${standalone ? '' : btn('json', 'JSON', 'file')}</div>
 <p class="tiny">${standalone ? 'Download the ZIP to run these probes, or export a recipe to include in Exchange.' : 'Publish locally to add one version to this checkout. Share the recipe JSON in Exchange or through Git.'}</p></section>
 </div>`;
  main.querySelectorAll('[data-field]').forEach(
    (el) =>
      (el.oninput = () => {
        draft[el.dataset.field] = el.type === 'number' ? Number(el.value) : el.value;
      }),
  );
  main.querySelectorAll('[data-limit]').forEach(
    (el) =>
      (el.oninput = () => {
        if (el.value === '') delete draft.budgetNs[el.dataset.limit];
        else draft.budgetNs[el.dataset.limit] = Number(el.value);
      }),
  );
}

function scanSources(files) {
  return matchView({ ...matchSources(files, catalog.recipes), hints: inspectCompatibility(files) });
}
function matchView(result) {
  match = result;
  const matches = result?.matches ?? [];
  modal(
    'Match my code',
    `<p>Find workflows from API calls in C and C++ files. Your source stays in this tab. The scanner skips comments and strings, but it cannot resolve macros.</p>
 <div class="dropzone" id="drop"><div class="row wrap">${btn('select-code', 'Choose files', 'folder', 'blue')}${btn('example', 'Try mailbox.c', 'play')}</div>
 <p class="tiny">Or drop up to 100 files here · 1 MiB each · 4 MiB total</p></div>
 ${
   result
     ? `<div class="section-label">${count(result.files, 'file')} scanned<span>${matches.length + (matches.length === 1 ? ' match' : ' matches')}</span></div>
 ${
   result.hits.length
     ? `<div class="direct"><div><b>Custom workflow</b><p class="tiny">${composeMatch(result)
         .steps.map((id) => h(step(id).name))
         .join(' + ')}</p></div>${btn('compose', 'Build from code', 'builder', 'blue')}</div>`
     : ''
 }
 ${
   matches
     .slice(0, 5)
     .map(
       (m) =>
         `<button class="result" data-id="${m.id}" data-act="details">${glyph(pick(m.id))}<span><b>${h(pick(m.id).name)}</b><small>${m.steps.map((i) => h(step(i).name)).join(' · ')}</small></span><span class="score">${m.score}% fit</span>${I('arrow')}</button>`,
     )
     .join('') ||
   '<p>No supported probe calls found. These checks cannot establish compatibility for this file.</p>'
 }
 ${
   result.hints.length
     ? `<details open><summary>Compatibility review · ${result.hints.length}</summary>
 ${result.hints.map((x) => `<div class="checkline"><b>${h(x.label)}</b> · <code>${h(x.path)} L${x.line}</code><p>${h(x.detail)}</p></div>`).join('')}</details>`
     : ''
 }
 <p class="tiny">Fit measures overlap between detected APIs and recipe probes. The probes test the environment independently of your application.</p>
 ${result.hits.length ? `<details open><summary>Source matches</summary>${result.hits.map((hit) => `<div class="row spread code-hit"><code>${h(hit.api)}</code><span>${h(hit.path)} · line ${hit.line}</span></div>`).join('')}</details>` : ''}`
     : ''
 }`,
  );
  const drop = $('#drop');
  drop.ondragover = (e) => {
    e.preventDefault();
    drop.classList.add('over');
  };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = (e) => {
    e.preventDefault();
    drop.classList.remove('over');
    scanFiles([...e.dataTransfer.files]).catch(fail);
  };
}
function chooseFile(accept, cb, multiple = false) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = accept;
  input.multiple = multiple;
  input.onchange = () => {
    if (input.files.length) Promise.resolve(cb([...input.files])).catch(fail);
  };
  input.click();
}
async function scanFiles(files) {
  const s = SOURCE_LIMITS;
  if (
    files.length > s.files ||
    files.some((f) => f.size > s.fileBytes) ||
    files.reduce((a, f) => a + f.size, 0) > s.totalBytes
  )
    throw new Error('Use up to 100 files, 1 MiB each and 4 MiB total.');
  const data = await Promise.all(files.map(async (f) => ({ path: f.name, text: await f.text() })));
  scanSources(data);
}
async function readJSON(f) {
  if (f.size > 32768) throw new Error('Choose a JSON file smaller than 32 KiB.');
  try {
    return JSON.parse(await f.text());
  } catch {
    throw new Error('Choose a valid JSON file.');
  }
}
function chooseRecipe(el) {
  const id = el.closest('[data-id]')?.dataset.id;
  if (id) return pick(id);
  if (dlg.open) return live;
  if (current === 'builder') return draft;
  return null;
}
let compileId = 0;
async function bundleView(r, target) {
  const id = ++compileId;
  const t = target || 'x86_64';
  const bundle = await request('bundle', { recipe: r, target: t });
  if (id !== compileId) return;
  currentTarget = t;
  plan = bundle;
  live = r;
  modal(
    'Install workflow',
    `<div class="row spread"><div class="row">${glyph(r)}<div><h3>${h(r.name)}</h3><span class="tiny">${h(uniq(r))}</span></div></div>${badge(r)}</div>
 <label class="field">Run on<select id="target">${Object.entries(targets)
   .filter(([k]) => k !== 'host' || !isNative(r))
   .map(([k, v]) => `<option value="${k}" ${t === k ? 'selected' : ''}>${v}</option>`)
   .join('')}</select></label>
 <p class="hint">${t === 'host' ? 'Manual GitHub Actions run on Ubuntu. Host evidence only.' : `Manual dispatch from your default branch. Prepare a Linux runner with QNX SDP 8, a running ${t} QNX guest or board, and QNXHUB_SSH. ${standalone ? 'See docs/runner.md in the Hub repo.' : '<a href="#codelab" data-act="lab">Setup guide</a>'}`}</p>
 <div class="row wrap btns">${btn('zip', 'Download ZIP', 'download', 'blue')}${!standalone && window.showDirectoryPicker ? btn('folder', 'Install to folder', 'folder') : ''}${btn('copy', 'Copy YAML', 'copy')}</div>
 <p class="tiny" id="installed">Review all ${Object.keys(bundle.files).length} files. Add both hidden directories at your repository root. Commit them together. The YAML alone needs its companion runtime.</p>
 <div class="digest">SHA-256 &nbsp; <code>${bundle.digest}</code></div>
 <details><summary>Bundle contents</summary>${Object.keys(bundle.files)
   .map((p) => `<p class="tiny mono">${h(p)}</p>`)
   .join('')}</details>
 <details open><summary>GitHub Actions workflow</summary><pre>${h(bundle.workflow)}</pre></details>
 <details><summary>Verify locally</summary><p>From the installed repository root, compare with this independently recorded digest.</p><pre>node .qnxhub/run.mjs --verify ${bundle.digest}</pre><p>Then run <code>node .qnxhub/run.mjs</code> on your prepared runner.</p></details>`,
    true,
  );
  $('#target').onchange = async (e) => {
    const select = e.target;
    const controls = [
      select,
      ...dlg.querySelectorAll('[data-act="zip"],[data-act="folder"],[data-act="copy"]'),
    ];
    for (const control of controls) control.disabled = true;
    try {
      await bundleView(r, select.value);
    } catch (err) {
      if (!select.isConnected || !dlg.open) return;
      select.value = currentTarget;
      fail(err);
    } finally {
      for (const control of controls) control.disabled = false;
    }
  };
}
async function runRecipe(r) {
  const runId = ++compileId;
  modal(
    'Running host preview',
    `<p class="row"><span class="spinner"></span>Compiling and measuring ${h(r.name)} on ${h(catalog.env.platform)}…</p>`,
  );
  try {
    const record = await request('run', { recipe: r });
    runs = await request('history');
    if (current === 'runs') historyPage();
    if (runId === compileId && dlg.open) reportView(record);
    else notify('Preview finished. See Runs for the report.');
  } catch (e) {
    if (runId === compileId && dlg.open) modal('Preview unavailable', '<p>' + h(e.message) + '</p>');
    else fail(e);
  }
}

function historyPage() {
  main.innerHTML = `<div class="page-title"><div><h1>Runs</h1><p>Compare the latest 100 reports. For a custom run, select both the report and its recipe JSON when importing.</p></div><div class="row">${btn('import-run', 'Import report', 'fileup')}${btn('run', 'Run baseline', 'play', 'blue', 'data-id="posix-baseline"')}</div></div>
 <div id="replay-history"></div><section class="block run-list">${
   runs.length
     ? runs
         .map(
           ({
             key,
             recipe: r,
             report: x,
             source,
           }) => `<button class="result" data-act="report" data-key="${h(key)}">
 ${glyph(r)}<span><b>${h(r.name)}</b><small>v${h(r.version)} · ${h(x.system)} ${h(x.arch)} · ${source === 'preview' ? 'Local host preview' : 'Imported ' + h(x.target)}</small></span>
 <span class="run-date">${h(new Date(x.createdAt).toLocaleString())}</span><strong class="${x.passed ? 'good' : 'bad'}">${x.passed ? 'Passed' : 'Failed'}</strong>${I('arrow')}</button>`,
         )
         .join('')
     : `<div class="empty">${I('activity', 30)}<h2>No probe runs yet</h2><p>Run the portable baseline to collect four local measurements, or import a QNX Hub report from your runner.</p></div>`
 }</section>`;
  replay.history($('#replay-history')).catch(fail);
}
function reportView(record) {
  preview = record;
  const { report: x, recipe: r } = record;
  live = r;
  const compatible = runs.filter(
    ({ key, report: t }) =>
      key !== record.key &&
      ['recipeId', 'target', 'arch', 'samples', 'system'].every((k) => t[k] === x[k]) &&
      x.results.length === t.results.length &&
      t.results.every((a) => x.results.some((b) => a.id === b.id)),
  );
  modal(
    x.passed ? 'Checks passed' : 'Check failed',
    `<div class="row spread"><div><h3>${h(r.name)} <span class="v">v${h(x.version)}</span></h3><p class="tiny">${h(x.system)} ${h(x.arch)} · ${x.samples} samples per probe</p></div><span class="status ${x.passed ? 'good' : 'bad'}">${x.passed ? 'Pass' : 'Fail'}</span></div>
 <p class="hint">${x.target === 'host' ? 'Host preview only. These measurements describe your computer.' : ''} ${record.source === 'import' ? 'Imported results were checked against the bundle and budgets. The runner identity is unverified.' : ''}</p>
 <div class="scroll"><table><thead><tr><th>Probe</th><th>p50</th><th>p99</th><th>Max</th><th>p99 limit</th><th>Result</th></tr></thead>
 <tbody>${x.results.map((y) => `<tr><td>${h(step(y.id).name)}</td><td>${ns(y.p50_ns)}</td><td>${ns(y.p99_ns)}</td><td>${ns(y.max_ns)}</td><td>${ns(y.budgetNs)}</td><td class="${y.passed ? 'good' : 'bad'}">${y.passed ? 'Pass' : y.status === 'fail' ? 'Incorrect' : 'Over limit'}</td></tr>`).join('')}</tbody></table></div>
 <p class="tiny">p99 is the 99th percentile. Zero can reflect clock resolution. Repeated runs may vary.</p>
 <div class="digest">SHA-256 &nbsp;<code>${h(x.digest)}</code></div>
 ${compatible.length ? `<label class="field">Compare with<select id="baseline"><option value="">Select another matching run</option>${compatible.map(({ key, report: t }) => `<option value="${h(key)}">v${h(t.version)} · ${h(new Date(t.createdAt).toLocaleString())} · ${t.passed ? 'Pass' : 'Fail'}</option>`).join('')}</select></label><div id="diff"></div>` : '<p class="tiny">Repeat this check to compare matching runs.</p>'}
 <div class="row btns wrap">${btn('report-json', 'Download report', 'download', 'blue')}${x.target === 'host' ? btn('run', 'Run again', 'play') : ''}${btn('install', 'Install workflow', 'folder') + btn('json', 'Recipe JSON', 'file')}</div>`,
    true,
  );
  if ($('#baseline'))
    $('#baseline').onchange = async (e) => {
      const key = e.target.value;
      $('#diff').textContent = '';
      if (!key) return;
      try {
        const rows = await request('compare', { before: byKey(key), after: record });
        if ($('#baseline')?.value !== key) return;
        $('#diff').innerHTML = rows
          .map(
            (t) =>
              `<div class="row spread checkline"><b>${step(t.id).name}</b><span>${ns(t.beforeNs)} → ${ns(t.afterNs)}</span><span class="${t.regressed ? 'bad' : 'good'}">${t.deltaNs > 0 ? '+' : ''}${ns(t.deltaNs)} p99</span></div>`,
          )
          .join('');
      } catch (err) {
        fail(err);
      }
    };
}

function codelab() {
  main.innerHTML = `<section class="lab"><div class="kicker">Codelab · QNX 8.0</div>
 <h1>Catch a slow message before release</h1><p class="lead">Start with a portable check on your computer. Then build a workflow for the QNX message and pulse APIs used by a sample application.</p>
 <a class="replay-link" href="#replay">${I('activity')} Try Replay · Catch a stale update in two C programs ${I('arrow')}</a>
 <div class="block"><div class="lab-step"><span>1</span><div><h2>Measure the host</h2>
 <p>Run the POSIX baseline. The host C compiler builds four probes, each with 500 samples. Compare the median with p99, the time at or below which 99% of samples finished. Repeating the run enables a comparison in Runs.</p>
 ${btn('run', 'Run baseline', 'play', 'blue', 'data-id="posix-baseline"')}</div></div>
 <div class="lab-step"><span>2</span><div><h2>Make the limit fail</h2><p>Test the pipe with a deliberately strict limit of one nanosecond. A correct transfer can still fail its timing budget. Inspect the p99 and limit columns, then try the usual example budget. Real limits need measurements on the intended target.</p>
 <div class="row wrap">${btn('drill', 'Try 1 ns limit', 'activity')}${btn('run', 'Try 2 ms limit', 'play', '', 'data-id="pipe-check"')}</div></div></div>
 <div class="lab-step"><span>3</span><div><h2>Match the QNX code</h2><p>Open the small mailbox example. The scanner looks for QNX calls such as <code>MsgSend</code> and <code>MsgSendPulse</code>. QNX mailbox covers both families. A match identifies useful system checks. It does not test the application itself.</p>
 <div class="row wrap">${btn('example', 'Match mailbox.c', 'match')}<a class="link" href="/mailbox.c" download>Download source ↓</a></div></div></div>
 <div class="lab-step"><span>4</span><div><h2>Install on the runner</h2><p>Select x86_64 for an Intel QEMU guest, or aarch64le for an ARM64 target. Unpack both hidden folders into a clean project. Keep the bundle digest separate. Use Node 22.14+ and a Linux host with an activated QNX SDP 8 installation. Boot a matching QNX 8 target, configure SSH key access and confirm its host key.</p>
 ${btn('install', 'Install QNX mailbox', 'download', 'blue', 'data-id="mailbox-pair"')}
 <pre>source ~/qnx800/qnxsdp-env.sh
export QNXHUB_SSH=my-qnx-guest
ssh "$QNXHUB_SSH" 'uname -s -r -p'
node .qnxhub/run.mjs --verify
node .qnxhub/run.mjs &gt; qnx-hub-report.json</pre>
 <p>Replace <code>my-qnx-guest</code> with your SSH alias. Confirm the OS, release and CPU. Compare the printed digest with the original. For CI, review and commit the generated files, configure an isolated runner and use manual dispatch on the default branch.</p></div></div>
 <div class="lab-step"><span>5</span><div><h2>Check the evidence</h2><p>Import the JSON result. The hub recomputes the bundle digest and budget verdict. It cannot authenticate a remote machine. Compare runs from the same environment. In the Builder, set a limit using your target measurements and publish your revised recipe under a new version.</p>
 <div class="row wrap">${btn('import-run', 'Import report', 'fileup')}${btn('remix', 'Remix QNX mailbox', 'branch', '', 'data-id="mailbox-pair"')}</div></div></div></div>
 <p>For the full command-line exercise and SSH setup, see <code>docs/codelab.md</code> and <code>docs/runner.md</code> in your checkout.</p></section>`;
}

async function action(el) {
  const act = el.dataset.act;
  if (act.startsWith('rp-')) return replay.action(el);
  const r = chooseRecipe(el);
  switch (act) {
    case 'env':
      return environment();
    case 'close':
      ++compileId;
      dlg.close();
      return;
    case 'lab':
      dlg.close();
      go('codelab');
      return;
    case 'new':
      draft = newDraft();
      return go('builder');
    case 'remix':
      draft = newDraft(r);
      dlg.close();
      return go('builder');
    case 'save':
      if (saved.has(r.id)) saved.delete(r.id);
      else saved.add(r.id);
      put('saved', [...saved]);
      showCards();
      return;
    case 'category':
      filter = el.dataset.id;
      showCards();
      return;
    case 'only-saved':
      onlySaved = !onlySaved;
      showCards();
      return;
    case 'reset':
      q = '';
      filter = 'All';
      onlySaved = false;
      compat = 'all';
      registry();
      return;
    case 'details':
      return details(r);
    case 'match':
      return matchView();
    case 'compose':
      draft = composeMatch(match);
      dlg.close();
      return go('builder');
    case 'transport':
    case 'example': {
      const path = act === 'transport' ? 'replay/transport.h' : 'mailbox.c';
      if (standalone && act === 'example') return scanSources([{ path, text: standalone.example }]);
      const res = await fetch('/' + path);
      if (!res.ok) throw new Error('Example unavailable.');
      return scanSources([{ path, text: await res.text() }]);
    }
    case 'select-code':
      return chooseFile('.c,.h,.cc,.cpp,.hpp,.hh,.cxx,.hxx', scanFiles, true);
    case 'rate':
      rating = Number(el.dataset.n);
      drawRating();
      return;
    case 'review':
    case 'share-review': {
      if (!rating) throw new Error('Select a rating from one to five stars.');
      const review = {
        workflow: uniq(live),
        reviewer: $('#reviewer').value.trim(),
        rating,
        text: $('#notes').value.trim(),
      };
      if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(review.reviewer) || !review.text)
        throw new Error('Add a lowercase handle and a short review.');
      if (act === 'share-review') return jsonFile(review.reviewer + '.json', review);
      await request('review', { review });
      put('reviewer', review.reviewer);
      await refresh();
      dlg.close();
      if (current === 'registry') showCards();
      return notify('Added ' + review.reviewer + '.json to this checkout.');
    }
    case 'publish': {
      const published = await request('publish', { recipe: draft });
      await refresh();
      dlg.close();
      q = '';
      filter = 'All';
      onlySaved = false;
      compat = 'all';
      go('registry');
      notify('Added ' + uniq(published) + ' to this checkout.');
      return;
    }
    case 'import-recipe':
      return chooseFile('.json', async ([f]) => {
        draft = await request('validate', { recipe: await readJSON(f) });
        dlg.close();
        go('builder');
        notify('Review the recipe before installing.');
      });
    case 'import-run':
      return chooseFile(
        '.json',
        async (files) => {
          if (files.length > 2) throw new Error('Choose a report and optionally its recipe JSON.');
          const reportFile =
            files.length === 1 ? files[0] : (await readJSON(files[0])).schema ? files[0] : files[1];
          const report = await readJSON(reportFile);
          const extra = files.find((f) => f !== reportFile);
          const rec = await request('import', {
            report,
            recipe: extra ? await readJSON(extra) : undefined,
          });
          runs = await request('history');
          if (current === 'runs') historyPage();
          reportView(rec);
        },
        true,
      );
    case 'toggle-step': {
      const id = el.dataset.id;
      if (draft.steps.includes(id)) {
        draft.steps = draft.steps.filter((i) => i !== id);
        delete draft.budgetNs[id];
      } else draft.steps.push(id);
      builder();
      return;
    }
    case 'move': {
      const i = Number(el.dataset.i),
        j = i + Number(el.dataset.shift);
      [draft.steps[i], draft.steps[j]] = [draft.steps[j], draft.steps[i]];
      builder();
      return;
    }
    case 'run':
      return runRecipe(r);
    case 'drill':
      return runRecipe({
        ...pick('pipe-check'),
        id: 'pipe-drill',
        name: 'Pipe timing drill',
        description: 'Intentionally low budget for the codelab.',
        budgetNs: { pipe: 1 },
      });
    case 'report':
      return reportView(byKey(el.dataset.key));
    case 'report-json':
      return jsonFile('qnx-hub-report.json', preview.report);
    case 'json': {
      const canonical = await request('validate', { recipe: r });
      return jsonFile(uniq(canonical) + '.json', canonical);
    }
    case 'install':
      return bundleView(r);
    case 'zip': {
      const body = { recipe: live, target: currentTarget };
      const filename = uniq(live) + '-' + currentTarget + '.zip';
      return download(filename, await request('zip', body));
    }
    case 'copy':
      await navigator.clipboard.writeText(plan.workflow);
      el.textContent = 'Copied';
      return;
    case 'folder': {
      const { count, name } = await installHere(plan.files);
      if ($('#installed'))
        $('#installed').textContent =
          'Installed ' + count + ' files in ' + name + '. Review and commit both hidden folders.';
      return;
    }
  }
}

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled || el.dataset.busy) return;
  e.preventDefault();
  const box = dlg.querySelector('.alert');
  if (box) box.hidden = true;
  el.dataset.busy = 'true';
  try {
    await action(el);
  } catch (err) {
    fail(err);
  } finally {
    delete el.dataset.busy;
  }
});
dlg.addEventListener('click', (e) => {
  if (e.target !== dlg) return;
  const b = dlg.getBoundingClientRect();
  if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)
    dlg.close();
});
document.addEventListener('keydown', (e) => {
  if (
    e.key === '/' &&
    !dlg.open &&
    current === 'registry' &&
    !e.metaKey &&
    !e.ctrlKey &&
    !e.altKey &&
    !e.target.matches('input,textarea,select')
  ) {
    e.preventDefault();
    $('#search')?.focus();
  }
});
window.addEventListener('hashchange', render);
try {
  await refresh();
  render();
} catch (e) {
  main.innerHTML = `<div class="empty"><h2>Registry unavailable</h2><p>${h(e.message)}</p></div>`;
}

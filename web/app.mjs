import { community } from './community.mjs';
import { genomeLab } from './genome.mjs';
import { icon as I, mountNavigation } from './icons.mjs';
import { matchSources, composeMatch, SOURCE_LIMITS } from './match.mjs';
import { installHere } from './install.mjs';

const $ = (s) => document.querySelector(s);
const main = $('main'),
  dlg = $('#dialog'),
  feedback = $('#feedback');
const session = $('meta[name="hub-session"]').content;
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
  home: ['stack', 'Shared tests for QNX developers'],
  changes: ['branch', 'Change review'],
  address: ['repo', 'PCA9685 parser'],
  registry: ['grid', 'Project marketplace'],
  genome: ['genome', 'Genome Lab'],
  builder: ['builder', 'Builder'],
  runs: ['history', 'Runs'],
  codelab: ['book', 'Codelab'],
};
const getLocal = (key, fallback) => {
  try {
    return JSON.parse(localStorage.getItem('hub:' + key)) ?? fallback;
  } catch {
    return fallback;
  }
};
function put(key, value) {
  try {
    localStorage.setItem('hub:' + key, JSON.stringify(value));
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
  const res = await fetch('/api/' + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'x-qnx-hub': session, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error((await res.json()).error);
  return path === 'zip' || path === 'genome/zip' ? res.blob() : res.json();
}
const exchange = community({main, dlg, modal, h, I, btn, ns, stepList, request, refresh, jsonFile, download,
  chooseFile, readJSON, notify, go, getLocal, put, state: () => ({ catalog, runs }), bundleView});
async function refresh() {
  [catalog, runs] = await Promise.all([request('catalog'), request('history'), exchange.load()]);
  $('#env').innerHTML =
    `<span class="online ${catalog.env.compiler && catalog.env.bash ? '' : 'off'}"></span>${catalog.env.compiler && catalog.env.bash ? 'Host ready' : 'Check setup'}${I('down', 14)}`;
  $('#create').innerHTML = I('plus', 18) + ' New workflow';
}
function go(to) {
  if (location.hash === '#' + to) render();
  else location.hash = to;
}
const lab = genomeLab({
  main,
  dlg,
  request,
  modal,
  download,
  jsonFile,
  btn,
  go,
  fail,
  notify,
  ns,
  h,
  chooseFile,
  readJSON,
  installHere,
});
const showPage = mountNavigation('workspace', { bedside: 'bedside' in views });
function render() {
  lab.leave();
  ++compileId;
  dlg.close();
  const fragment = location.hash.slice(1);
  const [page, slug, version, extra] = fragment.split('/');
  const project = page === 'workflow' || page === 'people';
  current = project ? 'registry' : Object.hasOwn(views, fragment) ? fragment : 'home';
  showPage(current);
  document.title = views[current][1] + ' · QNX Hub';
  if (page === 'workflow') exchange.release(extra === undefined ? slug : '', version);
  else if (page === 'people') {
    let name;
    try { name = decodeURIComponent(slug || ''); } catch { name = ''; }
    exchange.profile(name);
  } else ({ home, registry, changes: exchange.changes,
    address: () => exchange.address().catch(e => { if (current === 'address') main.textContent = e.message; }), genome: lab.mount, builder, runs: historyPage, codelab })[current]();
  window.scrollTo(0, 0);
}
// Decorative circuit routing and a point-cloud helix stay local at every size.
function panelArt(kind) {
  const repeat=(n,f)=>Array.from({length:n},(_,i)=>f(i)).join('');
  const glyphs = {
    sensor: () => repeat(6, i => {
      const x=34+i*52,top=32+(i%3)*4;
      const data=[0x67,0xa2,0xe4,0x48,0x7f,0xe9][i];
      return '<g transform="translate('+x+' 0)"><rect x="-1" y="24" width="43" height="62" rx="6" stroke="currentColor" stroke-opacity=".25" fill="white"/>'+
        repeat(8,k=>'<rect x="'+(5+8*(k%4))+'" y="'+(top+9*Math.floor(k/4))+'" width="6" height="6" rx="1" fill="currentColor" opacity="'+((data>>(7-k))&1?1:.14)+'"/>')+
        '<text x="20" y="74" text-anchor="middle" font-family="monospace" font-size="12" fill="currentColor">'+data.toString(16).toUpperCase()+'</text></g>';
    }),
    compare: () => repeat(2,j=>repeat(21,i=>{
      const changed=i%6===(j?3:0);
      return '<rect x="'+(18+i*16)+'" y="'+(23+j*36)+'" width="12" height="28" rx="3" fill="'+(changed?'#bf4f24':'currentColor')+'" opacity="'+(changed?1:.25)+'"/>';
    })),
    paths: () => repeat(11,i=>{
      const y=16+i*9, end=54+(i-5)*2.6;
      return `<path d="M-5 ${y}H${62+i*5}L${62+i*5+Math.abs(y-end)} ${end}H${190+i*6}L${190+i*6+Math.abs(y-end)} ${y}H390" stroke="currentColor" opacity="${.24+i*.065}" fill="none"/>`;
    }) + repeat(3,i=>`<g transform="translate(${108+i*76} 54)"><rect x="-19" y="-19" width="38" height="38" rx="9" fill="white" stroke="#8caafe"/><g transform="translate(-10 -10)">${I(['terminal','branch','check'][i],20)}</g></g>`),
    wave: () => repeat(22,i=>{
      const pts=Array.from({length:123},(_,j)=>{
        const x=j*3.2-8, a=(x-175-i*3)/47;
        const y=39+i*1.6+Math.sin(a*2.65+i*.065)*Math.exp(-a*a*.32)*33;
        return x.toFixed(1)+','+y.toFixed(1);
      });
      return '<polyline points="'+pts.join(' ')+'" stroke="currentColor" stroke-opacity="'+(.20+i*.032)+'" stroke-width="1.1" fill="none"/>';
    }),
    dna: () => {
      // Batch dots by stroke so a single band needs only one SVG path.
      const bands = new Map();
      const dot = (x, y, size, opacity) => {
        const key = size + '/' + opacity;
        if (!bands.has(key)) bands.set(key, { size, opacity, points: [] });
        bands.get(key).points.push(`M${x.toFixed(1)} ${y.toFixed(1)}h.01`);
      };
      for (let i = 0; i < 84; i++) {
        const x = i * 4.8 - 7, phase = (i - 11) * .099;
        for (const angle of [phase, phase + Math.PI]) {
          const opacity = (.62 + .35 * Math.cos(angle)).toFixed(1);
          for (let j = 0; j < 6; j++) {
            dot(x, 54 + Math.sin(angle + j * .055) * 36 + j - 2.5, 1.3, opacity);
          }
        }
        if (i % 2 === 0) {
          for (let j = 0; j < 12; j++) dot(x, 54 + (j - 5.5) * Math.sin(phase + .14) * 5.8, 1.05, .43);
        }
      }
      return [...bands.values()].map(({ size, opacity, points }) =>
        `<path d="${points.join('')}" stroke="currentColor" stroke-width="${size * 2}" stroke-linecap="round" opacity="${opacity}" fill="none"/>`
      ).join('');
    },
  };
  return `<svg class="portal-art" viewBox="0 0 368 110" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${glyphs[kind]()}</svg>`;
}
// The projects are runnable examples. Workflow versions and authors come from
// the developer's own checkout so imported contributions appear alongside them.
const external = {
  url: '#address', name: 'PCA9685 parser', kind: 'paths', label: 'Public PR · Two QNX boots',
  description: 'See why 065 and 53 collide. Compare 408 inputs, then download a C regression test.',
  keywords: 'address raspberry pi qnx hardware hex driver proposal 11'
};
const projects = [
  {
    url: '/select.html#sensor', name: 'SHT31 sensor replay', kind: 'sensor', label: 'QNX 8 · QEMU recording + live WebAssembly', host: true, native: true,
    description: 'Find the three bad readings that look like success. Test the fix and package the exact case for review.',
    keywords: 'sht3x crc checksum temperature humidity sigrok raspberry pi i2c sensor corruption pr #4 repair'
  },
  {
    url: '/select.html#compare', name: 'Compare revisions', kind: 'compare', label: 'QNX 8 recordings · Live LCD test', host: true,
    description: 'Spot a regression hidden by a tie. Compare seven samples, then check individual LCD writes.',
    keywords: 'lcd diff service restart compare regression controller i2c patch 1602'
  },
  {
    url: '/select.html#queue', name: 'I²C job queue', kind: 'wave', label: 'QNX 8 · Two boots',
    description: 'One lost reply. Two tickets. Compare five retry policies and bring back a test result.',
    keywords: 'ticket order duplicate queue idempotency qnx retry replay i2c lost reply'
  },
  {
    url: '/release.html', name: 'Release replay', kind: 'paths', label: 'Recorded QNX 8 runs',
    description: 'Replay a station sign bug and take the regression test into your own project.',
    keywords: 'ipc station platform message passing qemu regression'
  },
  {
    url: '/select.html', name: 'I²C patch finder', kind: 'wave', label: 'QNX 8 · 896 app runs',
    description: 'Stop a virtual device service, find the smallest tested fix and check a rerun.',
    keywords: 'i2c cleanup error return wrapper reconnect service restart'
  },
  {
    url: '#genome', name: 'Genome Lab', kind: 'dna', label: 'Synthetic data',
    description: 'Trace missing packets and inspect four simulated instruments in 3D.',
    keywords: 'medical life sciences digital twins robot scanner sequencer bedside monitor'
  }
];
const illustrations = new Map();
function projectCards(entries) {
  return entries.map(({ url, name, kind, label, description }) => {
    if (!illustrations.has(kind)) illustrations.set(kind, panelArt(kind));
    return `<a class="portal ${kind}" href="${url}">
      <div class="art-face">${illustrations.get(kind)}</div>
      <div class="portal-name"><h3>${name}</h3>${I('arrow',17)}</div>
      <p>${description}</p><span class="project-platform">${label}</span>
    </a>`;
  }).join('');
}
function clearFilters() {
  q = '';
  filter = 'All';
  onlySaved = false;
  compat = 'all';
}
function home() {
  clearFilters();
  main.innerHTML=`<section class="intro-stage">
    <div class="home-lead">
      <div class="signal-label"><i></i> Community marketplace <span></span> QNX OS 8.0</div>
      <h1>Share a fix.<br><em>Prove it on QNX.</em></h1>
      <p>Why does a sensor report success with no usable data? Replay the failure, compare three C programs and hand a maintainer a patch they can test.</p>
      <div class="home-actions">
        <a class="solid" href="/select.html#sensor">Replay the sensor failure ${I('arrow',18)}</a>
        <a href="#registry">${I('grid',17)} Explore projects</a>
      </div>
    </div>
    <figure class="blueprint">
      <img src="/chip.svg" alt="Exploded view of a QNX processor, its socket and the circuit board below." width="720" height="540" fetchpriority="high">
    </figure>
  </section>
  ${exchange.pitch()}
  <section aria-labelledby="platform-title" class="platform-section">
    <div class="section-line"><h2 id="platform-title">Featured projects</h2>
      <a href="#codelab" class="hub-text-link">Start the codelab ${I('arrow',16)}</a></div>
    <div class="portals">${projectCards(projects)}</div>
    <nav aria-label="More ways to test a project" class="home-actions more-projects">
      <a href="/select.html#play">Run the LCD sample</a>
      <a href="/select.html#samples">Check seven samples</a>
      <a href="/select.html#restart">Replay a queue restart</a>
      <a href="/select.html">Find a fix</a>
      <a href="/select.html#regression">Test your own fix</a>
      <a href="/patch.html">Review a fix</a>
    </nav>
    <a class="e-local hub-text-link" href="#address">Review a public QNX change · Why 065 becomes 53 ${I('arrow',16)}</a>
  </section>
  <section class="home-recent"><div class="section-line"><h2>Community workflows</h2>
    <a class="hub-text-link" href="#registry">All workflows ${I('arrow',16)}</a></div>
    <div class="quick-workflows">${order.slice(0,4).map(pick).filter(Boolean).map(r=>`
    <a class="starter" href="${exchange.route(r)}">${glyph(r)}
      <span class="intro-recipe"><b>${h(r.name)}</b><small>${h(r.author)} · v${h(r.version)}</small></span>
      <span class="intro-steps">${r.steps.map(id=>h(step(id).name)).join(' / ')}</span>
      ${badge(r)}${I('arrow',16)}
    </a>`).join('')}</div>
  </section>`;
}
function contribute() {
  const example = pick('posix-baseline') ?? catalog.recipes[0];
  const choice = (act, icon, title, description, id = '') =>
    `<button class="result" data-act="${act}" ${id ? `data-id="${h(id)}"` : ''}>
       <span class="glyph">${I(icon,20)}</span><span><b>${h(title)}</b><small>${h(description)}</small></span>
       ${I('arrow',16)}</button>`;
  modal('Contribute to QNX Hub', `<p>Start with a local copy. You choose when to share it.</p>
    <div class="contribute-options">
      ${example ? choice('fork', 'branch', 'Fork ' + example.name,
        example.author + ' · v' + example.version + ' · Edit a copy in the builder.', example.id) : ''}
      ${choice('new','plus','Create a workflow','Choose the checks another developer can run.')}
      ${choice('review-changes','branch','Review changes','Inspect a submission or try the full handoff locally.')}
      ${choice('import-recipe','fileup','Import a recipe','Review a workflow JSON file from another developer.')}
    </div>
    <div class="contribute-note"><b>Send your changes back</b>
      <p>Fork a release, edit its checks and select Propose change. Send the tested JSON to a maintainer or include it in a Git pull request.</p></div>`);
}
let layout = getLocal('catalog-layout', 'list') === 'grid' ? 'grid' : 'list';
function registry() {
  main.innerHTML = `<div class="page-title registry-intro"><div><div class="kicker">QNX Hub community</div>
    <h1>Project marketplace</h1><p>Browse projects and fork workflows shared through this Git checkout.</p></div>
    <div class="row wrap">${btn('match','Match my code','match')}${btn('contribute','Contribute','branch','blue')}</div></div>
  <section class="catalog" aria-label="Project catalog"><div class="catalog-head">
  <div class="row"><h2 id="listing-title">Workflows</h2><span id="count" aria-live="polite"></span></div>
  <div class="row tools">
   <label class="search">${I('search', 18)}<input id="search" autocomplete="off" type="search" value="${h(q)}" placeholder="Project or author" aria-label="Search projects or authors"><kbd>/</kbd></label>
   <label class="target">${I('filter', 17)}<select id="compat" aria-label="Filter by target">
   ${Object.entries({ all: 'All targets', host: 'Host compatible', native: 'QNX only' })
     .map(([id, l]) => `<option value="${id}" ${id === compat ? 'selected' : ''}>${l}</option>`)
     .join('')}</select>${I('down', 15)}</label>
   <div class="catalog-layout" role="group" aria-label="Registry layout">
     <button type="button" data-layout="list" title="List view" aria-label="List view">${I('menu',17)}</button>
     <button type="button" data-layout="grid" title="Grid view" aria-label="Grid view">${I('grid',16)}</button>
   </div>
  </div>
 </div><div class="row categories" id="categories"></div><div id="cards" class="cards"></div>
   <section id="example-projects" aria-labelledby="examples-title">
     <div class="section-line"><h2 id="examples-title">Example projects</h2></div><div class="portals"></div>
   </section></section>`;
  const layouts = main.querySelectorAll('[data-layout]');
  const applyLayout = () => {
    $('#cards').classList.toggle('as-list', layout === 'list');
    layouts.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.layout === layout)));
  };
  layouts.forEach(button => {
    button.onclick = () => {
      layout = button.dataset.layout;
      applyLayout();
      put('catalog-layout', layout);
    };
  });
  applyLayout();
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
  const active = document.activeElement ?? document.body;
  const restore = active.closest('#categories, #cards') && active.dataset.act;
  const focusId = active.closest('[data-id]')?.dataset.id;
  $('#categories').innerHTML =
    ['All', ...categories]
      .map((c) => btn('category', c, '', 'pill', `data-id="${c}" aria-pressed="${filter === c}"`))
      .join('') +
    '<span class="divider"></span>' +
    btn('only-saved', 'Saved', 'save', 'pill', 'aria-pressed="' + onlySaved + '"');
  const query = q.toLowerCase().trim();
  const examples = !onlySaved && filter === 'All'
    ? [...projects,external].filter(p => (compat==='all'||(compat==='host'?p.host:p.native)) && [p.name, p.description, p.keywords, p.label].join(' ').toLowerCase().includes(query))
    : [];
  const list = catalog.recipes
    .filter(
      (r) =>
        (!onlySaved || saved.has(r.id)) &&
        (filter === 'All' || r.category === filter) &&
        (compat === 'all' || (compat === 'native') === isNative(r)) &&
        [r.id, r.name, r.description, r.author, r.category, ...r.steps.map((id) => step(id).name)]
          .join(' ')
          .toLowerCase()
          .includes(query),
    )
    .sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  $('#listing-title').textContent = query ? 'Search results' : 'Workflows';
  $('#count').textContent = list.length + (query ? examples.length : 0);
  $('#example-projects').hidden = !examples.length;
  $('#example-projects .portals').innerHTML = projectCards(examples);
  $('#cards').hidden = list.length === 0 && examples.length > 0;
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
   <div class="card-title"><h3><a class="title-btn" href="${exchange.route(r)}">${h(r.name)}</a></h3><span class="v">v${r.version}</span><span class="byline">by ${exchange.owner(r.author)}</span></div>
   <p>${h(r.description)}</p>
   <div class="meta">${badge(r)}<span>${exchange.boots(r).length ? count(exchange.boots(r).length, 'guest run') : count(r.steps.length, 'probe')}</span>${rating ? '<span>★ ' + h(rating) + '/5</span>' : ''}</div>
   <div class="card-actions">${btn('fork', 'Fork', 'branch', 'fork-action', `aria-label="Fork ${h(r.name)}"`) + (isNative(r) ? btn('install', 'Install', 'download', 'ghost-blue') : btn('run', 'Run preview', 'play', 'ghost-blue'))}</div></article>`;
      })
      .join('') ||
    `<div class="empty"><h3>${onlySaved ? 'No saved matches' : 'No matching projects'}</h3><p>${onlySaved ? 'Bookmark a workflow to see it here.' : 'Try another search term or target.'}</p>${btn('reset', 'Clear filters')}</div>`;
  if (restore) {
    const replacement = [...main.querySelectorAll('button[data-act]')].find(button =>
      button.dataset.act === restore && button.closest('[data-id]')?.dataset.id === focusId
    );
    (replacement ?? $('#categories button[aria-pressed=true]'))?.focus({ preventScroll: true });
  }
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
 <div class="row wrap btns">${btn('install', 'Install workflow', 'download', 'blue')}${isNative(r) ? '' : btn('run', 'Run preview', 'play')}${btn('fork', 'Fork', 'branch')}${btn('json', 'Recipe JSON', 'file')}</div>
 <details><summary>Reviews for v${r.version} (${reviews.length})</summary>
 ${reviews.map((note) => `<div class="review"><b>@${h(note.reviewer)} · ${note.rating}/5</b><p>${h(note.text)}</p></div>`).join('')}
 <p class="tiny">Add a review to this checkout. Names are self-reported. A Git contribution shares it with other checkouts.</p>
 <label class="field">Reviewer handle<input id="reviewer" maxlength="39" placeholder="your-handle" value="${h(getLocal('reviewer', ''))}"></label>
 <div id="rating" class="row"></div><label class="field">Notes<textarea id="notes" maxlength="600" placeholder="What did you test?"></textarea></label>
 <div class="row">${btn('review', 'Save locally', 'check')}${btn('share-review', 'Export review', 'download')}</div></details>`,
  );
  $('#version').onchange = (e) => details(versions.find((v) => v.version === e.target.value));
  drawRating();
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

// Keep draft attribution out of the strictly validated recipe format.
const forkSources = new WeakMap();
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
  forkSources.set(v, r);
  const base = r.id.slice(0, 50).replace(/-+$/, '') + '-fork';
  v.id = base;
  for (let n = 2; pick(v.id); n++) v.id = base + '-' + n;
  v.name = r.name.slice(0, 75).replace(/[\uD800-\uDBFF]$/, '') + ' fork';
  v.version = '1.0.0';
  v.author = 'Local author';
  return v;
}
function builder() {
  draft ??= newDraft();
  const parent = forkSources.get(draft);
  main.innerHTML = `<div class="page-title"><div><div class="kicker">Developer tools</div><h1>Workflow builder</h1><p>Choose probes, set timing limits and export a versioned workflow.</p></div>
 <div class="row">${btn('import-recipe', 'Import recipe', 'fileup')}${btn('publish', 'Publish locally', 'plus', 'blue')}</div></div>
 ${parent ? `<aside class="fork-source">${I('branch',18)}<span>Forked from <b>${h(parent.author)} / ${h(parent.name)}</b> · v${h(parent.version)}<br>Editing this copy leaves the original version unchanged.</span>
   <a href="${exchange.route(parent)}">View original</a>
   ${pick(parent.id).version === parent.version ? btn('propose','Propose change','branch','blue') : '<a href="'+exchange.route(pick(parent.id))+'">Open latest to propose</a>'}</aside>` : ''}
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
 <div class="row btns wrap">${btn('install', 'Install', 'download', 'blue')}${!isNative(draft) ? btn('run', 'Run preview', 'play') : ''}${btn('json', 'Export recipe', 'file')}</div>
 <p class="tiny">Publish locally to add one version to this checkout. Share it with another checkout by exporting the recipe JSON or contributing it through Git.</p></section>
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

function matchView(result) {
  match = result;
  const matches = result?.matches ?? [];
  modal(
    'Match my code',
    `<p>Find workflows from API calls in C and C++ files. Your source stays in this tab. The scanner skips comments and strings, but it cannot resolve macros.</p>
 <div class="dropzone" id="drop"><div class="row wrap">${btn('select-code', 'Choose files', 'folder', 'blue')}${btn('example', 'Try mailbox.c', 'play')}${btn('relay-source', 'Try relay.c', 'genome')}</div>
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
     .join('') || '<p>No matching APIs found. Try the mailbox example or choose another file.</p>'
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
  matchView(matchSources(data, catalog.recipes));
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
  if (id && el.dataset.version) return catalog.versions[id]?.find(v => v.version === el.dataset.version);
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
 <p class="hint">${t === 'host' ? 'Manual GitHub Actions run on Ubuntu. Host evidence only.' : `Manual dispatch from your default branch. Prepare a Linux runner with QNX SDP 8, a running ${t} QNX guest or board, and QNXHUB_SSH. <a href="#codelab" data-act="lab">Setup guide</a>`}</p>
 <div class="row wrap btns">${btn('zip', 'Download ZIP', 'download', 'blue')}${window.showDirectoryPicker ? btn('folder', 'Install to folder', 'folder') : ''}${btn('copy', 'Copy YAML', 'copy')}</div>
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
  main.innerHTML = `<div class="page-title"><div><div class="kicker">Developer tools</div><h1>Run history</h1><p>Compare your last 100 reports. Include the recipe JSON when importing a custom run.</p></div><div class="row">${btn('import-run', 'Import report', 'fileup')}${btn('run', 'Run baseline', 'play', 'blue', 'data-id="posix-baseline"')}</div></div>
 <div id="lab-history"></div><section class="block run-list">${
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
     : `<div class="empty">${I('activity', 30)}<h2>No runs yet</h2><p>Run the portable baseline to collect four local measurements, or import a QNX Hub report from your runner.</p></div>`
 }</section>`;
  lab.history($('#lab-history')).catch(fail);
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
 <div class="lab-switch row spread wrap"><div><b>Genome Lab codelab</b><p class="tiny">Find 16 missing regions and test whether retries meet the deadline.</p></div>${btn('g-tour', 'Open lab guide', 'genome')}</div>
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
 <div class="row wrap">${btn('import-run', 'Import report', 'fileup')}${btn('fork', 'Fork QNX mailbox', 'branch', '', 'data-id="mailbox-pair"')}</div></div></div></div>
 <p>For the full command-line exercise and SSH setup, see <code>docs/codelab.md</code> and <code>docs/runner.md</code> in your checkout.</p></section>`;
}

async function action(el) {
  const act = el.dataset.act;
  const r = chooseRecipe(el);
  if (act.startsWith('community-')) return exchange.act(el);
  if (act.startsWith('g-')) return lab.perform(el);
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
    case 'propose':
      return exchange.propose(forkSources.get(draft), draft);
    case 'review-changes':
      dlg.close();
      return go('changes');
    case 'contribute':
      return contribute();
    case 'new':
      dlg.close();
      draft = newDraft();
      return go('builder');
    case 'fork':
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
      clearFilters();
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
    case 'relay-source': {
      const res = await fetch('/genome/relay.c');
      if (!res.ok) throw new Error('Relay source unavailable.');
      return matchView(
        matchSources([{ path: 'genome/relay.c', text: await res.text() }], catalog.recipes),
      );
    }
    case 'example': {
      const res = await fetch('/mailbox.c');
      if (!res.ok) throw new Error('Example unavailable.');
      return matchView(matchSources([{ path: 'mailbox.c', text: await res.text() }], catalog.recipes));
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
      if (current === 'registry') { if ($('#cards')) showCards(); else render(); }
      return notify('Added ' + review.reviewer + '.json to this checkout.');
    }
    case 'publish': {
      const published = await request('publish', { recipe: draft });
      await refresh();
      dlg.close();
      clearFilters();
      go('registry');
      notify('Added ' + uniq(published) + ' to this checkout.');
      return;
    }
    case 'import-recipe':
      return chooseFile('.json', async ([f]) => {
        draft = await request('validate', { recipe: await readJSON(f) });
        dlg.close();
        go('builder');
        notify('Review the recipe before publishing locally.');
      });
    case 'import-run':
      return chooseFile(
        '.json',
        async (files) => {
          if (files.length > 2) throw new Error('Choose a report and optionally its recipe JSON.');
          const reportFile =
            files.length === 1 ? files[0] : (await readJSON(files[0])).schema ? files[0] : files[1];
          const report = await readJSON(reportFile);
          if (report.schema === 'qnx-hub/genome-v1') return lab.loadReport(report);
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
    !document.querySelector('dialog[open]') &&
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
$('.skip').onclick = event => {
  event.preventDefault();
  main.focus();
};
window.addEventListener('hashchange', () => {
  render();
  if (!document.querySelector('dialog[open]')) main.focus({ preventScroll: true });
});
try {
  await refresh();
  render();
} catch (e) {
  main.innerHTML = `<div class="empty"><h2>Registry unavailable</h2><p>${h(e.message)}</p></div>`;
}

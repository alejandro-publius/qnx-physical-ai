import { directory, industries, problems, fitsWorkflow, industryIntent, industryReports } from './directory.mjs';
import { explore, filters, spotlight, reference, directorySuggestions, topicsPage, reportTypes, reportNote } from './directory-view.mjs';
import { subjects } from './qnx-resources.mjs';
import { mountRepair } from './repair-view.mjs';
import { mountProjectMap } from './project-map.mjs';
import { showPackages } from './packages.mjs';
import { showPulseLab } from './pulse-lab.mjs';
import { contributions } from './listing-view.mjs';
import { bindChecks } from './source-checks.mjs';
import { portReview } from './port-review.mjs';
import { openBatch } from './port-batch.mjs';
import { libraryUI, libraryProjects } from './ports.mjs';
import { matchPorts } from './port-match.mjs';
import { community } from './community.mjs';
import { genomeLab } from './genome.mjs';
import { icon as I, mountNavigation, searchQuery } from './icons.mjs';
import { matchSources, composeMatch, SOURCE_LIMITS } from './match.mjs';
import { checkComparison } from './probe-timing.mjs';
import { showTimings } from './probe-view.mjs';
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
const targets = { host: 'Host', x86_64: 'QNX 8 · x86_64', aarch64le: 'QNX 8 · aarch64le' };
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
  home: ['stack', 'Find and test QNX projects'],
  changes: ['branch', 'Proposed changes'],
  address: ['repo', 'PCA9685 parser'],
  registry: ['grid', 'Marketplace'],
  genome: ['genome', 'Genome Lab'],
  builder: ['builder', 'Workflow builder'],
  runs: ['history', 'Workflow runs'],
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
    notify('Your browser couldn’t save your changes. They’ll be available until you close this tab.');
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
let industry, problem, topic, report;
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
  `<span class="dot-tag ${isNative(r) ? 'native' : ''}">${isNative(r) ? 'QNX 8 only' : 'Host or QNX 8'}</span>`;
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
  return path === 'zip' || path === 'genome/zip' || path==='repairs/kit' || path==='companion.vsix' ? res.blob() : res.json();
}
const exchange = community({main, dlg, modal, h, I, btn, ns, stepList, request, refresh, jsonFile, download,
  chooseFile, readJSON, notify, go, getLocal, put, state: () => ({ catalog, runs, saved }), bundleView,
  forkWithLimit(base, probe, limit) {
    if (pick(base.id)?.version !== base.version || !base.steps.includes(probe) ||
        !Number.isSafeInteger(limit) || limit < 1 || limit > 10000000000)
      throw Error('Choose a valid limit on the latest release.');
    draft = newDraft(base);
    draft.budgetNs[probe] = limit;
    if (base.budgetNs[probe] != null && base.budgetNs[probe] !== limit)
      draft.description = 'Check ' + base.steps.map(id => step(id).name.toLowerCase()).join(', ') +
        ' against the configured p99 ' + (base.steps.length > 1 ? 'limits.' : 'limit.');
    dlg.close();
    go('builder');
  }
});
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
const libraries = libraryUI({
  main, h, I, chooseFile, request, download,
  openResults: () => openBatch({ dlg, modal, h, chooseFile, request, download, fail }).catch(fail),
});
const searchWorkflows = query => query.workflows(catalog, exchange.boots, order);
const searchScope = () => location.hash.startsWith('#industry/') ? industry : undefined;
const showPage = mountNavigation('workspace', { bedside: 'bedside' in views,
  searchProjects: query=>[...directorySuggestions(searchQuery(query),searchScope()),...searchProjects(query,searchScope())],
  // Put the industry shortcut first. Its destination includes the matching workflows.
  searchWorkflows: query=>industryIntent(query.term,searchScope()) ? [] : searchWorkflows(query) });
let leaveMap;
function render() {
  leaveMap?.();
  leaveMap=undefined;
  lab.leave();
  ++compileId;
  dlg.close();
  const fragment = location.hash.slice(1);
  const [path, options] = fragment.split('?');
  const [page, slug, version, extra] = path.split('/');
  const entry = page === 'reference' && projectIndex.find(item=>item.source && item.id===slug);
  const field = page === 'industry' && industries.find(item=>item.id===slug);
  const browsing = page === 'registry' || field;
  const hardwarePage = '#' + fragment === hardware.url;
  const library = libraryProjects.find(p => p.url === '#' + fragment);
  const project = page === 'mutations' || page === 'packages' || page === 'reproduce' || fragment === 'topics' || page === 'workflow' || page === 'people' || hardwarePage || library || fragment === 'libraries' || page === 'port-review';
  current = project || entry || browsing ? 'registry' : Object.hasOwn(views, fragment) ? fragment : 'home';
  showPage(current);
  document.title = views[current][1] + ' · QNX Hub';
  if (browsing) {
    const params = new URLSearchParams(options);
    industry = field || undefined;
    problem = problems.find(x=>x.id===params.get('problem'));
    const type = params.get('type');
    filter = catalogFilters.includes(type) ? type : 'All';
    topic = filter==='Guides' ? subjects.find(s=>s.id===params.get('topic')) : undefined;
    report = filter==='Issues' ? reportTypes.find(s=>s.id===params.get('report')) : undefined;
    compat = ['native','qemu','host','browser'].includes(params.get('target')) ? params.get('target') : 'all';
    q = params.get('q') || '';
    onlySaved = !projectFilters.includes(filter) && params.has('saved');
    registry();
  } else if (page==='mutations') {
    showPulseLab({main,h,I,download});
  } else if (page==='packages') {
    showPackages({main,h,I,download,options});
  } else if (page==='reproduce') {
    main.innerHTML='<article class="project-map"><p>Checking source and test records…</p></article>';
    const from=new URLSearchParams(options).get('project');
    const listing=projectIndex.find(item=>item.id===from && item.revision && item.source?.startsWith('https://github.com/'));
    leaveMap=mountProjectMap($('.project-map'),slug,{request,download,chooseFile,modal,dlg,notify,listing,
      showTests(files){
        const data=Object.entries(files).map(([path,text])=>({path,text}));
        matchView({...matchSources(data,catalog.recipes),libraries:matchPorts(data)});
      },
      showReports(){go('port-review/mine');},
      listProject(){listings.create(industry,problem);}
    });
  } else if (fragment==='topics') {
    document.title='Technologies and tutorials · QNX Hub';
    main.innerHTML=topicsPage();
  } else if (entry) {
    document.title = entry.name + ' · QNX Hub';
    main.innerHTML = reference(entry,projectIndex,h,catalog.recipes);
    if(entry.files?.length)bindChecks(main.querySelector('.source-page'),entry,{h,chooseFile,modal,timings});
  } else if (library) libraries.project(slug);
  else if (fragment === 'libraries') libraries.directory();
  else if (page === 'port-review') portReview({main,h,download,sourceKey:slug});
  else if (hardwarePage) sampleProject();
  else if (page === 'workflow') exchange.release(extra === undefined ? slug : '', version);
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
    rerun: () => '<path d="M0 55H368" stroke="currentColor" stroke-dasharray="3 3"/>' +
      repeat(7,i=>`<g transform="translate(${40+i*48} 55)"><circle r="16" fill="white" stroke="currentColor"/><g transform="translate(-10 -10)">${I('check',20)}</g></g>`),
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
  url: '#address', name: 'PCA9685 parser', kind: 'paths', label: 'Pull request #11 · 2 QNX boots', qemu: true,
  description: 'Compare 408 inputs to see why the parser treats 065 and 53 as the same address.',
  keywords: 'address raspberry pi qnx 8 hardware hex driver proposal PR #11 C regression test review the parser'
};
const guestTarget = 'QNX OS 8.0.0 · x86_64 QEMU · Simulated I²C';
const sampleReview = {
  url: '/select.html#impact', name: 'I²C patch review', kind: 'paths', label: guestTarget, native: true, host: true, qemu: true,
  description: 'Check a Git patch against 896 recorded results from 7 Raspberry Pi samples.',
  keywords: 'impact seven samples 7 programs archived observations test kit rpi_i2c.c smbus_cleanup service restart driver recovery failed close copies two PRs pull requests PR #13 alejandro-publius PR #3 Mohit242-bit 4d3db29 64 combinations 44 builds'
};
const guestRerun = {
  url: '/select.html#combined', name: 'QNX sensor rerun', kind: 'rerun', label: guestTarget, native: true, qemu: true,
  description: 'A second QNX guest tested the sensor and service restart fixes. All 7 programs passed and 4 controls matched.',
  keywords: 'combined patch 7/7 seven samples Raspberry Pi recovery driver latest recorded QNX run 14 observations test result'
};
const projects = [
  {
    url: '/select.html#pulse-patch', name: 'Pulse patch review', kind: 'wave', label: 'QNX 8 · 200 QEMU trials · C11 test', host: true, native: true, qemu: true,
    description: 'A wider counter passes 64 checks. Try the longer test and take the failing request back to C.',
    keywords: 'pulse delivery IPC stale R41 R553 R1065 ticket guard MsgSendPulse MsgReceivePulse 9 bits counter wrap',
    aliases: ['pulse patch','pulse guard','stale pulse']
  },
  {
    url: '/select.html#sensor', name: 'SHT31 sensor replay', kind: 'sensor', label: 'QNX 8 · QEMU recording · WebAssembly', host: true, native: true, qemu: true,
    description: 'Replay 3 invalid readings from a QNX run and download the regression tests in C.',
    keywords: 'sht3x crc checksum temperature humidity sigrok raspberry pi i2c sensors corruption failure data pr #4 repair regression tests',
    aliases: ['sensor', 'qnx sensor', 'qnx 8 sensor', 'raspberry pi sensor']
  },
  {
    url: '/select.html#compare', name: 'Compare revisions', kind: 'compare', label: 'QNX 8 recordings · Live LCD test', host: true, qemu: true,
    description: 'Compare 7 samples and inspect individual LCD writes to find regressions the pass count misses.',
    keywords: 'lcd diff service restart compare regression controller i2c patch 1602'
  },
  {
    url: '/select.html#queue', name: 'I²C job queue', kind: 'wave', label: 'QNX 8 · 2 boots', qemu: true,
    description: 'Compare 5 retry policies to see which ones issue a duplicate ticket after a lost reply.',
    keywords: 'ticket order duplicate queue idempotency qnx retry replay i2c lost reply'
  },
  {
    url: '/release.html', name: 'Release replay', kind: 'paths', label: 'Recorded QNX 8 runs', qemu: true,
    description: 'Replay a station sign failure and download the regression test.',
    keywords: 'ipc station platform message passing qemu regression'
  },
  {
    url: '/select.html', name: 'I²C patch finder', kind: 'wave', label: 'QNX 8 · 896 app runs', qemu: true,
    description: 'Find the smallest tested fix for an I²C service failure and review the rerun.',
    keywords: 'i2c cleanup error return wrapper reconnect service restart'
  },
  {
    url: '#genome', name: 'Genome Lab', kind: 'dna', label: 'Synthetic data',
    description: 'Trace missing packets across 4 simulated instruments in 3D.',
    keywords: 'medical life sciences digital twins robot scanner sequencer bedside monitor'
  }
];
// The catalog and keyboard search share one index. NFKC maps I²C to I2C.
const downstreamReview = {
  url: '/select.html#field', name: 'Downstream caller test', kind: 'paths', label: 'QNX 8 · 3 QEMU boots · Simulated I²C · 31485c4', host: true, native: true, qemu: true,
  description: 'Check how three VActTechnologies/QNX_Projects programs handle a failed close on QNX, macOS and Linux.',
  keywords: '18 observations six-file host source reuse copied library callers field local folder check'
};
const portRetests = [
  {
    url:'#port-review/libxml2', name:'libxml2 thread test', host:true, native:true, qemu:true,
    label:'QNX 8 · QEMU · libxml2 2.15.4',
    description:'Six runs reported 500 passes each. Check which ones printed diagnostics.',
    keywords:'runtest catalog threads testThreads stderr qnx-porter'
  },
  {
    url:'#port-review/libjpeg-turbo', name:'libjpeg-turbo retest', host:true, native:true, qemu:true,
    label:'QNX 8 · QEMU · libjpeg-turbo 3.2.1',
    description:'Did the new encoders still match the old image? Check eight results across two boots.',
    keywords:'cjpeg checksum 8-bit 12-bit qnx-porter'
  }
];
const sampleTools = [
  {
    url: '/select.html#play', name: 'LCD Playground', kind: 'wave', host: true, native: true, qemu: true,
    label: 'WebAssembly · QNX 8 recordings · Simulated I²C',
    description: 'Run the LCD 1602 sample in your browser and see what happens when a write fails.',
    keywords: 'raspberry pi display fault injection transfer writes 7794',
    aliases: ['lcd sample', 'run the lcd sample']
  },
  {
    url: '/select.html#samples', name: 'Seven Raspberry Pi samples', kind: 'paths', native: true, qemu: true,
    label: 'QNX 8 · QEMU recordings · Virtual I²C',
    description: 'Check 7 programs against recorded results and see which ones report success after a failed close.',
    keywords: 'rpi 4d3db29 service exit cleanup apps',
    aliases: ['seven samples', '7 raspberry pi samples', 'check 7 raspberry pi samples']
  },
  {
    url: '/select.html#restart', name: 'Queue restart replay', kind: 'wave', host: true, native: true, qemu: true,
    label: 'QNX 8 · 2 QEMU recordings · Host test kit',
    description: 'Compare recovery policies across 85 sequences to see when a retry loses or duplicates a job.',
    keywords: 'order ticket lost reply process exit recovery'
  }
];
const hardwareRepository = 'qnx/Raspberry-Pi-Hardware-Component-Samples';
const hardwareRevision = '4d3db29046f3a732508f976bcb94970326838aba';
const hardware = {
  url: '#project/raspberry-pi', name: 'Raspberry Pi hardware samples', label: hardwareRepository + ' · ' + hardwareRevision.slice(0,7),
  description: 'Try a display or sensor in your browser and test a shared library change across seven C programs.',
  keywords: 'raspberry pi hardware components rpi I²C QNX 8 github source', aliases: ['raspberry pi', 'rpi'],
  host: true, native: true, qemu: true
};
const projectIndex = directory([sampleReview, guestRerun, downstreamReview, ...projects, external, hardware, ...sampleTools, ...libraryProjects, ...portRetests]);
const listings = contributions({index:projectIndex,modal,dlg,h,chooseFile,readJSON,jsonFile,go});
function searchProjects(query,within) {
  const { term, normalize, matches } = searchQuery(query);
  // Keep exact titles unambiguous, and keep the default order when browsing a category.
  const exact = projectIndex.filter(p => normalize(p.name) === term);
  if (exact.length) return exact;
  const rank = p => !term ? Number(p.url === hardware.url) : p.aliases?.includes(term) ? 2
    : term !== 'i2c' && normalize(p.name).includes(term) ? 1 : 0;
  const fields = p => [p.name, p.description, p.keywords, p.label,
    p.qemu ? 'x86_64 QEMU' : '', p.host ? 'host' : '', p.native ? 'native' : '', p.browser ? 'browser' : '', p.type];
  const intent=industryIntent(term,within);
  if(intent) {
    const {field,type,report}=intent;
    const filter=reportTypes.find(t=>t.id===report);
    return projectIndex.filter(p=>(!field || p.fields.includes(field)) && (!type || p.type===type) && (!filter || filter.match(p)))
      .sort((a,b)=>rank(b)-rank(a));
  }
  // Treat API and source names as searchable tokens. A search for "patch"
  // should not return an unrelated file just because it contains "dispatch".
  const words=term.split(/\s+/).filter(word=>/^[a-z]+$/.test(word));
  function relevant(p,values) {
    if(!matches(values))return false;
    if(!p.revision || !words.length)return true;
    const text=values.join(' ');
    const parts=normalize(text+' '+text.replace(/([a-z])([A-Z])/g,'$1 $2')).split(/[^a-z0-9]+/);
    return words.every(word=>parts.some(part=>part.startsWith(word)));
  }
  const direct = projectIndex.filter(p => relevant(p,fields(p)));
  const results = !term || direct.length ? direct :
    projectIndex.filter(p => relevant(p,[...fields(p), p.terms]));
  return results.sort((a, b) => rank(b) - rank(a));
}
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
  industry = problem = topic = report = undefined;
  q = '';
  filter = 'All';
  onlySaved = false;
  compat = 'all';
}
const featuredSummaries = {
  'posix-baseline@1.0.0': 'Measure clock calls, locks, pipes, and shared memory on your machine.',
  'mailbox-pair@1.0.0': 'Check message replies and pulse delivery on a QNX channel.'
};
function forkButton(r) {
  return btn('fork', 'Fork', 'branch', 'fork-action',
    `data-id="${h(r.id)}" data-version="${h(r.version)}" aria-label="Fork ${h(r.name)} v${h(r.version)}"`);
}
function featuredWorkflow(r) {
  const boots = exchange.boots(r).filter(e => e.boot && e.report.target === 'x86_64');
  const passed = boots.filter(e => e.report.passed).length;
  const proof = boots.length
    ? `<span class="run-proof">${passed === boots.length ? I('check',15) : ''}${passed}/${boots.length} QEMU runs passed</span>`
    : '';
  return `<li>
    ${I('repo',19)}
    <div class="workflow-info">
      <h3>${exchange.owner(r.author)} <span>/</span> <a href="${exchange.route(r)}">${h(r.name)}</a></h3>
      <p>${h(featuredSummaries[uniq(r)] ?? r.description)}</p>
      <div class="project-meta"><code>v${h(r.version)}</code> <span>${isNative(r) ? 'QNX 8 only' : 'Host or QNX 8'}</span>${proof}</div>
    </div>
    ${forkButton(r)}
  </li>`;
}
function jumpTo(item) {
  item.focus({preventScroll:true});
  item.scrollIntoView?.({block:'center',behavior:'instant'});
}

function home() {
  clearFilters();
  const related = projects.filter(p => ['/select.html#queue', '/release.html', '#genome'].includes(p.url));
  const workflows = order.map(pick).filter(Boolean);
  main.innerHTML = `<button type="button" class="directory-jump" id="jump-industries">Skip to industries</button>
  <section class="intro-stage" aria-labelledby="featured-project">
    <div class="home-lead">
      <h1 id="featured-project">Find and test QNX projects</h1>
      <p>Follow a line of C to the device it controls. See which version ran on QNX 8, reproduce a failure and send the maintainer a fix with a test they can repeat.</p>
      <div class="home-actions">
        <a class="review-link" href="#project/raspberry-pi">${I('play',17)} Try a repair</a>
        <a class="solid" href="#registry">Explore projects ${I('arrow',18)}</a>
      </div>
      <button type="button" data-act="match" class="home-match">${I('match',16)}Find tests for your code</button>
      <a class="pm-home" href="#reproduce/display">${I('stack',21)}<span><strong>Open the floating project map</strong><small>Follow the display and sensor files in VS Code.</small></span>${I('arrow',18)}</a>
    </div>
    <ul class="featured-list featured-sample" aria-label="Featured project">
      <li>
        <h2>${I('repo',19)}<a href="${hardware.url}">qnx <span>/</span> <b>${hardware.name}</b></a>
          <code title="Original source revision">${hardwareRevision.slice(0,7)}</code>
        </h2>
        <p>The device service stopped. Why did the display program report success? <a href="${sampleReview.url}">Review both fixes</a> in the shared library.</p>
        <a class="sample-action" href="/challenge.html#35-61">
          ${I('branch',18)}
          <span><b>Find the regression</b><small>The light sensor works. What happened to the display?</small></span>
          ${I('arrow',17)}
        </a>
        <a class="sample-action" href="/select.html#sensor">
          ${I('play',18)}
          <span><b>Replay sensor failure</b><small>Find out why three failed reads look like success.</small></span>
          ${I('arrow',17)}
        </a>
        <div class="sample-scope">${catalog.sampleRelease?'Local v'+catalog.sampleRelease.count+' · ':''}Hub recording · QNX 8 · x86_64 QEMU · Simulated I²C</div>
      </li>
    </ul>
  </section>
  ${explore()}
  <div class="platform-section">
    <div class="community-land">
      <section aria-labelledby="platform-title">
        <div class="library-jump"><h2 id="platform-title">Starter workflows</h2><a href="#libraries">Explore libraries ${I('arrow',15)}</a></div>
        <ul class="featured-list">
          ${workflows.slice(0,2).map(featuredWorkflow).join('')}
        </ul>
      </section>
      <aside class="browser-sample" aria-labelledby="play-title">
        <h2 id="play-title">Try in your browser</h2>
        <a href="/select.html#play" class="lcd-link">
          <div class="lcd-art" aria-hidden="true">
            <div class="lcd-pcb"><div class="lcd-glass">Hello, world!<br>C on QNX!</div></div>
          </div>
          <div class="lcd-body">
            <h3>LCD Playground ${I('arrow',17)}</h3>
            <p>Run the C sample, interrupt a write, and see what changes on the display. No board required.</p>
          </div>
        </a>
      </aside>
    </div>
    <details class="more-projects">
      <summary>More examples and workflows</summary>
      <div class="home-tools"><a href="/select.html#pulse-patch">Test a pulse patch</a> · <a href="#mutations">Catch a stale alert</a> · <a href="#port-review/libarchive">Compare test results</a></div>
      <div class="portals">${projectCards(related)}</div>
      <nav class="home-actions" aria-label="Samples, tests, and workflows">
        <div>
          <h3>Sample runs</h3>
          <a href="/select.html#samples">Check 7 Raspberry Pi samples</a>
          <a href="/select.html#restart">Replay a queue restart</a>
          <a href="/select.html#compare">Compare revisions</a>
          <a href="/trace.html">Trace a QNX pulse</a>
        </div>
        <div>
          <h3>Patch tests</h3>
          <a href="${sampleReview.url}">I²C patch review</a>
          <a href="/challenge.html#35-61">Review a patch offline</a>
          <a href="${guestRerun.url}">View QNX test results</a>
          <a href="/select.html">Find an I²C fix</a>
          <a href="/select.html#regression">Test a fix</a>
          <a href="/select.html#checkouts">Compare checkout results</a>
          <a href="${downstreamReview.url}">Check downstream callers</a>
          <a href="/patch.html">Test the wrapper on this host</a>
          <a href="${external.url}">Review the PCA9685 parser</a>
        </div>
        ${workflows.length > 2 ? `<div>
          <h3>More workflows</h3>
          ${workflows.slice(2).map(r => `<a href="${exchange.route(r)}">${h(r.name)} <small>v${h(r.version)}</small></a>`).join('')}
        </div>` : ''}
      </nav>
    </details>
  </div>`;
  $('#jump-industries').onclick = () => jumpTo($('.fields nav a'));
}
function sampleProject() {
  const upstream = 'https://github.com/' + hardwareRepository;
  document.title = hardware.name + ' · QNX Hub';
  main.innerHTML = `<article class="sample-project repair-project">
    <div class="e-trail"><a href="#registry">Marketplace</a> <span>/</span> Upstream project</div>
    <h1>${hardware.name}</h1>
    <p class="rp-lede">The I²C service stopped. Did the display program tell its supervisor? <a class="pm-link" href="#reproduce/display">See the project map →</a></p>
    <a class="source-revision" href="${upstream}/tree/${hardwareRevision}" target="_blank" rel="noopener noreferrer">
      ${I('repo',17)} <span>${hardwareRepository}</span> <code>${hardwareRevision.slice(0,7)}</code> <span>Apache-2.0</span> ${I('external',15)}
    </a>
    <div id="repair" aria-busy="true"><p>Checking the saved QNX observations…</p></div>
    <div class="rp-more">
    <section>
      <h2>How this test works</h2>
      <p>A QNX resource manager handles requests for a simulated I²C bus. The service returns byte 42. When it stops, the program’s old handle becomes invalid. A replacement returns 73.</p>
      <p>The test harness makes that second read after the program returns. It checks recovery independently of the exit code. This test says nothing about physical bus timing.</p>
      <p><a href="#registry?type=Issues&q=Raspberry+Pi">See the upstream issues and proposals</a> · <a href="https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/tree/${hardwareRevision}" target="_blank" rel="noopener noreferrer">Apache 2.0 source</a></p>
    </section>
    <section>
      <h2>Run an example</h2>
      <p>Use the <a href="/select.html#play">LCD Playground</a> to interrupt a write to a two-line display. The sample runs in your browser with WebAssembly.</p>
      <p>In the <a href="/select.html#sensor">SHT31 sensor replay</a>, the program reports success even when all three readings fail. Compare the original code with two fixes and download the regression test.</p>
    </section>
    <section>
      <h2>Review two pull requests</h2>
      <p>Seven programs share one I²C library. <a href="${upstream}/pull/13" target="_blank" rel="noopener noreferrer">PR #13 by alejandro-publius</a> returns the cleanup error. <a href="${upstream}/pull/3" target="_blank" rel="noopener noreferrer">PR #3 by Mohit242-bit</a> lets the next read succeed. Hub tested the I²C changes together locally and found four programs that still ignored the error.</p>
      <p><a href="/challenge.html#35-37">Try a code review</a> · Would you approve a patch if the number of passing tests stayed the same?</p>
      <nav class="sample-review" aria-label="Recorded QNX tests">
        <a href="${sampleReview.url}"><span>I²C patch review</span><small>896 archived observations</small></a>
        <a href="${guestRerun.url}"><span>QNX sensor rerun</span><small>7/7 passed · 4 controls matched</small></a>
        <div>${guestTarget}</div>
      </nav>
    </section>
    <section>
      <h2>Contribute a fix</h2>
      <p>Choose <b>Download repair kit</b> after checking the four callers. Another developer can choose <b>Open repair kit</b> here, review it and decide whether to keep it locally. Hub never publishes to the upstream repository.</p>
      <p>In the I²C patch review, choose <b>Open Git patch</b> from the patch menu. Hub compares your changes with recorded builds and shows which programs need a new QNX run.</p>
      <p>Choose <b>Export</b> → <b>Download review</b> to get a report with the source revision, target and test results. Send it with your patch to the maintainer.</p>
    </section>
    </div>
  </article>`;
  const root=$('#repair');
  mountRepair(root,{request,download,chooseFile,h,onRelease:head=>{catalog.sampleRelease=head;}}).catch(error=>{
    root.ariaBusy='false';
    root.textContent='Cannot verify this project. '+error.message;
  });
}
function contribute() {
  const example = pick('posix-baseline') ?? catalog.recipes[0];
  const choice = (act, icon, title, description, id = '') =>
    `<button class="result" data-act="${act}" ${id ? `data-id="${h(id)}"` : ''}>
       <span class="glyph">${I(icon,20)}</span><span><b>${h(title)}</b><small>${h(description)}</small></span>
       ${I('arrow',16)}</button>`;
  modal('Contribute to QNX Hub', `<p>Changes stay on your computer until you share them.</p>
    <div class="contribute-options">
      ${choice('list-project','repo','List a project','Choose the industry, problem and exact source revision.')}
      ${choice('open-listing','fileup','Open project listing','Review a JSON file from another developer.')}
      ${example ? choice('fork', 'branch', 'Fork ' + example.name,
        example.author + ' · v' + example.version + ' · Edit a copy of this workflow.', example.id) : ''}
      ${choice('new','plus','New workflow','Choose the checks to include in your workflow.')}
      ${choice('review-changes','branch','Review changes','Open a proposal or try an example.')}
      ${choice('import-recipe','fileup','Import workflow','Open a workflow from a JSON file.')}
    </div>
    <div class="contribute-note"><b>Propose changes</b>
      <p>Fork a workflow, edit the checks, and select <b>Propose changes</b>. Download the proposal to share it with the maintainer.</p></div>`);
}
let layout = getLocal('catalog-layout', 'list') === 'grid' ? 'grid' : 'list';
const projectFilters = ['Projects', 'Issues', 'Tests', 'Guides', 'I²C'];
const catalogFilters = ['All', 'Projects', 'Issues', 'Tests', 'Guides', 'Workflows', 'I²C', ...categories];
function syncFilters() {
  const params = new URLSearchParams();
  if (problem) params.set('problem',problem.id);
  if (filter !== 'All') params.set('type',filter);
  if (topic) params.set('topic',topic.id);
  if (report) params.set('report',report.id);
  if (compat !== 'all') params.set('target',compat);
  if (q) params.set('q',q);
  if (onlySaved) params.set('saved','1');
  const hash = (industry?.url ?? '#registry') + (params.size ? '?' + params : '');
  // Replacing the current entry lets Back return to the same filtered list.
  if (location.hash !== hash) {
    try { history.replaceState(history.state,'',hash); } catch { /* file URLs can restrict history */ }
  }
}
function registry() {
  document.title = (industry?.name || 'Marketplace') + ' · QNX Hub';
  const resetting = document.activeElement?.matches('[data-act="reset"]');
  main.innerHTML = `<section class="catalog" aria-labelledby="marketplace-title">
    <button type="button" class="directory-jump" id="jump-results">Skip to results</button>
    <div class="market-heading">
      <h1 id="marketplace-title">${industry ? `<a href="#registry">Marketplace</a> <span>/</span> ${industry.name}` : 'Marketplace'}</h1>
      ${btn('contribute', 'Contribute', 'branch')}
    </div>
    ${filters(industry,problem,filter,topic,report)}
    <div class="market-search" role="search" aria-label="Projects">
      <label class="search">${I('search', 17)}
        <input id="search" autocomplete="off" type="search" value="${h(q)}" placeholder="Search Marketplace"
          aria-label="Search Marketplace by project, author, or version" aria-keyshortcuts="/">
        <kbd aria-hidden="true">/</kbd>
      </label>
      <label class="target mobile-kind">${I('grid',16)}
        <select id="quick-kind" aria-label="Show results by type">
          ${catalogFilters.map(c=>`<option value="${c}" ${!onlySaved && c===filter?'selected':''}>${c==='All'?'All results':c==='Issues'?'Issues & PRs':c}</option>`).join('')}
          <option value="saved" ${onlySaved?'selected':''}>Saved</option>
          <option value="topics">Technologies</option>
          <option value="libraries">Check libraries</option>
        </select>${I('down', 15)}</label>
      <label class="target">${I('filter', 16)}<select id="compat" aria-label="Filter by target">
        ${Object.entries({ all: 'All targets', host: 'Host', native: 'Native QNX', qemu: 'x86_64 QEMU', browser:'Browser replay' })
          .map(([id, label]) => `<option value="${id}" ${id === compat ? 'selected' : ''}>${label}</option>`)
          .join('')}
      </select>${I('down', 15)}</label>
    </div>
    <div class="market-body">
      <div id="categories">
        <h2 id="category-title">Browse</h2>
        <div role="group" aria-labelledby="category-title">
          ${catalogFilters.map(c => `<button type="button" data-act="category" data-id="${c}">${c==='Issues'?'Issues & PRs':c}<span></span></button>`).join('')}
        </div>
        <a class="port-category" href="#topics">${I('book',16)} Technologies</a>
        <a class="port-category" href="#libraries">${I('repo',16)} Check libraries</a>
        <a class="port-category" href="#packages">${I('stack',16)} QNX packages</a>
        ${btn('only-saved', 'Saved', 'save')}
      </div>
      <div class="market-results">
        <div id="field-focus"></div>
        <div class="market-summary">
          <h2 id="listing-title" tabindex="-1" aria-live="polite" aria-atomic="true"><span id="count"></span> <span id="result-noun"></span></h2>
          ${btn('reset', 'Clear filters', '', 'plain')}
          <button type="button" id="market-view" class="icon-btn"></button>
        </div>
        <div class="market-items">
          <div id="example-projects"></div>
          <div id="cards"></div>
        </div>
      </div>
    </div>
  </section>`;
  // Filters replace the links. Resolve the first visible result at activation time.
  const jumpToResults = () => jumpTo($('#field-focus a') || $('.market-items a') || $('#listing-title'));
  $('#jump-results').onclick = jumpToResults;
  $('#search').onkeydown = event => {
    if (event.key==='Enter' && !event.isComposing) {
      event.preventDefault();
      jumpToResults();
    }
  };
  const view = $('#market-view');
  const applyLayout = () => {
    const grid = layout === 'grid';
    $('.market-items').classList.toggle('as-grid', grid);
    view.innerHTML = I(grid ? 'menu' : 'grid', 16);
    view.title = grid ? 'Switch to list view' : 'Switch to grid view';
    view.setAttribute('aria-label', view.title);
  };
  view.onclick = () => {
    layout = layout === 'list' ? 'grid' : 'list';
    applyLayout();
    put('catalog-layout', layout);
  };
  applyLayout();
  $('#quick-kind').onchange = e => {
    const choice = e.target.value;
    if (choice==='topics' || choice==='libraries') return go(choice);
    onlySaved = choice==='saved';
    filter = onlySaved ? 'All' : choice;
    report = topic = undefined;
    registry();
    $('#quick-kind').focus({preventScroll:true});
  };
  $('#industry').onchange = e => {
    industry = industries.find(item=>item.id===e.target.value);
    syncFilters();
    registry();
    $('#industry').focus({preventScroll:true});
  };
  $('#problem').onchange = e => {
    problem = problems.find(item=>item.id===e.target.value);
    showCards();
  };
  if ($('#topic')) $('#topic').onchange = e => {
    topic = subjects.find(item=>item.id===e.target.value);
    showCards();
  };
  if ($('#report')) $('#report').onchange = e => {
    report = reportTypes.find(item=>item.id===e.target.value);
    showCards();
  };
  $('#search').oninput = (e) => {
    q = e.target.value;
    showCards();
  };
  $('#compat').onchange = (e) => {
    compat = e.target.value;
    showCards();
  };
  showCards();
  if (resetting) $('#search').focus();
}

function workflowResult({ r, target, boots }) {
  const reviews = (catalog.reviews ?? []).filter(note => note.workflow === uniq(r));
  const rating = reviews.length
    ? (reviews.reduce((sum, v) => sum + v.rating, 0) / reviews.length).toFixed(1)
    : null;
  const evidence = boots.length
    ? `x86_64 QEMU · ${boots.filter(e => e.report.passed).length}/${boots.length} passed`
    : count(r.steps.length, 'probe');
  return `<article class="card market-item" data-id="${h(r.id)}" data-version="${h(r.version)}">
    ${I(nameFor(r), 18)}
    <div class="market-title">
      <h3><a href="${exchange.route(r)}">${h(r.name)}</a></h3>
      <span class="mono">v${h(r.version)}</span>
      <span class="byline">by ${exchange.owner(r.author)}</span>
      ${saved.has(r.id) ? `<span class="market-saved">${I('save', 14, true)} Saved</span>` : ''}
    </div>
    <p>${h(r.description)}</p>
    <small>Workflow · ${h(r.category)} · ${target} · ${evidence}${rating ? ' · ★ ' + h(rating) + '/5' : ''}</small>
  </article>`;
}

function showCards() {
  const terms = searchQuery(q);
  const query = terms.term;
  const intent=industryIntent(query,industry);
  // Counts describe the result of choosing each filter for this search and target.
  syncFilters();
  const preferred = industry && filter==='Issues' ? [industryReports[industry.id][0]] : industry?.start ?? [];
  const rank = x => preferred.includes(x.id) ? preferred.indexOf(x.id) : preferred.length;
  const projectsFor = value => searchProjects(value,industry).filter(p =>
    (!industry || p.fields.includes(industry)) && (!problem || p.issues.includes(problem)) &&
    (compat === 'all' || p[compat]));
  const projects = projectsFor(query);
  if (industry && !query) projects.sort((a,b)=>rank(a)-rank(b));
  const i2c = intent ? projectsFor('I²C').filter(p=>projects.includes(p)) : projectsFor('I²C ' + query);
  $('#field-focus').innerHTML = filter==='Issues' || (filter==='All' && intent?.type==='Issues') ?
    reportNote(industry || intent?.field,projects.filter(p=>!report || report.match(p))) :
    !query && !problem && compat === 'all' && filter === 'All' && !onlySaved ? spotlight(industry,projectIndex) : '';
  const matchedWorkflows = !intent ? searchWorkflows(terms) : intent.type && intent.type!=='Workflows' ? [] :
    searchWorkflows(searchQuery('')).filter(({r})=>fitsWorkflow(r,intent.field));
  const workflows = matchedWorkflows
    .filter(({ r }) => (!onlySaved || saved.has(r.id)) && fitsWorkflow(r,industry,problem))
    .filter(({ native: requiresQnx, boots }) => {
      if (compat === 'host') return !requiresQnx;
      if (compat === 'qemu') return boots.length > 0;
      // Every workflow can target QNX, including those that also run on a host.
      return compat === 'all' || compat === 'native';
    });
  const projectsForFilter = key => key === 'I²C' ? i2c
    : key === 'All' && !onlySaved ? projects : projects.filter(p => p.type===key &&
      (key!=='Guides' || !topic || p.topics?.includes(topic.name)) &&
      (key!=='Issues' || !report || report.match(p)));
  const workflowsForFilter = key => key === 'All' || key === 'Workflows' ? workflows
    : workflows.filter(({ r }) => r.category === key);
  for (const button of main.querySelectorAll('#categories [data-act="category"]')) {
    const key = button.dataset.id;
    button.setAttribute('aria-pressed', String(filter === key));
    button.querySelector('span').textContent = projectsForFilter(key).length + workflowsForFilter(key).length;
  }
  $('#categories [data-act="only-saved"]').setAttribute('aria-pressed', String(onlySaved));
  $('#quick-kind').value = onlySaved?'saved':filter;
  const examples = projectsForFilter(filter);
  const list = workflowsForFilter(filter);
  // Keep the keyboard order identical to the visual order when a query names a workflow.
  const first = list[0]?.rank > 0 ? $('#cards') : $('#example-projects');
  if (first.previousElementSibling) first.parentElement.prepend(first);
  const total = list.length + examples.length;
  $('#count').textContent = total;
  $('#result-noun').textContent = total === 1 ? 'result' : 'results';
  $('#market-view').hidden = total < 2;
  $('.market-items').classList.toggle('single', total < 2);
  $('.market-summary [data-act="reset"]').hidden = !query && !industry && !problem && filter === 'All' && !onlySaved && compat === 'all';
  $('#cards').hidden = !list.length && !!examples.length;
  const noSaved = onlySaved && !saved.size;
  $('#cards').innerHTML = list.map(workflowResult).join('') || (total ? '' :
    `<div class="market-empty"><h3>${noSaved ? 'You haven’t saved any workflows yet' : onlySaved ? 'No saved workflows match your search' : 'No results found'}</h3>
       <p>${noSaved ? 'Open a workflow and select Save to find it here.' : compat!=='all' ?
         'Target filters show Hub tests and workflows. Select All targets to include outside projects, issues and guides.' :
         'Try a different search or clear your filters.'}</p>
     </div>`);
  $('#example-projects').hidden = !examples.length;
  $('#example-projects').innerHTML = examples.map(({ url, name, description, label, library, state, source, preview }) =>
    `<a class="market-item" href="${h(url)}" aria-label="${h(name)}">
      ${I(state?'info':source?'book':'repo', 18)}<h3>${h(name)}</h3>
      <p>${h(description)}</p>
      ${url===hardware.url && catalog.sampleRelease ? `<small class="rp-result">Local v${catalog.sampleRelease.count} · ${catalog.sampleRelease.sources.at(-1).slice(0,12)} · QNX 8 x86_64</small>`:''}
      ${url===hardware.url && catalog.sampleError ? `<small>${h(catalog.sampleError)}</small>`:''}
      <small>${preview?'This tab only':library ? 'Library test' : url === hardware.url ? 'Upstream project' : source ? (state?'Upstream':'Reference') : 'Hub test'} · ${h(label)}</small>
    </a>`).join('');
}
function stepList(r, showMetric = false) {
  return r.steps
    .map(
      (id, i) =>
        `<div class="step-line"><span class="mono num">0${i + 1}</span><div><b>${h(step(id).name)}</b>${step(id).native ? ' <span class="tag">QNX</span>' : ''}<p>${h(step(id).description)}</p></div><span class="mono">${r.budgetNs[id] ? (showMetric ? 'p99 ≤ ' : '≤ ') + ns(r.budgetNs[id]) : 'No limit'}</span></div>`,
    )
    .join('');
}
function details(r, reviewsOnly = false) {
  live = r;
  const reviews = (catalog.reviews ?? []).filter((note) => note.workflow === uniq(r));
  rating = 0;
  const versions = catalog.versions[r.id] ?? [r];
  const form = `${reviews.map((note) => `<div class="review"><b>@${h(note.reviewer)} · ${note.rating}/5</b><p>${h(note.text)}</p></div>`).join('')}
 <p class="tiny">Reviews stay in this checkout. Export your review to share it. QNX Hub doesn’t verify reviewer names.</p>
 <label class="field">Username<input id="reviewer" maxlength="39" placeholder="your-username" value="${h(getLocal('reviewer', ''))}"></label>
 <div id="rating" class="row"></div><label class="field">Review<textarea id="notes" maxlength="600" placeholder="What did you test and what happened?"></textarea></label>
 <div class="row">${btn('review', 'Save locally', 'check')}${btn('share-review', 'Export review', 'download')}</div>`;
  if (reviewsOnly) {
    modal('Reviews for ' + r.name + ' v' + r.version, form);
  } else {
    modal(r.name,
    `<div class="row spread"><div class="row">${glyph(r)}<div><b>${h(r.author)}</b><p class="tiny">${h(r.id)} · ${h(r.category)}</p></div></div>
 <select id="version" aria-label="Version">${versions.map((v) => `<option ${v.version === r.version ? 'selected' : ''} value="${v.version}">v${v.version}</option>`).join('')}</select></div>
 <p>${h(r.description)}</p><div class="row meta-info">${badge(r)}<span>${r.samples} samples per probe</span></div>
 <div class="section-label">Run order <span>p99 limit</span></div>${stepList(r)}
 <div class="row wrap btns">${btn('install', 'Install workflow', 'download', 'blue')}${isNative(r) ? '' : btn('run', 'Run on host', 'play')}${btn('fork', 'Fork', 'branch')}${btn('json', 'Workflow file', 'file')}</div>
 <details><summary>Reviews for v${r.version} (${reviews.length})</summary>
 ${form}</details>`);
    $('#version').onchange = (e) => details(versions.find((v) => v.version === e.target.value));
  }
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
 <div class="section-label">Host requirements</div>${[
   ['C compiler', e.compiler],
   ['Bash', e.bash],
 ]
   .map(([k, v]) => status(k, v))
   .join('')}
 <div class="section-label">QNX runner requirements</div>${[
   ['qcc on PATH', e.qcc],
   ['QNX_HOST and QNX_TARGET', e.sdp],
   ['QNXHUB_SSH', e.sshAlias],
 ]
   .map(([k, v]) => status(k, v))
   .join('')}
 <p>QNX Hub checks local tools and environment variables only. It doesn’t connect over SSH. Set up a separate runner for QNX workflows.</p>
 <a class="link" href="#codelab" data-act="lab">Set up a QNX runner</a>`,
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
  main.innerHTML = `<div class="page-title"><div><div class="kicker">Developer tools</div><h1>Workflow builder</h1><p>Choose the probes to run and set their timing limits.</p></div>
 <div class="row">${btn('import-recipe', 'Import workflow', 'fileup')}${btn('publish', 'Publish locally', 'plus', 'blue')}</div></div>
 ${parent ? `<aside class="fork-source">${I('branch',18)}<span>Forked from <b>${h(parent.author)} / ${h(parent.name)}</b> · v${h(parent.version)}<br>Changes to your fork won’t affect the original workflow.</span>
   <a href="${exchange.route(parent)}">View original</a>
   ${pick(parent.id).version === parent.version ? btn('propose','Propose changes','branch','blue') : '<a href="'+exchange.route(pick(parent.id))+'">View the latest release to propose changes</a>'}</aside>` : ''}
 <div class="build-grid">
 <section class="block"><h2>Workflow details</h2>
 <div class="form-grid">
 ${[
   ['name', 'Workflow name', 80],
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
 <h2 class="spacer">Probes</h2><p class="tiny">Select a probe to add or remove it. Probes labeled QNX require QNX 8.</p>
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
 <p class="tiny">A run fails if a probe’s p99 exceeds its limit. Leave it blank to skip the timing limit.</p>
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
 <div class="row btns wrap">${btn('install', 'Install workflow', 'download', 'blue')}${!isNative(draft) ? btn('run', 'Run on host', 'play') : ''}${btn('json', 'Export workflow', 'file')}</div>
 <p class="tiny">Publish locally to add this version to your checkout. To share it, export the workflow or open a pull request.</p></section>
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

function timings(steps, start) {
  showTimings(dlg.querySelector('.probe-timing'),steps,{
    start, name:id=>h(step(id).name), save:jsonFile,
    draft(recipe) {
      draft = recipe;
      dlg.close();
      go('builder');
    }
  });
}
async function openComparison([file]) {
  const review = checkComparison(await readJSON(file));
  modal('Saved probe comparison', `<p>Checked against both QNX recordings. Probes in this set are
    ${review.steps.map(id=>h(step(id).name)).join(' + ')}.</p><section class="probe-timing"></section>`,true);
  timings(review.steps, review);
}
function matchView(result) {
  match = result;
  const matches = result?.matches ?? [];
  modal(
    'Find matching workflows',
    `${!result?'<p>Choose C or C++ files to find tests and libraries. See ten QNX runs for the suggested probes. Your code stays in this tab.</p>':''}
 <div class="dropzone${result?' compact':''}" id="drop"><div class="row wrap">${btn('select-code', 'Choose files', 'folder', result ? '' : 'blue')}${btn('example', 'Try mailbox.c', 'play')}${btn('relay-source', 'Try relay.c', 'genome')}</div>
 ${!result?'<p class="tiny">Or drop up to 100 files here. Each file can be up to 1 MiB, with a total limit of 4 MiB.</p>':''}</div>
 ${!result?`<p class="tiny">Hub skips comments and can’t expand macros.</p>${btn('open-timing','Open a saved comparison','folder')}`:''}
 ${
   result
     ? `<div class="section-label">${count(result.files, 'file')} scanned<span>${count(matches.length, 'workflow')}</span></div>
 ${result.libraries?.length ? libraries.matchLinks(result.libraries) : ''}
 ${
   result.hits.length
     ? `<div class="direct"><div><b>Suggested probes</b><p class="tiny">${composeMatch(result)
         .steps.map((id) => h(step(id).name))
         .join(' + ')}</p></div>${btn('compose', 'Create workflow', 'builder', 'blue')}</div>
       <section class="probe-timing"></section>`
     : ''
 }
 ${
   matches
     .slice(0, 5)
     .map(
       (m) =>
         `<button class="result" data-id="${m.id}" data-act="details">${glyph(pick(m.id))}<span><b>${h(pick(m.id).name)}</b><small>${m.steps.map((i) => h(step(i).name)).join(' · ')}</small></span><span class="score">${m.score}% match</span>${I('arrow')}</button>`,
     )
     .join('') || (result.libraries?.length ? '' : '<p>No matching workflows found. Choose another file or try mailbox.c.</p>')
 }
 ${matches.length ? '<p class="tiny">The score compares the suggested probes with each workflow’s probes. A run checks the system without running your application.</p>' : ''}
 ${result.hits.length ? `<details open><summary>Detected APIs</summary>${result.hits.map((hit) => `<div class="row spread code-hit"><code>${h(hit.api)}</code><span>${h(hit.path)} · line ${hit.line}</span></div>`).join('')}</details>` : ''}`
     : ''
 }`,
  );
  dlg.classList.toggle('wide', Boolean(result?.hits.length));
  if (result?.hits.length) timings(composeMatch(result).steps);
  for (const link of dlg.querySelectorAll('.port-hit')) link.onclick = () => {
    dlg.close();
    if (link.hash === location.hash) main.focus();
  };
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
    throw new Error('Choose up to 100 files. Each file can be up to 1 MiB, with a total limit of 4 MiB.');
  const data = await Promise.all(files.map(async (f) => ({ path: f.name, text: await f.text() })));
  matchView({ ...matchSources(data, catalog.recipes), libraries: matchPorts(data) });
}
async function readJSON(f) {
  if (f.size > 32768) throw new Error('Choose a JSON file no larger than 32 KiB.');
  try {
    return JSON.parse(await f.text());
  } catch {
    throw new Error('Couldn’t read this file. Check the JSON syntax or choose another file.');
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
async function bundleView(r, target, returnTo) {
  const id = ++compileId;
  const t = target || 'x86_64';
  const bundle = await request('bundle', { recipe: r, target: t });
  if (id !== compileId) return;
  currentTarget = t;
  plan = bundle;
  live = r;
  const parent = forkSources.get(r);
  let reportHint = '';
  if (returnTo) {
    reportHint = `After the run, reopen <b>${h(returnTo)}</b> in this tab and select <b>Attach report</b> for <code>${h(uniq(r))}</code>.`;
  } else if (parent) {
    reportHint = 'This kit tests your fork. Export the workflow and import it with the report in <b>Workflow runs</b>. ' +
      (pick(parent.id).version === parent.version
        ? 'To test a proposal, get a separate kit from <b>Propose changes</b>.'
        : 'To propose changes, fork the latest release.');
  }
  modal(
    'Install workflow',
    `<div class="row spread"><div class="row">${glyph(r)}<div><h3>${h(r.name)}</h3><span class="tiny">${h(uniq(r))}</span></div></div>${badge(r)}</div>
 <label class="field">Target<select id="target">${Object.entries(targets)
   .filter(([k]) => k !== 'host' || !isNative(r))
   .map(([k, v]) => `<option value="${k}" ${t === k ? 'selected' : ''}>${v}</option>`)
   .join('')}</select></label>
 <p class="hint">${t === 'host' ? 'Run this workflow manually on Ubuntu with GitHub Actions. Results apply only to the host.' : `Run this workflow manually from the default branch. On a self-hosted Linux runner with QNX SDP 8, set QNXHUB_SSH to the SSH alias of a running ${t} QNX guest or board. <a href="#codelab" data-act="lab">Set up a runner</a>`}</p>
 ${reportHint && `<p class="tiny">${reportHint}</p>`}
 <div class="row wrap btns">${btn('zip', 'Download ZIP', 'download', 'blue')}${window.showDirectoryPicker ? btn('folder', 'Install to folder', 'folder') : ''}${btn('copy', 'Copy YAML', 'copy')}</div>
 <p class="tiny" id="installed">Review all ${Object.keys(bundle.files).length} files and add .github and .qnxhub to the root of your repository. Commit both directories together. The workflow needs the runtime in .qnxhub.</p>
 <div class="digest">SHA-256 &nbsp; <code>${bundle.digest}</code></div>
 <details><summary>Files to install</summary>${Object.keys(bundle.files)
   .map((p) => `<p class="tiny mono">${h(p)}</p>`)
   .join('')}</details>
 <details open><summary>GitHub Actions workflow</summary><pre>${h(bundle.workflow)}</pre></details>
 <details><summary>Verify the installation</summary><p>Save the SHA-256 digest separately. From the repository root, check the installed files against it.</p><pre>node .qnxhub/run.mjs --verify ${bundle.digest}</pre><p>Then run <code>node .qnxhub/run.mjs</code> on your prepared runner.</p></details>`,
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
      await bundleView(r, select.value, returnTo);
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
    'Running workflow on host',
    `<p class="row"><span class="spinner"></span>Building and running ${h(r.name)} on ${h(catalog.env.platform)}…</p>`,
  );
  try {
    const record = await request('run', { recipe: r });
    runs = await request('history');
    exchange.updateRuns();
    if (current === 'runs') historyPage();
    if (runId === compileId && dlg.open) reportView(record);
    else notify('Run complete. View the report in Workflow runs.');
  } catch (e) {
    if (runId === compileId && dlg.open) modal('Couldn’t run workflow on host', '<p>' + h(e.message) + '</p>');
    else fail(e);
  }
}

function historyPage() {
  main.innerHTML = `<div class="page-title"><div><div class="kicker">Developer tools</div><h1>Workflow runs</h1><p>Compare your last 100 reports. For a custom workflow, import the workflow file and report together.</p></div><div class="row">${btn('import-run', 'Import report', 'fileup')}${btn('run', 'Run baseline', 'play', 'blue', 'data-id="posix-baseline"')}</div></div>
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
 ${glyph(r)}<span><b>${h(r.name)}</b><small>v${h(r.version)} · ${h(x.system)} ${h(x.arch)} · ${source === 'preview' ? 'Local host' : 'Imported · ' + h(x.target)}</small></span>
 <span class="run-date">${h(new Date(x.createdAt).toLocaleString())}</span><strong class="${x.passed ? 'good' : 'bad'}">${x.passed ? 'Passed' : 'Failed'}</strong>${I('arrow')}</button>`,
         )
         .join('')
     : `<div class="empty">${I('activity', 30)}<h2>No workflow runs yet</h2><p>Run the POSIX baseline on your host or import a report from your runner.</p></div>`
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
    x.passed ? 'Checks passed' : 'Checks failed',
    `<div class="row spread"><div><h3>${h(r.name)} <span class="v">v${h(x.version)}</span></h3><p class="tiny">${h(x.system)} ${h(x.arch)} · ${x.samples} samples per probe</p></div><span class="status ${x.passed ? 'good' : 'bad'}">${x.passed ? 'Pass' : 'Fail'}</span></div>
 <p class="hint">${x.target === 'host' ? 'Results apply only to the host. Run the workflow on QNX to check your target.' : ''} ${record.source === 'import' ? 'QNX Hub checked the imported report against the bundle digest and timing limits. It can’t verify the runner’s identity.' : ''}</p>
 <div class="scroll"><table><thead><tr><th>Probe</th><th>p50</th><th>p99</th><th>Max</th><th>p99 limit</th><th>Result</th></tr></thead>
 <tbody>${x.results.map((y) => `<tr><td>${h(step(y.id).name)}</td><td>${ns(y.p50_ns)}</td><td>${ns(y.p99_ns)}</td><td>${ns(y.max_ns)}</td><td>${ns(y.budgetNs)}</td><td class="${y.passed ? 'good' : 'bad'}">${y.passed ? 'Pass' : y.status === 'fail' ? 'Incorrect' : 'Over limit'}</td></tr>`).join('')}</tbody></table></div>
 <p class="tiny">p99 is the 99th percentile. A reading of zero can reflect the clock’s resolution. Timings can vary between runs.</p>
 <div class="digest">SHA-256 &nbsp;<code>${h(x.digest)}</code></div>
 ${compatible.length ? `<label class="field">Compare with<select id="baseline"><option value="">Choose a matching run</option>${compatible.map(({ key, report: t }) => `<option value="${h(key)}">v${h(t.version)} · ${h(new Date(t.createdAt).toLocaleString())} · ${t.passed ? 'Pass' : 'Fail'}</option>`).join('')}</select></label><div id="diff"></div>` : '<p class="tiny">To compare runs, repeat this workflow on the same system with the same probes and sample count.</p>'}
 <div class="row btns wrap">${btn('report-json', 'Download report', 'download', 'blue')}${x.target === 'host' ? btn('run', 'Re-run workflow', 'play') : ''}${btn('install', 'Install workflow', 'folder') + btn('json', 'Workflow file', 'file')}</div>`,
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
 <h1>Check message timing on QNX</h1><p class="lead">Measure your host’s performance, then check the message and pulse APIs that mailbox.c uses on QNX 8.</p>
 <div class="lab-switch row spread wrap"><div><b>Genome Lab</b><p class="tiny">Find 16 missing regions and test whether retries meet the deadline.</p></div>${btn('g-tour', 'Open guide', 'genome')}</div>
 <div class="block"><div class="lab-step"><span>1</span><div><h2>Measure the POSIX baseline</h2>
 <p>The host C compiler builds four probes. Each probe collects 500 samples. Compare the median (p50) with p99, the time at or below which 99% of samples finished. Run the baseline twice. Open Workflow runs to compare the reports.</p>
 ${btn('run', 'Run baseline', 'play', 'blue', 'data-id="posix-baseline"')}</div></div>
 <div class="lab-step"><span>2</span><div><h2>Test a timing limit</h2><p>Try a 1 ns limit for the pipe probe. A correct transfer can still exceed the limit. Compare p99 with the limit in the report, then try 2 ms. Use measurements from your target to set your own limits.</p>
 <div class="row wrap">${btn('drill', 'Try 1 ns limit', 'activity')}${btn('run', 'Try 2 ms limit', 'play', '', 'data-id="pipe-check"')}</div></div></div>
 <div class="lab-step"><span>3</span><div><h2>Find probes for mailbox.c</h2><p>Scan mailbox.c for calls to <code>MsgSend</code> and <code>MsgSendPulse</code>. The QNX mailbox workflow tests both API families without running the sample application.</p>
 <div class="row wrap">${btn('example', 'Match mailbox.c', 'match')}<a class="link" href="/mailbox.c" download>Download mailbox.c</a></div></div></div>
 <div class="lab-step"><span>4</span><div><h2>Set up the QNX runner</h2><p>Match the target to your QEMU guest or board. Choose x86_64 for x86-64 or aarch64le for ARM64. Save the bundle digest separately. On a Linux runner with Node.js 22.14 or later and an activated QNX SDP 8 installation, unpack .github and .qnxhub into a clean project. Boot the matching QNX 8 target, set up SSH key access and verify its host key.</p>
 ${btn('install', 'Install QNX mailbox', 'download', 'blue', 'data-id="mailbox-pair"')}
 <pre>source ~/qnx800/qnxsdp-env.sh
export QNXHUB_SSH=my-qnx-guest
ssh "$QNXHUB_SSH" 'uname -s -r -p'
node .qnxhub/run.mjs --verify
node .qnxhub/run.mjs &gt; qnx-hub-report.json</pre>
 <p>Replace <code>my-qnx-guest</code> with your SSH alias. Check the OS, release and CPU. Compare the printed digest with the one you saved. For CI, review and commit the files, set up an isolated runner and start the workflow manually from the default branch.</p></div></div>
 <div class="lab-step"><span>5</span><div><h2>Review the report</h2><p>Import qnx-hub-report.json. QNX Hub recalculates the bundle digest and checks the timing limits. It can’t verify the runner’s identity. Compare runs from the same environment. Fork QNX mailbox, set a limit based on your results and export the revised workflow.</p>
 <div class="row wrap">${btn('import-run', 'Import report', 'fileup')}${btn('fork', 'Fork QNX mailbox', 'branch', '', 'data-id="mailbox-pair"')}</div></div></div></div>
 <p>For command-line instructions and SSH setup, see <code>docs/codelab.md</code> and <code>docs/runner.md</code> in your checkout.</p></section>`;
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
    case 'list-project':
      return listings.create(industry,problem);
    case 'open-listing':
      return listings.open();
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
      if ($('#cards')) showCards();
      else exchange.updateSave(el);
      return;
    case 'category': {
      const changingControls = ['Guides','Issues'].some(id=>id===filter || id===el.dataset.id);
      filter = el.dataset.id;
      if (projectFilters.includes(filter)) onlySaved = false;
      if (changingControls) {
        report = topic = undefined;
        registry();
        $('#categories [data-id="'+filter+'"]').focus({preventScroll:true});
      } else showCards();
      return;
    }
    case 'only-saved':
      if (projectFilters.includes(filter)) filter = 'All';
      onlySaved = !onlySaved;
      report = topic = undefined;
      registry();
      $('#categories [data-act="only-saved"]').focus({preventScroll:true});
      return;
    case 'reset':
      clearFilters();
      registry();
      return;
    case 'details':
      return details(r, el.hasAttribute('data-reviews'));
    case 'match':
      return matchView();
    case 'open-timing':
      return chooseFile('.json', openComparison);
    case 'compose':
      draft = composeMatch(match);
      dlg.close();
      return go('builder');
    case 'relay-source': {
      const res = await fetch('/genome/relay.c');
      if (!res.ok) throw new Error('Couldn’t load relay.c. Try again or choose a local file.');
      return matchView(
        matchSources([{ path: 'genome/relay.c', text: await res.text() }], catalog.recipes),
      );
    }
    case 'example': {
      const res = await fetch('/mailbox.c');
      if (!res.ok) throw new Error('Couldn’t load mailbox.c. Try again or choose a local file.');
      return matchView(matchSources([{ path: 'mailbox.c', text: await res.text() }], catalog.recipes));
    }
    case 'select-code':
      return chooseFile('.c,.h,.cc,.cpp,.hpp,.hh,.cxx,.hxx', scanFiles, true);
    case 'rate':
      rating = Number(el.dataset.n);
      drawRating();
      $('#rating [aria-pressed="true"]')?.focus({ preventScroll: true });
      return;
    case 'review':
    case 'share-review': {
      if (!rating) throw new Error('Choose a rating from 1 to 5 stars.');
      const review = {
        workflow: uniq(live),
        reviewer: $('#reviewer').value.trim(),
        rating,
        text: $('#notes').value.trim(),
      };
      if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(review.reviewer) || !review.text)
        throw new Error('Enter a review and a username. Use lowercase letters, numbers and single hyphens between words.');
      if (act === 'share-review') return jsonFile(review.reviewer + '.json', review);
      await request('review', { review });
      put('reviewer', review.reviewer);
      await refresh();
      dlg.close();
      if (current === 'registry') { if ($('#cards')) showCards(); else render(); }
      return notify('Saved your review as ' + review.reviewer + '.json in this checkout.');
    }
    case 'publish': {
      const published = await request('publish', { recipe: draft });
      await refresh();
      dlg.close();
      clearFilters();
      go('registry');
      notify('Published ' + uniq(published) + ' locally.');
      return;
    }
    case 'import-recipe':
      return chooseFile('.json', async ([f]) => {
        draft = await request('validate', { recipe: await readJSON(f) });
        dlg.close();
        go('builder');
        notify('Workflow imported. Review the details before you continue.');
      });
    case 'import-run':
      return chooseFile(
        '.json',
        async (files) => {
          if (files.length > 2) throw new Error('Choose one report. You can also select its workflow file.');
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
          exchange.updateRuns();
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
          'Installed ' + count + ' files in ' + name + '. Review and commit the files in .github and .qnxhub.';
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
    $('#search') &&
    !e.metaKey &&
    !e.ctrlKey &&
    !e.altKey &&
    !e.target.matches?.('input,textarea,select,[contenteditable]')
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
  if (main.querySelector('#port-review')?.dataset.caseHash === location.hash) return;
  render();
  if (!document.querySelector('dialog[open]')) main.focus({ preventScroll: true });
});
try {
  await refresh();
  render();
} catch (e) {
  main.innerHTML = `<div class="empty"><h2>Couldn’t load QNX Hub</h2><p>${h(e.message)}</p></div>`;
}

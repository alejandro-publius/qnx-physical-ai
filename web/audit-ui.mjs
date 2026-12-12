import { auditProject, compareAudits, acceptsAuditPath, validAuditPath, ignoredAuditDirectory, AUDIT_LIMITS } from './audit.mjs';
import { devices,deviceIds } from './studio-sources.mjs';
import { icon } from './icons.mjs';
import { openSourceZip } from './source-zip.mjs';

const sessions = new WeakMap();
const sides = ['before', 'after'];
const labels = { before: 'Before', after: 'After', review: 'Review', verify: 'Verify', info: 'Info' };
const h = value => String(value).replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const count = (n, noun) => n + ' ' + noun + (n === 1 ? '' : 's');
const locationOf = item => `<code>${h(item.path)}:${item.line}</code>`;

// Exercise the same rules and diff as a real import, including a shared clock probe.
function example() {
  const revision = (name, packages, events) => ({
    name,
    report: auditProject([
      { path: 'CMakeLists.txt', text: `cmake_minimum_required(VERSION 3.20)
project(telemetry C)
${packages}
add_library(telemetry src/events.c src/time.c)` },
      { path: 'src/events.c', text: events },
      { path: 'src/time.c', text: `#include <time.h>
int timestamp(struct timespec *out) {
    return clock_gettime(CLOCK_MONOTONIC, out);
}` },
    ]),
  });
  return {
    demo: true,
    before: revision('Telemetry v1', `find_package(OpenSSL 1.1 REQUIRED)
find_package(CURL REQUIRED)`, `#include <sys/epoll.h>
int open_queue(void) {
    return epoll_create1(EPOLL_CLOEXEC);
}`),
    after: revision('Telemetry v2', `find_package(OpenSSL 3.0 REQUIRED)
find_package(ZLIB REQUIRED)
add_compile_options(-march=native)`, `#ifdef __QNX__
#include <sys/neutrino.h>
int next_event(int channel, int *value) {
    return MsgReceive(channel, value, sizeof *value, 0);
}
#endif`),
  };
}

// Capture entries during drop. Browsers revoke access to the transfer after that event.
function fromDrop(transfer) {
  const files = Array.from(transfer.files);
  const entries = Array.from(transfer.items || [])
    .filter(item => item.kind === 'file')
    .map(item => item.webkitGetAsEntry?.());
  if (entries.some(Boolean) && !entries.every(Boolean))
    throw Error('Some items were unreadable. Choose a project folder or select the files again.');
  return entries.length && entries.every(Boolean) ? { entries } : { files };
}

async function* walk(directory, prefix, active, checkCount, depth = 0) {
  if (depth > 32) throw Error('Over 32 directory levels. Select a smaller folder.');
  const reader = directory.createReader();
  // A single readEntries call can return only the first 100 items in Chromium.
  while (active()) {
    const batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
    if (!batch.length) return;
    for (const entry of batch) {
      checkCount();
      if (!active()) return;
      const path = prefix + entry.name;
      if (entry.isDirectory) {
        if (ignoredAuditDirectory(entry.name)) continue;
        if (!validAuditPath(path)) throw Error('Invalid project path. Choose a smaller folder.');
        yield* walk(entry, path + '/', active, checkCount, depth + 1);
      } else if (entry.isFile) yield { entry, path };
    }
  }
}

async function* selected({ files, entries }, active) {
  let count = 0;
  function checkCount() {
    if (++count > 20000) throw Error('Over 20,000 items. Choose a smaller folder.');
  }
  if (files) {
    for (const file of files) {
      checkCount();
      // Folder inputs include the root. Exclude it so different checkout names compare cleanly.
      const path = file.webkitRelativePath?.replace(/^[^/]+\//, '') || file.name;
      yield { file, path };
    }
  } else {
    for (const entry of entries) {
      checkCount();
      if (entry.isDirectory) yield* walk(entry, entries.length === 1 ? '' : entry.name + '/', active, checkCount);
      else yield { entry, path: entry.name };
    }
  }
}

const fileFromEntry = entry => new Promise((resolve, reject) => entry.file(resolve, reject));

// Folder, file and ZIP imports share project-relative paths and scan budgets.
export async function readAuditSelection(input, active = () => true) {
  const { files, entries } = input;
  if (!active()) return;
  const directory = files?.[0]?.webkitRelativePath?.split('/')[0] ||
    (entries?.length === 1 && entries[0].isDirectory ? entries[0].name : '');
  const items = files || entries;
  const archive = !directory && items.some(item => !item.isDirectory && /\.zip$/i.test(item.name));
  if (archive && items.length !== 1) throw Error('Choose one ZIP per revision, without loose files or folders.');
  const selection = archive
    ? await openSourceZip(files ? files[0] : await fileFromEntry(entries[0]), active)
    : selected(input, active);
  if (!active()) return;
  const candidates = new Map();
  for await (const item of selection) {
    if (!active()) return;
    const path = item.path.replaceAll('\\', '/');
    if (!validAuditPath(path)) throw Error('Invalid project path. Select files with shorter, plain names.');
    if (!acceptsAuditPath(path)) continue;
    if (candidates.has(path)) throw Error('Duplicate path ' + path + '. Select a folder to keep subdirectories.');
    candidates.set(path, item);
  }
  if (!active()) return;
  if (!candidates.size) throw Error('Choose a ZIP, folder or files containing C/C++ code or a supported build manifest.');

  const decoder = new TextDecoder('utf-8', { fatal: true });
  const sources = [], skipped = [];
  let remaining = AUDIT_LIMITS.totalBytes;
  for (const path of [...candidates.keys()].sort()) {
    if (!active()) return;
    const skip = reason => skipped.push({ path, reason });
    if (sources.length >= AUDIT_LIMITS.files) {
      skip('Over ' + AUDIT_LIMITS.files + ' files');
      continue;
    }
    const item = candidates.get(path);
    let bytes;
    try {
      const file = archive ? item : item.file || await fileFromEntry(item.entry);
      if (file.size > AUDIT_LIMITS.fileBytes) {
        skip('Over 1 MiB');
        continue;
      }
      if (file.size > remaining) {
        skip('Project over 8 MiB');
        continue;
      }
      bytes = archive ? await item.read() : new Uint8Array(await file.arrayBuffer());
      if (!active()) return;
    } catch (e) {
      if (archive) throw e;
      skip('Unreadable file');
      continue;
    }
    if (bytes.includes(0)) {
      skip('Binary file');
      continue;
    }
    try {
      sources.push({ path, text: decoder.decode(bytes) });
      remaining -= bytes.length;
    } catch {
      skip('Invalid UTF-8');
    }
  }
  if (!active()) return;
  if (!sources.length) throw Error(skipped[0].path + ' — ' + skipped[0].reason + '. Select readable source or build files.');
  const report = auditProject(sources);
  report.skipped.push(...skipped);
  report.summary.skipped = report.skipped.length;
  const name = archive ? items[0].name : directory || (sources.length === 1 ? sources[0].path : 'Selected files');
  return { name, report };
}

function download(name, data) {
  const link = document.createElement('a');
  const body = new Blob([JSON.stringify(data, null, 2) + '\n'], { type: 'application/json' });
  link.href = URL.createObjectURL(body);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

function chooser(side) {
  const id = 'audit-' + side;
  const options = [
    ['folder', 'Folder', 'folder', 'webkitdirectory multiple'],
    ['files', 'Files', 'file', 'multiple'],
    ['zip', 'ZIP', 'stack', 'accept=".zip,application/zip"'],
  ];
  return `<section id="${id}-drop" class="au-drop" aria-labelledby="${id}-label">
    <div class="au-project">
      <h3 id="${id}-label">${labels[side]}</h3>
      <strong id="${id}-name"></strong>
      <span id="${id}-summary"></span>
    </div>
    <div class="au-choose">
      ${options.map(([kind, title, shape, attributes]) => `
        <button type="button" data-pick="${id}-${kind}" aria-label="${title} for ${labels[side]}">
          ${icon(shape, 15)}${title}
        </button>
        <input type="file" id="${id}-${kind}" ${attributes} hidden>`).join('')}
    </div>
  </section>`;
}

function summary(report, delta, side, demo, project) {
  const { review, verify, info } = report.summary;
  const title = demo ? 'Demo revisions' : project ? 'Project revisions' : delta ? 'Local revisions' : labels[side] + ' revision';
  return `<span class="au-context">${icon('branch', 16)}${title}</span>
    <h2 id="audit-heading">${count(report.findings.length, 'finding')}${delta ? ' in After' : ''}</h2>
    <p>${review} to review · ${verify} to verify · ${info} info</p>
    ${delta ? `<div class="au-delta"><span>${delta.added.length} added</span><span>${delta.removed.length} removed</span><span>${delta.retained} kept</span></div>`
      : '<p>Add the other revision to see changes.</p>'}`;
}

function renderFinding(item, state, canOpenDevice) {
  const device=canOpenDevice && deviceIds.find(id=>devices[id].source===item.path && devices[id].header===item.label);
  return `<li class="au-finding">
    <div class="au-source">
      <span class="au-badge au-${h(item.priority)}">${labels[item.priority]}</span>
      <h3>${h(item.label)}</h3>
      ${state ? `<span class="au-${state.toLowerCase()}">${state}</span>` : ''}
    </div>
    <div class="au-path">${locationOf(item)}<span>${h(item.category)}${item.conditional ? ' · Conditional' : ''}</span></div>
    <p>${h(item.detail)}</p>
    <p class="au-action">${icon('arrow', 16)}<span>${h(item.action)}</span></p>
    ${device?`<button type="button" class="au-device" data-device-example="${device}">${icon('chip', 16)}Open pinned ${devices[device].name.toLowerCase()} example</button>`:''}
  </li>`;
}

function dependencies(report, delta) {
  const changes = delta?.dependencies;
  const rows = [];
  const version = dep => h(dep.version || 'Version unknown');
  function entry(dep, status, previous) {
    rows.push(`<li>
      <div class="au-source"><strong>${h(dep.name)}</strong>
        ${status ? `<span class="au-${status.toLowerCase()}">${status}</span>` : ''}</div>
      <div class="au-version">${previous ? version(previous) + ' → ' : ''}${version(dep)}</div>
      ${previous && locationOf(previous) !== locationOf(dep) ? `<div class="au-path">Before ${locationOf(previous)}</div>` : ''}
      <div class="au-path">${locationOf(dep)}<span>${h(dep.source)}${dep.conditional ? ' · Conditional' : ''}</span></div>
    </li>`);
  }
  if (changes) {
    const touched = new Set();
    for (const { before, after } of changes.changed) {
      touched.add(after);
      entry(after, 'Changed', before);
    }
    for (const dep of changes.added) {
      touched.add(dep);
      entry(dep, 'Added');
    }
    for (const dep of changes.removed) entry(dep, 'Removed');
    for (const dep of report.dependencies) if (!touched.has(dep)) entry(dep, 'Kept');
  } else {
    for (const dep of report.dependencies) entry(dep, '');
  }
  return `<h2>Dependencies</h2>
    <p>Declared requirements only. Installed versions may differ.</p>
    ${changes ? `<p>${changes.changed.length} changed · ${changes.added.length} added · ${changes.removed.length} removed</p>` : ''}
    ${rows.length ? `<ul class="au-list" aria-label="Dependency declarations" tabindex="0">${rows.join('')}</ul>`
      : '<p>No declared requirements detected in the selected manifests.</p>'}`;
}

function probes(report, side, hasBuilder) {
  const { recipe, probes } = report;
  if (!recipe) return '<h2>Suggested probes</h2><p>No supported API calls detected in ' + labels[side] + '.</p>';
  return `<h2>Suggested probes</h2>
    <p>Matched ${count(report.summary.probeFiles, 'file')} in ${labels[side]}. Each probe shows one example
      and measures that operation independently of your application.</p>
    <ul>${recipe.steps.map(step => {
      const hit = probes.find(item => item.step === step);
      return `<li><div class="au-source">${icon(step, 16)}<strong>${h(step)}</strong><code>${h(hit.api)}</code>
        <span class="au-kept">${count(report.summary.probeFilesByStep[step], 'file')}</span></div>
        <div class="au-path">${locationOf(hit)}${hit.conditional ? ' · Conditional' : ''}</div></li>`;
    }).join('')}</ul>
    <div class="row wrap">
      ${hasBuilder ? `<button type="button" class="blue" id="audit-builder">${icon('builder', 16)}Open in Builder</button>` : ''}
      <button type="button" id="audit-recipe" class="${hasBuilder ? '' : 'blue'}">${icon('download', 16)}Export recipe</button>
    </div>
    ${hasBuilder ? '' : '<p>Import the recipe in the local Hub’s Builder to run these checks.</p>'}`;
}

function warnings(session, delta) {
  const issues = sides.flatMap(side => {
    const report = session[side]?.report;
    if (!report) return [];
    const messages = report.skipped.slice(0, 20).map(item => `${labels[side]} · ${item.path} — ${item.reason}`);
    if (report.skipped.length > 20) messages.push(labels[side] + ' · Export JSON for all ' + report.skipped.length + ' skipped files.');
    if (report.summary.truncated) messages.push(labels[side] + ' reached the report limit.');
    return messages;
  });
  if (!issues.length && !delta?.incomplete) return '';
  return `<details class="au-warning"><summary>Partial scan · Review skipped files and limits before drawing conclusions</summary>
    <ul>${issues.map(issue => `<li>${h(issue)}</li>`).join('')}</ul></details>`;
}

export function mountAudit({ main, openBuilder, openDevice, offline, project, useProject = false }) {
  const root = document.createElement('div');
  root.id = 'audit-view';
  const $ = selector => root.querySelector(selector);
  const revisions = { before: 0, after: 0 };
  let session = (useProject && project) || sessions.get(main) || project || example();
  let report, delta, added, filter, limit;

  root.innerHTML = `<div class="page-title">
    <div><h1>Compatibility Engine</h1>
      <p>Check C/C++ projects for QNX 8 porting issues and compare revisions.</p>
    </div>
    <div class="row wrap">
      ${project ? `<button type="button" id="audit-project">${icon('repo', 16)}Load project</button>` : ''}
      <button type="button" id="audit-demo">${icon('history', 16)}Load demo</button>
      <button type="button" id="audit-export" class="blue">${icon('download', 16)}Export JSON</button>
    </div>
  </div>
  <section class="au-banner" aria-labelledby="audit-heading">
    <div id="audit-summary"></div>
    <div class="au-inputs">
      <p>Drop a GitHub source ZIP, folder or files on either revision, or choose below.</p>
      <div class="au-pair">${chooser('before')}${icon('arrow', 20)}${chooser('after')}</div>
    </div>
  </section>
  <div class="au-note">${icon('mutex', 15)}
    <p>${offline ? 'Offline scan.' : 'In-browser scan.'} Code stays on this device. Static findings need confirmation on your target.</p>
  </div>
  <div id="audit-error" class="alert" role="alert" hidden></div>
  <div id="audit-warnings"></div>
  <div class="au-jump" role="group" aria-label="Jump to results">
    <button type="button" data-jump-to="audit-dependencies">Dependencies ${icon('down', 14)}</button>
    <button type="button" data-jump-to="audit-probes">Probes ${icon('down', 14)}</button>
  </div>
  <div class="au-grid">
    <section class="block au-main" aria-labelledby="audit-title">
      <div class="au-toolbar">
        <h2 id="audit-title">Findings</h2>
        <label class="search">${icon('search', 17)}
          <input type="search" id="audit-search" placeholder="Search findings or paths…" aria-label="Search findings or paths" autocomplete="off">
        </label>
        <select id="audit-priority" aria-label="Filter by priority">
          <option value="">All priorities</option>
          <option value="review">Review</option><option value="verify">Verify</option><option value="info">Info</option>
        </select>
      </div>
      <div id="audit-filters" role="group" aria-label="Filter findings by change"></div>
      <p id="audit-status" role="status"></p>
      <ul id="audit-findings"></ul>
      <button type="button" id="audit-more" class="ghost-blue" hidden>Show more findings</button>
      <button type="button" id="audit-clear" hidden>Clear filters</button>
    </section>
    <div class="au-rail">
      <section id="audit-dependencies" class="block" aria-label="Dependencies" tabindex="-1"></section>
      <section id="audit-probes" class="block" aria-label="Suggested probes" tabindex="-1"></section>
    </div>
  </div>
  <details class="block au-guide"><summary>Scan limits and report contents</summary>
    <p>Select a folder or ZIP to preserve paths across revisions. The first local scan replaces the example.
      Each revision can contain up to ${AUDIT_LIMITS.files} supported files, 1 MiB each and 8 MiB total.
      Include C/C++ source and headers, CMake, Make, Meson, Conan or vcpkg manifests.</p>
    <p>Choose one source ZIP per revision. Hub removes a shared top-level folder so paths match across releases.
      Use a regular, unencrypted ZIP up to 32 MiB, 128 MiB expanded and 20,000 entries.
      ZIP64, links and multi-part archives are unsupported.</p>
    <p>Hub looks for known patterns. It skips unsupported files and generated or vendored directories.
      It recognizes literal <code>#if 0</code> and <code>#if 1</code> branches. Other conditions and package versions remain unresolved. Hub never runs your build.
      A removed finding can reflect a renamed or omitted file.</p>
    <p>Export JSON includes all findings from each revision, with relative paths, dependency
      names and up to ${AUDIT_LIMITS.probesPerStep} examples per probe.
      Source text stays out of the report. Export recipe includes only the workflow.</p>
  </details>`;
  main.replaceChildren(root);

  function error(message = '') {
    $('#audit-error').hidden = !message;
    $('#audit-error').textContent = message;
  }

  function findings(reset = true) {
    if (reset) limit = 30;
    const query = $('#audit-search').value.trim().toLowerCase();
    const priority = $('#audit-priority').value;
    const list = filter === 'removed' ? delta.removed : report.findings;
    const rows = list.filter(item => {
      if (filter === 'added' && !added.has(item.id)) return false;
      if (filter === 'kept' && added.has(item.id)) return false;
      if (priority && item.priority !== priority) return false;
      return !query || [item.label, item.path, item.category, item.action, item.detail, item.rule]
        .some(value => value.toLowerCase().includes(query));
    });
    for (const button of root.querySelectorAll('[data-filter]'))
      button.setAttribute('aria-pressed', String(button.dataset.filter === filter));
    const hasFilters = !!(query || priority || filter !== 'all');
    const side = filter === 'removed' || !session.after ? 'Before' : 'After';
    const caption = rows.length > limit ? `Showing ${limit} of ${rows.length} findings` : count(rows.length, 'finding');
    $('#audit-status').textContent = rows.length
      ? caption + ' · ' + side + ' locations'
      : hasFilters ? 'No findings match these filters.' : 'No known patterns found. Confirm the build on your target.';
    $('#audit-findings').innerHTML = rows.slice(0, limit).map(item => {
      const state = !delta ? '' : filter === 'removed' ? 'Removed' : added.has(item.id) ? 'Added' : 'Kept';
      return renderFinding(item, state, Boolean(openDevice));
    }).join('');
    $('#audit-more').hidden = rows.length <= limit;
    $('#audit-clear').hidden = rows.length > 0 || !hasFilters;
    if (!reset) {
      const first = $('#audit-findings').children[limit - 30];
      first.tabIndex = -1;
      first.focus();
    }
  }

  function resetFilters() {
    $('#audit-priority').value = $('#audit-search').value = '';
    filter = 'all';
    findings();
  }

  function render() {
    sessions.set(main, session);
    const side = session.after ? 'after' : 'before';
    report = session[side].report;
    delta = session.before && session.after && compareAudits(session.before.report, session.after.report);
    added = new Set(delta?.added.map(item => item.id));
    $('#audit-demo').hidden = !!session.demo;
    if (project) $('#audit-project').hidden = session === project;
    $('#audit-summary').innerHTML = summary(report, delta, side, session.demo, session === project);
    for (const key of sides) {
      const slot = session[key];
      const stats = slot?.report.summary;
      $('#audit-' + key + '-name').textContent = slot?.name || 'Choose a revision';
      $('#audit-' + key + '-summary').textContent = slot
        ? count(stats.files, 'file') + ' · ' + count(slot.report.findings.length, 'finding')
        : 'Optional for a single scan';
    }
    $('#audit-filters').hidden = !delta;
    $('#audit-filters').innerHTML = delta ? [
      ['all', 'After', report.findings.length], ['added', 'Added', delta.added.length],
      ['kept', 'Kept', delta.retained], ['removed', 'Removed', delta.removed.length],
    ].map(([key, label, n]) => `<button type="button" class="pill" data-filter="${key}" aria-controls="audit-findings">${label} ${n}</button>`).join('') : '';
    $('#audit-warnings').innerHTML = warnings(session, delta);
    $('#audit-dependencies').innerHTML = dependencies(report, delta);
    $('#audit-probes').innerHTML = probes(report, side, typeof openBuilder === 'function');
    resetFilters();
  }

  async function load(side, input) {
    const id = ++revisions[side];
    const active = () => revisions[side] === id && root.parentNode === main;
    const box = $('#audit-' + side + '-drop');
    error();
    box.setAttribute('aria-busy', 'true');
    try {
      const revision = await readAuditSelection(input, active);
      if (!active()) return;
      session = { ...(session.demo || session === project ? {} : session), [side]: revision };
      render();
    } catch (e) {
      if (active()) error(labels[side] + ' unchanged. ' + e.message);
    } finally {
      if (active()) box.removeAttribute('aria-busy');
    }
  }

  function cancel() {
    for (const side of sides) {
      revisions[side]++;
      $('#audit-' + side + '-drop').removeAttribute('aria-busy');
    }
  }

  for (const side of sides) {
    const box = $('#audit-' + side + '-drop');
    box.onchange = event => {
      const files = Array.from(event.target.files);
      event.target.value = '';
      if (files.length) load(side, { files });
    };
    box.ondragover = event => {
      event.preventDefault();
      box.classList.add('au-over');
    };
    box.ondragleave = event => {
      if (!box.contains(event.relatedTarget)) box.classList.remove('au-over');
    };
    box.ondrop = event => {
      event.preventDefault();
      box.classList.remove('au-over');
      try {
        load(side, fromDrop(event.dataTransfer));
      } catch (e) {
        error(e.message);
      }
    };
  }
  $('#audit-search').oninput = $('#audit-priority').onchange = () => findings();
  root.addEventListener('click', async event => {
    const el = event.target.closest('button');
    if (!el || el.disabled) return;
    try {
      if (el.dataset.deviceExample && openDevice) return openDevice(el.dataset.deviceExample);
      if (el.dataset.jumpTo) {
        const target = $('#' + el.dataset.jumpTo);
        target.focus({ preventScroll: true });
        target.scrollIntoView({ block: 'start' });
      }
      if (el.dataset.pick) $('#' + el.dataset.pick).click();
      if (el.dataset.filter) {
        filter = el.dataset.filter;
        findings();
      }
      switch (el.id) {
        case 'audit-project':
        case 'audit-demo':
          cancel();
          error();
          session = el.id === 'audit-project' ? project : example();
          render();
          $('#audit-export').focus();
          break;
        case 'audit-clear':
          resetFilters();
          $('#audit-search').focus();
          break;
        case 'audit-more':
          limit += 30;
          findings(false);
          break;
        case 'audit-export':
          download('qnx-audit.json', delta ? { before: session.before.report, after: session.after.report, delta } : report);
          break;
        case 'audit-recipe': download('recipe.json', report.recipe); break;
        case 'audit-builder': await openBuilder(structuredClone(report.recipe)); break;
      }
    } catch (e) {
      error(e.message);
    }
  });
  render();
  return cancel;
}

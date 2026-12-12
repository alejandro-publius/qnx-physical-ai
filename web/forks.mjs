import { mountSensitivity } from './sensitivity.mjs';
import { icon } from './icons.mjs';
import { archive } from './portable.mjs';
import { verifyPack, readPayload, MAX_BYTES, PACK_SCHEMA } from './pack.mjs';
import { caseStorage } from './case-storage.mjs';
import { propose, readProposal, diffPacks, mergePacks, MAX_PROPOSAL_BYTES } from './proposal.mjs';
import { challenge } from './challenge.mjs';
import {
  examples,
  exampleKeys,
  exampleTitles,
  replaceInput,
  checkedReport,
  documentFiles,
  readArchive,
} from './fork-examples.mjs';
import { mountDiff, itemName } from './proposal-diff.mjs';
import { mountNotes } from './review-notes.mjs';

const sessions = new WeakMap();
const archiveKey = 'qnx-hub.proposals.v1';
const h = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const action = (key, title, symbol = '', style = '') =>
  `<button type="button" id="fq-${key}" class="${style}">${symbol ? icon(symbol, 16) : ''}${h(title)}</button>`;
const nameOf = itemName;
const picker = (item, i, selected) =>
  `<option value="${i}" ${selected === i ? 'selected' : ''}>${i + 1} · ${h(nameOf(item))}</option>`;
const summary = (word, stat) => `<span class="fq-tag fq-${stat}">${h(word)}</span>`;
const statusText = {
  pass: 'Host checks passed',
  fail: 'Blocked',
  observed: 'Observations only',
  incomplete: 'Incomplete',
};
const fields = {
  diff: 'Changes',
  edit: 'Fork & test',
  checks: 'Checks',
  stress: '400 edits',
  notes: 'Discussion',
  merge: 'Merge preview',
};

function traceCard(report, key) {
  const lost = key === 'lost',
    selected = lost ? 2 : 0;
  const pair = (side) => report[side].results[0].pairs.scoreboard;
  const row = (side, label) => {
    const { legacy, fixed } = pair(side);
    let index = 0;
    const cells = pair('base').legacy.actual.map((_, i) => {
      if (side === 'head' && i === selected)
        return '<span class="fq-missing" aria-label="Removed event">−</span>';
      const n = index++;
      const wrong = legacy.actual[n] !== fixed.actual[n];
      return `<span class="${wrong ? 'fq-wrong' : ''}">${legacy.actual[n]}${wrong ? ' <small>≠ ' + fixed.actual[n] + '</small>' : ''}</span>`;
    });
    return `<div class="fq-trace-row"><b>${label}</b>${cells.join('')}</div>`;
  };
  return `<section class="fq-lesson" aria-label="Recorded host C example">
  <div><div class="fq-label">${icon('activity', 15)} Host C recording · Two receivers</div>
  <h2>${lost ? 'The test passes. So does the broken code.' : 'Three events still catch the stale count.'}</h2>
  <p>${lost ? 'Event 3 made the old display show 9 instead of 5. Remove it and even the broken receiver passes.' : 'Dropping the first update keeps the error and recovery but loses the reconnect. Preserve both cases to keep that coverage.'}</p>
  <div class="fq-buttons">${action('swap', lost ? 'Try removing event 1' : 'Keep both tests', 'branch')}${action('find', 'Find a counterexample', 'search')}</div></div>
  <div class="fq-trace"><div class="fq-trace-row fq-ticks"><b>Event</b><span>1</span><span>2</span><span>3</span><span>4</span></div>
   ${row('base', 'Original')}${row('head', 'Proposed')}
   <p>Old receiver output <span>≠ expected</span> · − removed</p>
  </div></section>`;
}

async function saved() {
  const text = caseStorage().getItem(archiveKey) ?? '[]';
  if (text.length > 2400000) throw Error('Saved requests exceed the local size limit.');
  return readArchive(JSON.parse(text));
}

export async function mountForks({
  main,
  scenario,
  packs,
  study,
  sensitivity,
  reference,
  offline,
  request,
  openItem,
  openPack,
  jsonFile,
  download,
}) {
  const root = document.createElement('div');
  root.className = 'fq';
  main.replaceChildren(root);
  const $ = (key) => root.querySelector('#fq-' + key);
  const templates = await examples(study.base);
  for (const id of exampleKeys) checkedReport(templates[id], study[id]);
  const shelf = await Promise.all(packs.map(verifyPack));
  const initial = {
    list: [],
    tab: 'diff',
    active: templates.lost,
    editor: null,
    reports: new Map(),
    pack: null,
  };
  const state = sessions.get(main) ?? initial;
  let issue = '';
  try {
    state.list = await saved();
  } catch {
    issue = 'Saved requests could not be read. You can still open, edit and export files.';
  }
  if (!root.isConnected) return;
  sessions.set(main, state);
  let dispose,
    version = 0,
    stopped = false,
    readVersion = 0;
  const alive = (n) => !stopped && root.isConnected && version === n;
  function say(msg, bad = false) {
    const el = $('notice');
    if (!el) return;
    el.textContent = msg;
    el.classList.toggle('fq-error', bad);
  }
  function on(key, func) {
    const el = $(key);
    if (!el) return;
    el.onclick = () => run(el, func);
  }
  async function run(button, func) {
    if (button.disabled) return;
    const id = version;
    button.disabled = true;
    say('');
    try {
      await func(id);
    } catch (e) {
      if (alive(id)) say(e.message, true);
    } finally {
      button.disabled = false;
    }
  }
  function compact(name, input) {
    download(name, new Blob([JSON.stringify(input) + '\n'], { type: 'application/json' }));
  }
  function browse(max, func) {
    const picker = document.createElement('input');
    picker.type = 'file';
    picker.accept = '.json,application/json';
    const id = version,
      ticket = ++readVersion;
    picker.onchange = async () => {
      try {
        const file = picker.files[0];
        if (!file) return;
        if (file.size > max) throw Error('The selected file is too large.');
        const text = await file.text();
        if (alive(id) && readVersion === ticket) await func(text, id);
      } catch (e) {
        if (alive(id)) say(e.message, true);
      }
    };
    picker.click();
  }
  const loadPack = (fn) =>
    browse(MAX_BYTES, async (text, id) => {
      const val = await readPayload(text);
      if (val.schema !== PACK_SCHEMA) throw Error('Choose a full Exchange pack.');
      if (alive(id)) await fn(val, id);
    });
  const currentKey = () => exampleKeys.find((key) => templates[key].sha256 === state.active.sha256);
  const labelFor = (report) => {
    const changes = report.changes.filter((c) => c.change !== 'unchanged');
    if (
      report.status === 'pass' &&
      changes.every((c) => !['recipe', 'replay', 'cases'].includes(c.kind))
    )
      return 'Host checks unchanged · Review model';
    return statusText[report.status];
  };
  const result = () => state.reports.get(state.active.sha256) ?? study[currentKey()] ?? null;
  function choose(proposal) {
    state.active = proposal;
    state.editor = null;
    state.pack = null;
    return render('diff');
  }
  function begin(base, head = base, index = 0, search = false, fromRequest = false) {
    if (!fromRequest) {
      state.active = null;
      state.pack = null;
    }
    state.editor = { base, head, index, search, author: '', summary: '', raw: null, changes: [] };
    return render('edit');
  }
  function editCurrent(search) {
    const p = state.active;
    const index = diffPacks(p.base, p.head).find((r) => r.change !== 'unchanged' && r.after)?.to ?? 0;
    if (state.editor) {
      if (search) state.editor.search = true;
      return render('edit');
    }
    return begin(p.base, p.head, index, search, true);
  }
  if (scenario) {
    const base = await verifyPack(scenario.base);
    const head = scenario.head ? await verifyPack(scenario.head) : base;
    if (!root.isConnected) return;
    state.active = null;
    state.editor = {
      base,
      head,
      index: 0,
      search: false,
      author: '',
      summary: '',
      raw: null,
      changes: [],
    };
    state.tab = 'edit';
  }
  const clean = () => {
    version++;
    dispose?.();
    dispose = null;
  };
  async function render(tab) {
    clean();
    if (stopped || !root.isConnected) return;
    const id = version;
    state.tab = tab;
    const drafting = tab === 'edit',
      p = tab === 'catalog' || drafting ? null : state.active,
      key = p ? currentKey() : undefined;
    const report = p ? result() : null;
    const savedList = state.list.filter(
      (s) => !exampleKeys.some((k) => templates[k].sha256 === s.sha256),
    );
    const owned = p && savedList.find((s) => s.sha256 === p.sha256);
    root.innerHTML = `<div class="page-title">
    <div><h1>Change requests</h1><p>Fork an Exchange pack. Check what your edit changes before sharing it.</p></div>
    <div class="fq-buttons">${action('load', 'Open request', 'fileup')}${action('browse', 'Browse packs', 'stack', 'blue')}</div></div>
    <div class="fq-bar">
    <label for="fq-selector">${icon('branch', 18)}<span>Request</span></label>
    <select id="fq-selector" aria-label="Choose a change request">
      ${!p ? '<option value="" selected disabled>' + (drafting ? 'New fork' : 'Browse projects') + '</option>' : ''}
      ${p && !key && !owned ? '<option value="" selected disabled>Current · ' + h(p.summary.slice(0, 72)) + '</option>' : ''}
      <optgroup label="Examples">${exampleKeys.map((k) => `<option value="${k}" ${key === k ? 'selected' : ''}>${h(exampleTitles[k])}</option>`).join('')}</optgroup>
      ${savedList.length ? '<optgroup label="Saved here">' + savedList.map((s, i) => `<option value="local-${i}" ${s === owned ? 'selected' : ''}>${h(s.summary.slice(0, 66))} · ${s.sha256.slice(0, 7)}</option>`).join('') + '</optgroup>' : ''}
    </select>
    ${!p && state.active ? action('resume', 'Return to request', 'left') : ''}
    ${!p && state.editor && !drafting ? action('back-draft', 'Resume fork', 'branch') : ''}
    ${p ? `<div class="fq-buttons">${!key && !owned ? action('save', 'Save locally', 'save') : ''}${action('json', 'Request JSON', 'download')}${action('zip', 'Review ZIP', 'folder')}</div>` : ''}
    </div>
    <p id="fq-notice" role="status"></p>
    ${
      p
        ? `<div class="fq-context"><div>${key ? '<strong>Example</strong> · ' : ''}${h(p.base.title)} <code>${p.base.sha256.slice(0, 7)} → ${p.head.sha256.slice(0, 7)}</code></div>
    <div>${report ? summary(labelFor(report), report.status) : summary('Awaiting checks', 'open')}</div></div>
    <div class="fq-nav" role="group" aria-label="Review tools">${Object.entries(fields)
      .filter(([id]) => id !== 'stress' || p.base.sha256 === study.base.sha256)
      .map(([k, v]) => `<button data-fq="${k}" aria-pressed="${tab === k}">${v}</button>`)
      .join('')}</div>`
        : ''
    }
    <div id="fq-panel"></div>`;
    if (issue) {
      say(issue, true);
      issue = '';
    }
    const panel = $('panel');
    const select = $('selector');
    select.onchange = () => {
      const value = select.value;
      const next = templates[value] ?? savedList[Number(value.slice(6))];
      if (next) choose(next);
    };
    on('load', () =>
      browse(MAX_PROPOSAL_BYTES, async (text, gen) => {
        const proposal = await readProposal(text);
        if (alive(gen)) await choose(proposal);
      }),
    );
    on('browse', () => render('catalog'));
    on('resume', () => render('diff'));
    on('back-draft', () => render('edit'));
    on('save', async (gen) => {
      const prev = await saved();
      const updated = [p, ...prev.filter((x) => x.sha256 !== p.sha256)];
      const value = JSON.stringify(updated);
      if (updated.length > 12 || value.length > 2400000)
        throw Error('No local space for this request. Download its JSON instead.');
      if (!alive(gen)) return;
      caseStorage().setItem(archiveKey, value);
      state.list = updated;
      await render(tab);
      say(
        caseStorage().temporary
          ? 'Temporary storage only. Export before leaving.'
          : 'Saved on this browser. No remote changes.',
      );
    });
    on('json', () => compact('proposal.json', p));
    on('zip', () => download('change-' + p.sha256.slice(0, 10) + '.zip', archive(documentFiles(p))));
    for (const button of root.querySelectorAll('[data-fq]')) {
      button.onclick = () =>
        run(button, () => {
          const next = button.dataset.fq;
          if (next === 'edit' && !state.editor) return editCurrent(false);
          return render(next);
        });
    }
    if (tab === 'catalog') return catalog(panel);
    if (tab === 'edit') return editor(panel);
    if (tab === 'stress' && p.base.sha256 === study.base.sha256) {
      dispose = mountSensitivity({
        main: panel,
        base: study.base,
        study: sensitivity,
        openItem,
        jsonFile,
        create: async (data, label) => {
          const head = await replaceInput(study.base, 0, data);
          // Open the published example when the selected edit matches exactly.
          const example = Object.values(templates).find((p) => p.head.sha256 === head.sha256);
          const proposal =
            example ??
            (await propose({
              base: study.base,
              head,
              summary: label,
              author: 'Warehouse experiment',
            }));
          if (alive(id)) await choose(proposal);
        },
      });
      return;
    }
    if (tab === 'notes') {
      const release = await mountNotes({ main: panel, proposal: p, jsonFile });
      if (alive(id)) dispose = release;
      else release?.();
      return;
    }
    if (tab === 'checks') return checks(panel, p, report);
    if (tab === 'merge') return merging(panel, p, report);
    panel.innerHTML = `${
      ['lost', 'kept'].includes(key)
        ? traceCard(report, key)
        : `<section class="fq-intro"><h2>${h(key ? exampleTitles[key] : p.summary)}</h2>
     <p>${key ? h(p.summary) : 'Proposed by ' + h(p.author) + ' · Self-reported'}</p>
     <div class="fq-buttons">${action('find', 'Find a counterexample', 'search')} ${action('review', 'Review checks', 'check')}</div></section>`
    }
    <div id="fq-diff"></div>
    <details class="fq-identity"><summary>Request details and fingerprints</summary><p>${h(p.summary)} · ${h(p.author)} (self-reported)</p>
    <p>SHA-256 checks contents. Verify the original pack separately with its publisher.</p>
    <code>Request ${p.sha256}</code><code>Original ${p.base.sha256}</code><code>Proposal ${p.head.sha256}</code></details>`;
    on('swap', () => choose(templates[key === 'lost' ? 'kept' : 'added']));
    on('find', () => editCurrent(true));
    on('review', () => render('checks'));
    dispose = mountDiff({ main: $('diff'), proposal: p, reference, openItem });
  }

  function catalog(panel) {
    panel.innerHTML = `<section class="fq-sheet"><div class="fq-head"><h2>Fork a shared project</h2>${action('base', 'Use a local pack', 'fileup')}</div>
    <p>Choose an original. Change one input, try a suggested fault or compare two complete packs.</p>
    <label class="fq-query">${icon('search', 17)}<input type="search" id="fq-search" placeholder="Search projects, inputs or authors" aria-label="Filter projects"></label>
    <div id="fq-shelf"></div></section>`;
    function rows() {
      const query = $('search').value.trim().toLowerCase();
      const cards = shelf.map((pack, i) => {
        const kinds = pack.items.map((x) => x.kind);
        if (
          ![pack.title, pack.author, pack.notes, ...kinds, ...pack.items.map(nameOf)]
            .join(' ')
            .toLowerCase()
            .includes(query)
        )
          return '';
        return `<div class="fq-card"><div><div class="fq-label">${icon('repo', 16)}${h(pack.author)} · ${pack.items.length} inputs</div>
     <h3>${h(pack.title)}</h3><p>${h(pack.notes)}</p></div>
     <div class="fq-buttons">${action('start-' + i, 'Fork project', 'branch', 'blue')}${action('show-' + i, 'View in Exchange', 'arrow')}</div></div>`;
      });
      $('shelf').innerHTML =
        cards.join('') || '<p>No projects match. Try a device, author or task.</p>';
      shelf.forEach((pack, i) => {
        on('start-' + i, () => begin(pack));
        on('show-' + i, () => openPack(pack));
      });
    }
    $('search').oninput = rows;
    on('base', () => loadPack((p) => begin(p)));
    rows();
  }
  function editor(panel) {
    const d = state.editor;
    const item = d.head.items[d.index];
    const raw = JSON.stringify(item.data, null, 2);
    const delta = diffPacks(d.base, d.head).filter((x) => x.change !== 'unchanged').length;
    panel.innerHTML = `<section class="fq-sheet">
     <div class="fq-head"><h2>Fork · ${h(d.base.title)}</h2>
     <div class="fq-buttons">${action('head', 'Load revised pack', 'fileup')}${action('undo', 'Undo', 'history')}</div></div>
     <p>Edit the proposed inputs here. The original stays intact. Export the result before closing this tab.</p>
     <div class="fq-form">
       <div><label>Proposed input<select id="fq-input">${d.head.items.map((x, i) => picker(x, i, d.index)).join('')}</select></label>
         <div class="fq-buttons">${action('search-tests', 'Find a counterexample', 'search', 'blue')}${action('open', 'Open input', 'arrow')}</div>
         <div id="fq-variants"></div>
         <details class="fq-raw"><summary>Edit input JSON</summary><textarea spellcheck="false" rows="10" id="fq-data" aria-label="Proposed input JSON" maxlength="262144"></textarea>
         <div class="fq-buttons">${action('apply', 'Apply edit', 'check')}${action('reset', 'Reset text', 'history')}</div>
         <p>Apply each edit before switching inputs. A Casebook release must be replaced with a valid Casebook export.</p></details>
       </div>
       <div><h3 id="fq-delta">${delta} changed ${delta === 1 ? 'input' : 'inputs'}</h3>
         <p><code>${d.base.sha256.slice(0, 10)} → ${d.head.sha256.slice(0, 10)}</code></p>
         <label>Author<input id="fq-author" placeholder="Your name or team" maxlength="64" value="${h(d.author)}"></label>
         <label>Reason for this change<textarea id="fq-summary" placeholder="What should another developer check?" maxlength="500" rows="3">${h(d.summary)}</textarea></label>
         <div class="fq-buttons">${action('create', 'Review my changes', 'branch', 'blue')}${action('candidate', 'Save pack', 'download')}</div>
         <p id="fq-edit-status" role="status"></p>
       </div>
     </div></section>`;
    $('author').oninput = (e) => (d.author = e.target.value);
    $('summary').oninput = (e) => (d.summary = e.target.value);
    $('undo').disabled = !d.changes.length;
    $('data').value = d.raw ?? raw;
    $('data').oninput = (e) => {
      readVersion++;
      d.raw = e.target.value;
    };
    if (d.raw !== null) $('data').parentElement.open = true;
    function hasEdits() {
      if (d.raw !== null && d.raw !== raw)
        throw Error('Apply your JSON edit or reset the text first.');
    }
    async function update(head, label) {
      const previous = { head: d.head, index: d.index, summary: d.summary };
      d.changes.push(previous);
      if (d.changes.length > 20) d.changes.shift();
      d.index = Math.min(d.index, head.items.length - 1);
      d.head = head;
      d.raw = null;
      d.search = false;
      if (!d.summary && label) d.summary = label.slice(0, 500).trim();
      previous.appliedSummary = d.summary;
      await render('edit');
      if ($('edit-status'))
        $('edit-status').textContent =
          'Applied to the fork. Check the summary and review your changes.';
    }
    const apply = async (gen, data, label) => {
      const head = await replaceInput(d.head, d.index, data);
      if (alive(gen)) await update(head, label);
    };
    $('input').onchange = () => {
      try {
        hasEdits();
      } catch (error) {
        $('input').value = String(d.index);
        say(error.message, true);
        return;
      }
      d.index = Number($('input').value);
      d.raw = null;
      d.search = false;
      render('edit');
    };
    on('undo', () => {
      hasEdits();
      const { head, index, summary, appliedSummary } = d.changes.pop();
      Object.assign(d, {
        head,
        index,
        summary: d.summary === appliedSummary ? summary : d.summary,
        raw: null,
        search: false,
      });
      return render('edit');
    });
    on('head', () => {
      hasEdits();
      loadPack((pack) => update(pack));
    });
    on('candidate', () => {
      hasEdits();
      compact('head.pack.json', d.head);
    });
    on('open', () => {
      hasEdits();
      return item.kind === 'cases'
        ? openItem('replay', item.data.release.scenario)
        : openItem(item.kind, item.data);
    });
    on('apply', (gen) => apply(gen, JSON.parse($('data').value)));
    on('reset', () => {
      d.raw = null;
      $('data').value = raw;
    });
    on('create', async (gen) => {
      hasEdits();
      const proposal = await propose({
        base: d.base,
        head: d.head,
        summary: d.summary.trim(),
        author: d.author.trim(),
      });
      if (alive(gen)) return choose(proposal);
    });
    function search() {
      hasEdits();
      const data = challenge(item, reference);
      d.search = true;
      $('variants').innerHTML =
        `<h3>${data.examined.toLocaleString('en-US')} candidates checked</h3><p>${h(data.description)}</p>` +
        data.variants
          .map(
            (v, i) =>
              `<div class="fq-option"><div><b>${h(v.label)}</b><p>${h(v.detail)}</p></div>${action('use-' + i, 'Use change', 'plus')}</div>`,
          )
          .join('');
      data.variants.forEach((v, i) =>
        on('use-' + i, (gen) => {
          hasEdits();
          return apply(gen, v.data, v.label + ' · ' + v.detail);
        }),
      );
    }
    on('search-tests', search);
    if (d.search && d.raw === null) search();
  }
  function checks(panel, p, report) {
    const live = state.reports.has(p.sha256);
    const list = (rows) => rows.map((x) => '<li>' + h(x) + '</li>').join('');
    const status = report ? labelFor(report) : 'No matching host run';
    const side = (key, title) =>
      `<div><h3>${title}</h3>${report[key].results
        .map(
          (row) => `<div class="fq-check">
    <div class="fq-head"><b>${h(row.name)}</b>${summary(row.status, row.status)}</div><p>${h(row.message)}</p>
    ${
      row.pairs
        ? Object.entries(row.pairs)
            .map(
              ([name, v]) => `<details><summary>${h(name)} · C output</summary>
     <code>Old   ${v.legacy.actual.join(' → ')}</code><code>Fixed ${v.fixed.actual.join(' → ')}</code><code>Want  ${v.fixed.expected.join(' → ')}</code></details>`,
            )
            .join('')
        : ''
    }
   </div>`,
        )
        .join('')}</div>`;
    panel.innerHTML = `<section class="fq-sheet"><div class="fq-head">
    <div><div class="fq-label">${live ? 'Local run' : report ? 'Recorded on host' : 'Independent verification'}</div>
    <h2 id="fq-verdict">${h(status)}</h2></div>
    <div class="fq-buttons">${!offline ? action('run', 'Run both versions', 'play', 'blue') : ''}${report ? action('report', 'Download report', 'download') : ''}</div></div>
    <p id="fq-progress" role="status">${offline ? 'This offline copy uses saved results. To run your own inputs, use the local Hub or the CLI.' : 'Only built-in host programs run here. QNX-only probes need a prepared target.'}</p>
    ${
      report
        ? `<ul class="fq-blocks">${list(report.blockers)}</ul><ul>${list(report.warnings)}</ul>
     ${report.changes
       .filter((c) => c.change !== 'unchanged' && c.impact.concerns.length)
       .map(
         (c) =>
           '<h3>' +
           h(c.impact.title) +
           ' · Review points</h3><ul>' +
           list(c.impact.concerns) +
           '</ul>',
       )
       .join('')}
     <div class="fq-checks">${side('base', 'Original')}${side('head', 'Proposed')}</div>`
        : ''
    }
    <details ${report ? '' : 'open'}><summary>Repeat in your checkout</summary>
      <p>Download Request JSON. From your Hub checkout, use a trusted copy of the original pack as CURRENT.json.</p>
      <code>node scripts/proposal.mjs review proposal.json --base CURRENT.json --run</code>
    </details></section>`;
    on('report', () => jsonFile('checks-' + p.sha256.slice(0, 10) + '.json', report));
    on('run', async (gen) => {
      $('progress').textContent = 'Checking both snapshots on the host…';
      try {
        if (new TextEncoder().encode(JSON.stringify(p)).length > 65536)
          throw Error('Use the CLI for requests over 64 KiB.');
        const fresh = checkedReport(p, await request('proposal/run', p));
        if (!alive(gen)) return;
        state.reports.set(p.sha256, fresh);
        if (state.reports.size > 6) state.reports.delete(state.reports.keys().next().value);
        await render('checks');
      } catch (err) {
        if (alive(gen))
          $('progress').textContent =
            'Could not complete a new run. Any earlier result remains unchanged.';
        throw err;
      }
    });
  }
  async function merging(panel, p, report) {
    const current = state.pack ?? p.base;
    panel.innerHTML = `<section class="fq-sheet"><div class="fq-head"><h2>Preview a three-way merge</h2>
    <div class="fq-buttons">${action('current', 'Load current pack', 'fileup')}${action('original', 'Use original', 'history')}</div></div>
    <p>Compare the original, your proposal and a separately edited copy. The preview leaves all three intact.</p>
    <div class="fq-head"><p>${state.pack ? 'Selected current pack' : 'Using the embedded original'} · ${h(current.title)} · <code>${current.sha256.slice(0, 12)}</code></p></div>
    <div id="fq-merged" role="status"></div>
    <p>A clean merge only checks whether the inputs fit together. Review any failed checks and re-run a new combination before publishing.</p>
   </section>`;
    const gen = version;
    on('current', () =>
      loadPack(async (pack) => {
        state.pack = pack;
        await render('merge');
      }),
    );
    on('original', () => {
      state.pack = null;
      return render('merge');
    });
    const { pack, conflicts } = await mergePacks(p.base, p.head, current);
    if (!alive(gen)) return;
    if (!pack) {
      $('merged').innerHTML =
        `<h3>Conflicting edits</h3><ul class="fq-blocks">${conflicts.map((x) => '<li>' + h(x) + '</li>').join('')}</ul>${action('resolve', 'Start from current pack', 'branch')}`;
      on('resolve', () => begin(current));
      return;
    }
    const combined = pack.sha256 !== p.head.sha256;
    $('merged').innerHTML =
      `<h3>Clean merge · ${pack.items.length} inputs</h3><code>${pack.sha256}</code>
    <p>${combined ? 'This combination has no recorded checks.' : report ? 'Check result for these inputs · ' + h(labelFor(report)) : 'These inputs have no matching checks.'}</p>
    <div class="fq-buttons">${action('open-merged', 'Open in Exchange', 'arrow', 'blue')}${action('save-merged', 'Download candidate', 'download')}
    ${combined && pack.sha256 !== current.sha256 ? action('compare-merged', 'Review against current', 'branch') : ''}</div>`;
    on('open-merged', () => openPack(pack));
    on('save-merged', () => compact('candidate.pack.json', pack));
    on('compare-merged', () => begin(current, pack));
  }
  await render(state.tab);
  return () => {
    stopped = true;
    clean();
  };
}

import { devices, deviceIds } from './studio-sources.mjs';
import { deviceCase } from './studio-case.mjs';
import { icon } from './icons.mjs';
import { caseStorage } from './case-storage.mjs';
import { STEPS } from './recipe.mjs';
import { DEFAULT_LINE } from './line.mjs';
import { DEFAULT_CASE } from '../lab/bench.mjs';
import { preset } from './scheduler.mjs';
import { starterRows, readSaved, checkAddition } from '../replay/casebook.mjs';
import {
  MAX_BYTES,
  MAX_ITEMS,
  PACK_SCHEMA,
  buildPack,
  makeItem,
  mergeItems,
  readPayload,
  verifyPack,
} from './pack.mjs';

// Keep the received pack separate from the outgoing draft, even when a tool
// opens and the user comes back. Neither is persisted to disk by Exchange.
const sessions = new WeakMap();
const blank = () => ({ title: '', author: '', notes: '', items: [] });
const h = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const count = (n) => n + (n === 1 ? ' item' : ' items');
const button = (id, label, symbol, style = '', disabled = false) =>
  `<button type="button" id="ex-${id}" class="${style}" ${disabled ? 'disabled' : ''}>${symbol ? icon(symbol, 16) : ''}${h(label)}</button>`;

function describe({ kind, data }) {
  switch (kind) {
    case 'device': {
      const spec = devices[data.device];
      return {
        name: spec.name, type: 'Hardware lab', symbol: 'chip', target: 'Hardware lab',
        sub: spec.part + ' · ' + spec.bus, note: spec.question,
        facts: [...Object.entries(data.input), ['Sample revision', data.revision.slice(0,12)]]
      };
    }
    case 'recipe':
      return {
        name: data.name,
        type: 'Recipe',
        symbol: 'builder',
        target: 'Builder',
        sub: `${data.id} · v${data.version}`,
        note: data.description,
        facts: [
          ['Author', data.author],
          ['Probes', data.steps.map((id) => STEPS[id].name).join(' → ')],
          ['Samples', data.samples],
          ['Platform', data.steps.some((id) => STEPS[id].native) ? 'QNX only' : 'Host + QNX'],
        ],
      };
    case 'cases':
    case 'replay': {
      const r = data.release;
      const scenario = r?.scenario ?? data;
      return {
        name: r?.title || scenario.id,
        type: r ? 'Casebook' : 'Replay',
        symbol: 'activity',
        target: 'Replay',
        sub: r ? `${scenario.id} · v${r.version}` : `${scenario.events.length} events`,
        note: r?.notes,
        facts: [
          ...(r
            ? [
                ['Author', r.author],
                ['License', r.license],
              ]
            : []),
          ['Events', scenario.events.length],
          ['Values', scenario.events.map((e) => e.value).join(' → ')],
        ],
      };
    }
    case 'bench':
      return {
        name: `Segment ${data.segment.toUpperCase()} stuck ${data.stuck}`,
        type: 'Display',
        symbol: 'chip',
        target: 'Displays',
        sub: `${data.digits}-digit counter`,
        facts: [
          ['Digit from left', data.position + 1],
          ['Active counts', `${data.start} – ${data.end}`],
        ],
      };
    case 'twin':
      return {
        name: 'Parcel sorting line',
        type: 'Conveyor',
        symbol: 'branch',
        target: 'Conveyor',
        sub: `${data.fault === 'none' ? 'No fault' : 'Parcel ' + data.parcel + ' · ' + data.fault}`,
        facts: [
          ['Policy', data.policy === 'fifo' ? 'FIFO' : 'Tracked'],
          ['Spacing', data.spacingMs + ' ms'],
          ['Fault', data.fault],
          ...(data.fault === 'delay' ? [['Delay', data.delayMs + ' ms']] : []),
        ],
      };
    case 'scheduler':
      return {
        name: data.experiment === 'inversion' ? 'Priority inversion' : 'Preemption',
        type: 'Scheduler',
        symbol: 'clock',
        target: 'Playground',
        sub: data.tasks.map((t) => t.name + ' ' + t.cpu + ' ms').join(' · '),
        facts: data.tasks.map((t) => [
          t.name,
          `Priority ${t.priority} · ${t.cpu} ms CPU · ${t.deadline} ms deadline`,
        ]),
      };
  }
}

const packName = (pack) => 'project-' + pack.sha256.slice(0, 10) + '.pack.json';

function download(filename, value) {
  const a = document.createElement('a');
  a.download = filename;
  a.href = URL.createObjectURL(new Blob([JSON.stringify(value)], { type: 'application/json' }));
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

async function readFile(file) {
  if (file.size > MAX_BYTES) throw Error('Choose JSON files up to 256 KiB each.');
  try {
    return await readPayload(await file.text());
  } catch (error) {
    throw Error(file.name + ' — ' + error.message);
  }
}

async function sample(recipes, starters) {
  const data = [
    ...['posix-baseline', 'lock-path'].map((id) => recipes.find((r) => r.id === id)).filter(Boolean),
    starters[0].bundle,
    DEFAULT_CASE,
    DEFAULT_LINE,
    preset('inversion'),
  ];
  return buildPack({
    title: 'Shift handoff',
    author: 'QNX Hub contributors',
    notes:
      'Start with the probes, then replay a late score. Compare the display fault, delayed parcel and blocked control thread with your team.',
    items: await Promise.all(data.map(makeItem)),
  });
}

function inventory(items, index, editing, casebook, recipes) {
  if (!items.length)
    return `<div class="ex-empty">${icon('folder', 32)}<h3>Your pack is empty</h3>
    <p>Add a local item or choose JSON files exported from the other tools.</p></div>`;
  const current = items[index];
  const { kind, data, sha256 } = current;
  const { name, type, note, sub, facts, target } = describe(current);
  let local = '';
  if (kind === 'cases') {
    if (casebook.some((row) => row.bundle.sha256 === data.sha256)) {
      local = button('save', 'View in Casebook', 'book');
    } else {
      try {
        checkAddition(casebook, data);
        local = button('save', 'Save to Casebook', 'save');
      } catch (error) {
        local = `<p>${h(error.message)}</p>`;
      }
    }
  }
  const existing = kind === 'recipe' && recipes.find((r) => r.id === data.id && r.version === data.version);
  const conflict = existing && JSON.stringify(existing) !== JSON.stringify(data);
  return `<div class="ex-split">
    <section class="ex-inventory">
      <div class="row spread"><h3>Contents</h3><span>${count(items.length)}</span></div>
      <div class="ex-list">${items
        .map((item, i) => {
          const descriptor = describe(item);
          return `<button type="button" data-ex-item="${i}" data-kind="${item.kind}" aria-pressed="${index === i}">
          <span class="ex-icon">${icon(descriptor.symbol, 19)}</span><span>${h(descriptor.name)}
          <small>${h(descriptor.type)} · ${h(descriptor.sub)}</small></span>${icon('arrow', 16)}</button>`;
        })
        .join('')}</div>
    </section>
    <section class="ex-detail" aria-label="Item preview">
      <div class="row spread wrap"><span class="ex-kicker">${type} · Item ${index + 1} of ${items.length}</span>
        ${editing ? button('remove', 'Remove', 'x', 'plain') : ''}</div>
      <h2>${h(name)}</h2><p>${h(sub)}</p>
      ${note ? `<p class="ex-note">${h(note)}</p>` : ''}
      ${conflict ? '<p class="ex-conflict">A different local recipe uses this ID and version. Choose a new version before publishing.</p>' : ''}
      <dl>${facts.map(([label, value]) => `<dt>${h(label)}</dt><dd>${h(value)}</dd>`).join('')}</dl>
      <div class="row wrap">${button('open-item', 'Open in ' + target, 'arrow', 'blue')}${local}
        ${button('extract', 'Save JSON', 'download')}
        ${editing ? '' : button('include', 'Add to draft', 'plus')}</div>
      <details><summary>View JSON and item checksum</summary><code>SHA-256 ${sha256}</code>
        <pre tabindex="0">${h(JSON.stringify(data, null, 2))}</pre></details>
    </section></div>`;
}

export async function mountExchange({ main, openItem, recipes = [], offline = false, packs = [], incoming, fork }) {
  const root = document.createElement('section');
  root.className = 'exchange';
  main.replaceChildren(root);
  const starters = await starterRows();
  const demo = await sample(recipes, starters);
  const shared = await Promise.all(packs.map(verifyPack));
  const state = sessions.get(main) || {
    pack: demo,
    origin: 'demo',
    editing: false,
    draft: blank(),
    selected: 0,
    draftIndex: 0,
  };
  if (!root.isConnected) return;
  // The Git checkout may change while another tool is open. Match the
  // previous selection by digest, never by a position that may have moved.
  if (!['demo', 'received'].includes(state.origin)) {
    const index = shared.findIndex((pack) => pack.sha256 === state.pack.sha256);
    state.origin = index < 0 ? 'previous' : String(index);
  }
  sessions.set(main, state);
  let saved = [],
    storageWarning = '';
  try {
    saved = await readSaved(caseStorage().getItem('qnx-hub.casebook.v1') ?? '[]', starters);
  } catch {
    storageWarning = 'Saved Casebook releases are unavailable. You can still add exported files.';
  }
  const casebook = [...saved, ...starters];
  const sources = [
    ...recipes.map((data) => ['Recipe', data.name + ' · v' + data.version, data]),
    ...casebook.map(({ bundle, source }) => [
      source === 'starter' ? 'Starter' : 'Casebook',
      bundle.release.title + ' · v' + bundle.release.version,
      bundle,
    ]),
    ['Display', 'Segment G stuck off', DEFAULT_CASE],
    ['Conveyor', 'Parcel sorting line', DEFAULT_LINE],
    ['Scheduler', 'Priority inversion', preset('inversion')],
    ['Scheduler', 'Preemption', preset('preemption')],
    ...deviceIds.map(id=>['Hardware lab',devices[id].name,deviceCase(id)]),
  ];
  const $ = (id) => root.querySelector('#ex-' + id);
  const draft = () => state.draft;
  const items = () => (state.editing ? draft().items : state.pack.items);
  const index = () => (state.editing ? state.draftIndex : state.selected);
  const select = (i) => {
    if (state.editing) state.draftIndex = i;
    else state.selected = i;
  };
  let source = 0;
  function say(message = '', error = false) {
    $('notice').classList.toggle('ex-error', error);
    $('notice').textContent = message;
  }
  async function run(action) {
    if (root.inert) return;
    root.inert = true;
    try {
      await action();
    } catch (error) {
      say(error.message, true);
    } finally {
      root.inert = false;
    }
  }

  function add(incoming) {
    const { items, added, skipped } = mergeItems(draft().items, incoming);
    draft().items = items;
    if (added) state.draftIndex = items.length - added;
    state.editing = true;
    render();
    say(
      `Added ${count(added)}.` +
        (skipped.length ? ' Kept existing items. Skipped ' + skipped.join('\n') : ''),
      skipped.length > 0,
    );
  }

  function shelf() {
    if (!shared.length && !state.received && state.origin !== 'previous') return '';
    const options = [
      ['demo', 'Example · ' + demo.title],
      ...shared.map((pack, i) => [String(i), pack.title + ' · ' + count(pack.items.length)]),
    ];
    if (state.origin === 'previous') options.push(['previous', 'Earlier copy · ' + state.pack.title]);
    if (state.received) options.push(['received', 'Received · ' + state.received.title]);
    return `<label class="ex-shelf">
      <span>${icon('stack', 17)} Shared packs</span>
      <select id="ex-shelf">${options
        .map(
          ([key, title]) =>
            `<option value="${key}" ${key === state.origin ? 'selected' : ''}>${h(title)}</option>`,
        )
        .join('')}</select></label>`;
  }

  function preview(pack) {
    return `<section class="ex-banner">
      <div>
        <div class="ex-kicker">${state.origin === 'demo' ? 'Example pack' : state.origin === 'received' ? 'Received pack' : 'Shared pack'} · ${count(pack.items.length)}</div>
        <h2>${h(pack.title)}</h2><p>From ${h(pack.author)}</p>
        ${pack.notes ? `<p class="ex-note">${h(pack.notes)}</p>` : ''}
      </div>
      <div class="ex-actions">
        <div class="ex-checked">${icon('check', 16)} SHA-256 checked</div>
        ${fork ? button('fork', 'Fork this pack', 'branch', 'blue') : ''}
        ${button('download', 'Download pack', 'download')}
        ${button('remix', draft().items.length ? 'Add all to draft' : 'Remix pack', 'plus')}
      </div>
      <details><summary>Pack checksum · ${pack.sha256.slice(0, 12)}…</summary>
        <code>${pack.sha256}</code>
        <p>Compare this value with the sender over a trusted channel. A match checks the contents. Author and license details are self-declared.</p>
        <p>To run host checks and models, download the pack into your Hub checkout and run this command there.</p>
        <code>node scripts/run-pack.mjs ${packName(pack)} --sha256 ${pack.sha256}</code>
      </details>
    </section>`;
  }

  function editor() {
    const { title, author, notes, items } = draft();
    return `<section class="ex-editor">
      <div class="row wrap spread"><h2>Build a pack</h2><div class="row wrap">
        ${fork ? button('propose', 'Compare with original', 'branch', '', !items.length) : ''}${button('clear', 'Clear draft', '', 'plain')}${button('export', 'Export pack', 'download', 'blue', !items.length)}</div></div>
      <div class="ex-fields">
        <label>Project name<input id="ex-title" maxlength="80" placeholder="e.g. Platform regression" value="${h(title)}"></label>
        <label>Author or team<input id="ex-author" maxlength="64" placeholder="Your name or team" value="${h(author)}"></label>
        <label>Notes (optional)<textarea id="ex-notes" rows="2" maxlength="500" placeholder="What should the next developer try?">${h(notes)}</textarea></label>
      </div>
      <div class="ex-picker">
        <select id="ex-source" aria-label="Local item">${sources
          .map(
            ([type, name], i) =>
              `<option value="${i}" ${i === source ? 'selected' : ''}>${h(type)} · ${h(name)}</option>`,
          )
          .join('')}</select>
        ${button('add', 'Add item', 'plus')}${button('add-files', 'Add files', 'fileup')}
        <input type="file" id="ex-files" accept=".json,application/json" multiple hidden>
      </div>
      <p>Drop JSON files here or choose them above. Mix up to ${MAX_ITEMS} recipes, cases and scenarios.</p>
      ${storageWarning ? `<p>${storageWarning}</p>` : ''}
    </section>`;
  }

  function addFiles(files) {
    return run(async () => {
      if (!files.length) return;
      if (files.length > MAX_ITEMS || files.reduce((n, f) => n + f.size, 0) > MAX_BYTES * 4)
        throw Error('Select up to 24 files and 1 MiB total per batch.');
      const raw = await Promise.all(files.map(readFile));
      if (root.isConnected) add(raw.flatMap((value) => value.items ?? [value]));
    });
  }

  function render() {
    const { editing, pack } = state;
    root.innerHTML = `<div class="page-title"><div><h1>Exchange</h1>
        <p>Pass a project to another developer in one JSON file.</p></div>
        <div class="row wrap">
          ${button('open-pack', 'Open pack', 'fileup')}
          <input type="file" id="ex-pack-file" accept=".json,application/json" hidden>
          ${
            editing
              ? button(
                  'back',
                  state.origin === 'demo'
                    ? 'View example'
                    : state.origin === 'received'
                      ? 'View received pack'
                      : 'View shared pack',
                  'left',
                )
              : button('build', draft().items.length ? 'Continue draft' : 'Build a pack', 'plus', 'blue')
          }
        </div></div>
      <p id="ex-notice" role="status"></p>
      ${editing ? editor() : shelf() + preview(pack)}
      <div id="ex-items"></div>
      <div class="row wrap spread ex-foot"><p>${offline ? 'Offline · ' : ''}Files stay in this tab. Review all fields before sharing. Export before reloading.</p>
      ${!editing && state.origin !== 'demo' ? button('example', 'View example', '', 'plain') : ''}</div>`;
    drawItems();
    if ($('shelf'))
      $('shelf').onchange = () => {
        const origin = $('shelf').value;
        if (origin === state.origin) return;
        const selectedPack =
          origin === 'demo' ? demo : origin === 'received' ? state.received : shared[Number(origin)];
        Object.assign(state, { origin, pack: selectedPack, selected: 0 });
        render();
        $('shelf').focus({ preventScroll: true });
      };
    if (editing) {
      for (const field of ['title', 'author', 'notes']) {
        $(field).oninput = () => {
          draft()[field] = $(field).value;
        };
      }
      $('source').onchange = () => {
        source = Number($('source').value);
      };
      $('files').onchange = (event) => {
        const files = [...event.target.files];
        event.target.value = '';
        addFiles(files);
      };
    }
    $('pack-file').onchange = (event) =>
      run(async () => {
        const file = event.target.files[0];
        event.target.value = '';
        if (!file) return;
        const input = await readFile(file);
        if (input.schema !== PACK_SCHEMA)
          throw Error('Choose a project pack. Add individual files in Build a pack.');
        if (!root.isConnected) return;
        Object.assign(state, {
          pack: input,
          received: input,
          origin: 'received',
          selected: 0,
          editing: false,
        });
        render();
        say('All checksums match. Review the items before opening them.');
      });
  }

  function drawItems() {
    const old = root.querySelector('.ex-list');
    const top = old?.scrollTop || 0;
    $('items').innerHTML = inventory(items(), index(), state.editing, casebook, recipes);
    const list = root.querySelector('.ex-list');
    if (list) {
      list.scrollTop = top;
      const selected = list.querySelector('[aria-pressed="true"]').getBoundingClientRect();
      const bounds = list.getBoundingClientRect();
      if (selected.top < bounds.top) list.scrollTop += selected.top - bounds.top;
      else if (selected.bottom > bounds.bottom) list.scrollTop += selected.bottom - bounds.bottom;
    }
  }

  root.ondragover = (event) => {
    if (!state.editing || !event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    root.classList.add('ex-dropping');
  };
  root.ondragleave = (event) => {
    if (!root.contains(event.relatedTarget)) root.classList.remove('ex-dropping');
  };
  root.ondrop = (event) => {
    if (!state.editing) return;
    event.preventDefault();
    root.classList.remove('ex-dropping');
    addFiles([...event.dataTransfer.files]);
  };
  root.onclick = (event) => {
    const b = event.target.closest('button');
    if (!b || b.disabled || root.inert) return;
    const item = items()[index()];
    if (b.hasAttribute('data-ex-item')) {
      select(Number(b.dataset.exItem));
      drawItems();
      root.querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
      return;
    }
    switch (b.id) {
      case 'ex-open-pack':
        return $('pack-file').click();
      case 'ex-add-files':
        return $('files').click();
      case 'ex-fork':
        return fork(state.pack);
      case 'ex-propose':
        return run(async()=>{
          const {title,author,notes,items}=draft();
          const head=await buildPack({title:title.trim(),author:author.trim(),notes:notes.trim(),items});
          if(root.isConnected)fork(state.pack,head);
        });
      case 'ex-back':
        state.editing = false;
        return render();
      case 'ex-build':
        state.editing = true;
        return render();
      case 'ex-example':
        Object.assign(state, { pack: demo, origin: 'demo', selected: 0 });
        return render();
      case 'ex-download':
        return download(packName(state.pack), state.pack);
      case 'ex-extract':
        return download(item.kind + '-' + item.sha256.slice(0, 10) + '.json', item.data);
      case 'ex-include':
        return add([item]);
      case 'ex-remix':
        if (!draft().title && !draft().items.length) draft().title = state.pack.title;
        return add(state.pack.items);
      case 'ex-clear':
        if (window.confirm('Clear this draft and its item list?')) {
          state.draft = blank();
          select(0);
          render();
        }
        return;
      case 'ex-remove':
        draft().items.splice(index(), 1);
        select(Math.max(0, Math.min(index(), items().length - 1)));
        render();
        say('Removed ' + describe(item).name + ' from this draft.');
        return;
      case 'ex-add':
        return run(async () => add([await makeItem(sources[source][2])]));
      case 'ex-open-item':
        return run(() =>
          item.kind === 'cases'
            ? openItem('replay', structuredClone(item.data.release.scenario))
            : openItem(item.kind, structuredClone(item.data)),
        );
      case 'ex-save':
        return run(() => openItem('cases', structuredClone(item.data)));
      case 'ex-export':
        return run(async () => {
          const { title, author, notes, items } = draft();
          const pack = await buildPack({
            title: title.trim(),
            author: author.trim(),
            notes: notes.trim(),
            items,
          });
          if (!root.isConnected) return;
          download(packName(pack), pack);
          say(
            'Exported ' +
              count(pack.items) +
              '. Share this checksum separately to verify the pack. SHA-256 ' +
              pack.sha256,
          );
        });
    }
  };
  if(incoming?.schema===PACK_SCHEMA){
    const pack=await verifyPack(incoming);
    if(!root.isConnected)return;
    Object.assign(state,{pack,received:pack,origin:'received',selected:0,editing:false});
    render();
    say('Opened a candidate pack. Your draft is still separate.');
  }else if (incoming) {
    const item=await makeItem(incoming);
    if (root.isConnected) add([item]);
  } else render();
}

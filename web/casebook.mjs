import { caseStorage } from './case-storage.mjs';
import {
  MAX_SAVED,
  MAX_FILE,
  LICENSES,
  checkAddition,
  packageRelease,
  readEvents,
  readSaved,
  reference,
  serializeSaved,
  starterRows,
  verifyPackage,
} from '../replay/casebook.mjs';
import { validateCase } from '../replay/model.mjs';
import { simulatePair } from '../replay/reduce.mjs';

const key = 'qnx-hub.casebook.v1';
const sources = { starter: 'Starter', local: 'Created here', import: 'Imported' };

function element(tag, className, ...children) {
  const node = document.createElement(tag);
  node.className = className;
  node.append(...children);
  return node;
}

const row = (...children) => element('div', 'row wrap', ...children);
const text = (value) => element('p', 'cb-small', value);

function button(id, title, action, className = '') {
  const node = element('button', className, title);
  node.type = 'button';
  if (id) node.id = 'cb-' + id;
  node.addEventListener('click', action);
  return node;
}

function input(id, value, maxLength, tag = 'input') {
  const node = element(tag, '');
  node.id = 'cb-' + id;
  node.value = value;
  if (maxLength) node.maxLength = maxLength;
  return node;
}

function download(bundle) {
  const { scenario, version } = bundle.release;
  const link = element('a', '');
  link.download = scenario.id + '-v' + version + '.casebook.json';
  link.href = URL.createObjectURL(
    new Blob([JSON.stringify(bundle, null, 2) + '\n'], { type: 'application/json' }),
  );
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

function preview(scenario) {
  const { legacy, fixed } = simulatePair(scenario);
  const panel = element('section', 'cb-model');
  const first = legacy.firstMismatch;
  panel.append(
    element('div', 'cb-caption', 'Model preview'),
    element('h3', '', first ? 'First mismatch at event ' + first : 'Both versions agree'),
  );
  const strip = element('div', 'cb-trace');
  scenario.events.forEach(({ generation, sequence, value }, index) => {
    const old = legacy.actual[index];
    const current = fixed.actual[index];
    const cell = element(
      'div',
      'cb-point' + (old !== current ? ' cb-mismatch' : ''),
      element('span', '', '#' + (index + 1)),
      element('strong', '', String(old)),
      element('strong', '', String(current)),
    );
    cell.title = `Session ${generation} · Message ${sequence} · Input ${value}`;
    strip.append(cell);
  });
  strip.tabIndex = 0;
  strip.setAttribute('aria-label', 'Event number, legacy value and fixed value in arrival order');
  panel.append(
    element(
      'div',
      'cb-values',
      element(
        'div',
        'cb-axis',
        element('span', '', 'Event'),
        element('span', '', 'Legacy'),
        element('span', '', 'Fixed'),
      ),
      strip,
    ),
    text('Simulated display values. Run the C implementations on a local Hub to collect evidence.'),
  );
  return panel;
}

function eventTable(scenario) {
  const columns = ['Event', 'Session', 'Message', 'Value'];
  const head = element('tr', '', ...columns.map((label) => element('th', '', label)));
  const body = element('tbody', '');
  scenario.events.forEach(({ generation, sequence, value }, i) => {
    const cells = [i + 1, generation, sequence, value].map((number) =>
      element('td', '', String(number)),
    );
    body.append(element('tr', '', ...cells));
  });
  const table = element('table', '', element('thead', '', head), body);
  table.setAttribute('aria-label', 'Input events in arrival order');
  return element(
    'details',
    '',
    element('summary', '', 'Input sequence'),
    element('div', 'cb-table', table),
  );
}

export async function mountCasebook({ main, openReplay, pending, incoming }) {
  const root = element('div', 'cb');
  main.replaceChildren(root);
  const starters = await starterRows();
  let saved = [];
  let snapshot;
  let locked = false;
  const all = () => [...saved, ...starters];
  let selected = starters[0];

  const notice = element('p', 'cb-notice');
  notice.setAttribute('role', 'status');
  const warning = element('p', 'cb-warning');
  const say = (message = '', error = false) => {
    notice.textContent = message;
    notice.classList.toggle('cb-error', error);
  };
  const storage = caseStorage();
  if (storage.temporary)
    warning.textContent =
      'Browser storage is unavailable. Export a copy before reloading or closing this page.';
  try {
    snapshot = storage.getItem(key);
    saved = await readSaved(snapshot ?? '[]', starters);
    selected = saved[0] || selected;
  } catch {
    locked = true;
    warning.textContent =
      'Saved releases are unavailable or invalid. Showing starters only. Your browser data is unchanged.';
  }

  const search = input('search', '', 120);
  search.type = 'search';
  search.placeholder = 'Search cases, authors or IDs';
  search.setAttribute('aria-label', 'Search cases, authors or IDs');
  const list = element('div', 'cb-list');
  const count = element('div', 'cb-caption');
  const sidebar = element('aside', 'cb-card cb-sidebar', search, count, list);
  const detail = element('section', 'cb-card cb-detail');
  detail.tabIndex = -1;
  const grid = element('div', 'cb-grid', sidebar, detail);

  function renderList() {
    const query = search.value.toLowerCase().trim();
    const matches = all().filter(({ source, bundle: { release: r } }) =>
      [r.title, r.author, r.scenario.id, r.notes, r.license, sources[source], 'v' + r.version]
        .join(' ')
        .toLowerCase()
        .includes(query),
    );
    list.replaceChildren();
    count.textContent = `${matches.length} ${matches.length === 1 ? 'release' : 'releases'} · ${saved.length}/${MAX_SAVED} saved here`;
    if (!matches.length) list.append(text('No releases match this search.'));
    for (const item of matches) {
      const r = item.bundle.release;
      const choose = button(
        '',
        r.title,
        () => {
          say();
          show(item);
        },
        'cb-item',
      );
      choose.append(
        element(
          'span',
          '',
          `${sources[item.source]} · v${r.version} · ${r.scenario.events.length} events`,
        ),
      );
      choose.setAttribute('aria-pressed', String(item === selected));
      list.append(choose);
    }
  }
  search.addEventListener('input', renderList);

  function persist(next) {
    if (locked) throw Error('Storage is unavailable. No changes saved.');
    const json = serializeSaved(next);
    if (storage.getItem(key) !== snapshot)
      throw Error('Your casebook changed in another tab. Reload before saving.');
    storage.setItem(key, json);
    snapshot = json;
    saved = next;
  }

  function add(bundle, source) {
    checkAddition(all(), bundle);
    const item = { bundle, source };
    persist([item, ...saved]);
    search.value = '';
    show(item);
    say(
      source === 'import'
        ? 'Imported and checked the file fingerprint.'
        : storage.temporary
          ? 'Saved for this page only.'
          : 'Saved in this browser.',
    );
  }

  function show(item, focus = true) {
    selected = item;
    grid.hidden = false;
    actions.hidden = false;
    const { bundle, source } = item;
    const r = bundle.release;
    const { id } = r.scenario;
    renderList();
    const buttons = row(
      button('open', 'Open in Replay', () => openReplay(validateCase(r.scenario)), 'blue'),
      button('fork', 'Fork case', () => edit('fork', r.scenario, bundle)),
      button('export', 'Export JSON', () => download(bundle)),
    );
    const latest = all().find(
      (x) => x.bundle.release.scenario.id === id && x.bundle.release.version > r.version,
    );
    if (
      source !== 'starter' &&
      !latest &&
      !starters.some((x) => x.bundle.release.scenario.id === id)
    ) {
      buttons.append(button('revise', 'New version', () => edit('revision', r.scenario, bundle)));
    }
    detail.replaceChildren(
      element('div', 'cb-caption', `${sources[source]} · ${id} · v${r.version}`),
      element('h2', '', r.title),
      text(`${r.author} · ${r.license}`),
      element('p', 'cb-notes', r.notes || 'No notes supplied.'),
      buttons,
      preview(r.scenario),
    );
    if (r.parent) {
      const parent = all().find((x) => x.bundle.sha256 === r.parent.sha256);
      const name = `${r.parent.id} v${r.parent.version}`;
      detail.append(
        row(
          text(r.version === 1 ? 'Forked from' : 'Previous release'),
          parent
            ? button(
                'parent',
                name,
                () => {
                  search.value = '';
                  show(parent);
                },
                'cb-link',
              )
            : text(name + ' · parent unavailable here'),
        ),
      );
    }
    const identity = element(
      'details',
      'cb-fingerprint',
      element('summary', '', 'Release fingerprint'),
      element('code', '', 'SHA-256 ' + bundle.sha256),
      text(
        'The fingerprint checks file consistency. Authors, licenses and ancestry are self-declared.',
      ),
    );
    if (r.parent) identity.append(element('code', '', 'Parent SHA-256 ' + r.parent.sha256));
    detail.append(eventTable(r.scenario), identity);
    if (source !== 'starter') {
      const remove = button(
        'remove',
        'Remove from this browser',
        () => {
          const cancel = button('', 'Cancel', () => show(item));
          const confirm = button(
            'confirm-remove',
            'Remove release',
            () => {
              try {
                persist(saved.filter((x) => x !== item));
                search.value = '';
                show(all()[0]);
                say('Removed this release. Other versions and forks are unchanged.');
              } catch (error) {
                say(error.message, true);
              }
            },
            'cb-delete',
          );
          remove.replaceWith(row(text('Remove this saved copy?'), confirm, cancel));
          cancel.focus();
        },
        'cb-link cb-delete',
      );
      detail.append(remove);
    }
    if (focus) detail.focus();
  }

  function unusedId(id) {
    for (let i = 1; ; i++) {
      const suffix = '-fork' + (i === 1 ? '' : '-' + i);
      const candidate = id.slice(0, 48 - suffix.length).replace(/-$/, '') + suffix;
      if (!all().some((x) => x.bundle.release.scenario.id === candidate)) return candidate;
    }
  }

  function edit(mode, scenario, base = null) {
    say();
    actions.hidden = true;
    const previous = base?.release;
    const revision = mode === 'revision';
    const form = element('form', 'cb-form cb-card');
    const proposed = previous?.title || scenario.id.replaceAll('-', ' ');
    const title = input(
      'title',
      base && !revision && proposed.length <= 73 ? proposed + ' · fork' : proposed,
      80,
    );
    const id = input('id', base && !revision ? unusedId(scenario.id) : scenario.id, 48);
    id.readOnly = revision;
    const version = input('version', String(revision ? previous.version + 1 : 1));
    version.readOnly = true;
    const author = input('author', revision ? previous.author : 'Local contributor', 60);
    const license = input('license', '', null, 'select');
    for (const name of LICENSES) license.append(element('option', '', name));
    license.value = previous?.license ?? 'Unspecified';
    const notes = input('notes', previous?.notes || '', 500, 'textarea');
    notes.rows = 3;
    const events = input(
      'events',
      scenario.events.map((e) => [e.generation, e.sequence, e.value].join(' ')).join('\n'),
      4096,
      'textarea',
    );
    events.rows = 9;
    events.spellcheck = false;
    const field = (name, control) => element('label', '', name, control);
    const fields = element(
      'div',
      'cb-fields',
      field('Case title', title),
      element('div', 'cb-split', field('Case ID', id), field('Version', version)),
      field('Author', author),
      field('License', license),
      field('Notes', notes),
    );
    const eventFields = element(
      'div',
      'cb-fields',
      field('Events in arrival order', events),
      text(
        'One row per event, up to 64. Separate the session (1–999), message (1–999) and value (0–99) with spaces.',
      ),
    );
    const submit = element('button', 'blue', 'Save case');
    submit.id = 'cb-save';
    submit.type = 'submit';
    const errorText = element('p', 'cb-error');
    errorText.setAttribute('role', 'alert');
    form.append(
      element(
        'h2',
        '',
        revision
          ? 'New version'
          : base
            ? 'Fork case'
            : mode === 'pending'
              ? 'Save from Replay'
              : 'New case',
      ),
      text(
        base
          ? `Based on ${previous.scenario.id} v${previous.version}. The original stays unchanged.`
          : 'Choose a unique lowercase ID. Hyphens are allowed between words.',
      ),
      element('div', 'cb-columns', fields, eventFields),
      text(
        'Exports include all fields and the parent reference. Keep sensitive data out of shared files.',
      ),
      errorText,
      row(
        submit,
        button('cancel', 'Cancel', () => {
          form.remove();
          show(selected);
        }),
      ),
    );
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      submit.disabled = true;
      try {
        const bundle = await packageRelease({
          schema: 'qnx-hub/casebook-v1',
          title: title.value.trim(),
          author: author.value.trim(),
          notes: notes.value.trim(),
          license: license.value,
          version: Number(version.value),
          parent: base ? reference(base) : null,
          scenario: {
            schema: scenario.schema,
            id: id.value.trim(),
            events: readEvents(events.value),
          },
        });
        if (!form.isConnected) return;
        add(bundle, 'local');
        form.remove();
      } catch (error) {
        errorText.textContent = error.message;
      } finally {
        submit.disabled = false;
      }
    });
    grid.hidden = true;
    root.insertBefore(form, grid);
    title.focus();
  }

  const file = input('file', '');
  file.type = 'file';
  file.accept = '.json,application/json';
  file.hidden = true;
  file.addEventListener('change', async () => {
    const chosen = file.files[0];
    if (!chosen) return;
    file.value = '';
    try {
      if (chosen.size > MAX_FILE) throw Error('Choose a casebook JSON file up to 32 KiB.');
      const bundle = await verifyPackage(JSON.parse(await chosen.text()));
      if (root.isConnected && !grid.hidden) add(bundle, 'import');
    } catch (error) {
      say(error instanceof SyntaxError ? 'Choose a valid JSON file.' : error.message, true);
    }
  });
  const actions = row(
    button('import', 'Import JSON', () => file.click()),
    file,
    button(
      'new',
      'New case',
      () =>
        edit('new', {
          schema: 'qnx-hub/replay-v1',
          id: 'my-case',
          events: readEvents('1 1 3\n2 1 7\n1 2 4'),
        }),
      'blue',
    ),
  );
  root.append(
    element(
      'div',
      'page-title',
      element(
        'div',
        '',
        element('h1', '', 'Casebook'),
        element(
          'p',
          '',
          'Save a regression, fork its event sequence and pass the case to another developer.',
        ),
      ),
      actions,
    ),
    warning,
    notice,
    grid,
    element(
      'p',
      'cb-privacy',
      storage.temporary
        ? 'Cases on this page are temporary.'
        : 'Saved only in this browser at this address. Export a copy before clearing site data. Use Replay to check a case before sharing it.',
    ),
  );
  show(selected, false);
  if (incoming) {
    try {
      const bundle = await verifyPackage(incoming);
      if (!root.isConnected) return;
      const existing = all().find((item) => item.bundle.sha256 === bundle.sha256);
      if (existing) {
        show(existing, false);
        say('This release is already in your Casebook.');
      } else {
        checkAddition(all(), bundle);
        const commit = button(
          'accept',
          'Save release',
          () => {
            try {
              add(bundle, 'import');
              previewBox.remove();
            } catch (error) {
              say(error.message, true);
            }
          },
          'blue',
        );
        const previewBox = element(
          'section',
          'cb-card cb-detail',
          element('h2', '', bundle.release.title),
          text('From Exchange · ' + bundle.release.author + ' · ' + bundle.release.license),
          text(bundle.release.notes),
          preview(bundle.release.scenario),
          row(
            commit,
            button('decline', 'Cancel', () => previewBox.remove()),
          ),
        );
        root.insertBefore(previewBox, grid);
      }
    } catch (error) {
      say(error.message, true);
    }
  }
  if (pending) {
    try {
      const scenario = validateCase(pending);
      const base = all().find((item) => item.bundle.release.scenario.id === scenario.id);
      edit('pending', scenario, base?.bundle);
    } catch (error) {
      say(error.message, true);
    }
  }
}

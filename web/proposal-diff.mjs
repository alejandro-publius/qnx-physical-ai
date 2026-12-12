import { diffPacks } from './proposal.mjs';
import { impact } from './impact.mjs';
import { icon } from './icons.mjs';
import { devices } from './studio-sources.mjs';

const tools = {
  recipe: ['Builder', 'builder'],
  cases: ['Replay', 'book'],
  replay: ['Replay', 'activity'],
  device: ['Hardware lab', 'chip'],
  scheduler: ['Playground', 'clock'],
  twin: ['Conveyor', 'branch'],
  bench: ['Displays', 'chip'],
};

export function itemName({ kind, data }) {
  switch (kind) {
    case 'recipe':
      return data.name;
    case 'cases':
      return data.release.title;
    case 'replay':
      return data.id;
    case 'device':
      return devices[data.device].name;
    case 'scheduler':
      return data.experiment === 'inversion' ? 'Priority inversion' : 'Preemption';
    case 'twin':
      return data.policy === 'fifo' ? 'FIFO routing' : 'Tracked routing';
    case 'bench':
      return 'Segment ' + data.segment.toUpperCase() + ' stuck ' + data.stuck;
  }
}

// Align ordered inputs so removing a Replay event doesn't make every later
// event look edited. Verified lists are bounded at 64 entries. The table holds
// the edit distance between each pair of suffixes, with replacements costing 1.
function alignedIndices(before, after) {
  const left = before.map((value) => JSON.stringify(value));
  const right = after.map((value) => JSON.stringify(value));
  const m = left.length,
    n = right.length;
  const cost = Array.from({ length: m + 1 }, () => Array(n + 1));
  for (let i = m; i >= 0; i--) {
    for (let j = n; j >= 0; j--) {
      if (i === m) cost[i][j] = n - j;
      else if (j === n) cost[i][j] = m - i;
      else if (left[i] === right[j]) cost[i][j] = cost[i + 1][j + 1];
      else cost[i][j] = 1 + Math.min(cost[i + 1][j], cost[i][j + 1], cost[i + 1][j + 1]);
    }
  }
  const pairs = [];
  let i = 0,
    j = 0;
  while (i < m || j < n) {
    if (i < m && j < n && left[i] === right[j]) {
      i++;
      j++;
    } else if (i < m && cost[i][j] === 1 + cost[i + 1][j]) pairs.push([i++, null]);
    else if (j < n && cost[i][j] === 1 + cost[i][j + 1]) pairs.push([null, j++]);
    else pairs.push([i++, j++]);
  }
  return pairs;
}

// Match one-based positions in the tool previews. Preserve exact JSON types,
// including the distinction between an absent field and a null value.
export function changedFields(before, after) {
  const rows = [];
  const lists = { events: 'Event', 'release.scenario.events': 'Event', steps: 'Step', tasks: 'Task' };
  const missingOrObject = (value) => value === undefined || (value !== null && typeof value === 'object');
  function visit(left, right, label, separator = '.') {
    if (left === right) return;
    if (Object.hasOwn(lists, label)) {
      for (const [i, j] of alignedIndices(left ?? [], right ?? [])) {
        const position = i !== null && j !== null && i !== j ? i + 1 + ' → ' + (j + 1) : (i ?? j) + 1;
        visit(left?.[i], right?.[j], lists[label] + ' ' + position, ' · ');
      }
      return;
    }
    if (missingOrObject(left) && missingOrObject(right)) {
      const keys = new Set([...Object.keys(left ?? {}), ...Object.keys(right ?? {})]);
      if (keys.size || (left && right)) {
        for (const key of keys) {
          visit(left?.[key], right?.[key], label ? label + separator + key : key);
        }
        return;
      }
    }
    rows.push({ label, before: JSON.stringify(left), after: JSON.stringify(right) });
  }
  visit(before, after, '');
  return rows;
}

function element(tag, className, value) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value !== undefined) node.textContent = value;
  return node;
}

function symbol(name) {
  return document.createRange().createContextualFragment(icon(name, 17));
}

function comparison(rows, metrics = false) {
  const table = element('table', metrics ? 'pd-metrics' : 'pd-fields');
  const head = table.createTHead().insertRow();
  for (const label of [metrics ? 'Metric' : 'Field', 'Before', 'After']) {
    const column = element('th', '', label);
    column.scope = 'col';
    head.append(column);
  }
  const body = table.createTBody();
  const trends = { better: 'Better', worse: 'Worse', same: 'Same', changed: 'Changed' };
  for (const { label, before, after, trend } of rows) {
    const row = body.insertRow();
    const field = element('th', '', label);
    field.scope = 'row';
    row.append(field);
    for (const value of [before, after]) {
      const cell = row.insertCell();
      if (value === undefined) cell.append(element('span', 'pd-absent', 'Absent'));
      else cell.append(element('span', 'pd-value', value));
    }
    if (metrics) {
      row.dataset.trend = trend;
      row.lastElementChild.append(' ', element('span', 'pd-trend', trends[trend]));
    }
  }
  return table;
}

function sources({ before, after }) {
  const details = element('details', 'pd-source');
  const columns = element('div', 'pd-columns');
  for (const [label, item] of [
    ['Before', before],
    ['After', after],
  ]) {
    const side = element('div');
    side.append(element('strong', '', label));
    if (item) {
      const pre = element('pre', '', JSON.stringify(item.data, null, 2));
      pre.setAttribute('aria-label', label + ' input JSON');
      pre.tabIndex = 0;
      side.append(element('code', '', 'SHA-256 ' + item.sha256), pre);
    } else side.append(element('p', '', 'Absent from this pack.'));
    columns.append(side);
  }
  details.append(element('summary', '', 'Input JSON and item checksums'), columns);
  return details;
}

function inspect(row, report, openItem) {
  const { kind, change, from, to, before, after } = row;
  const panel = element('article', 'pd-inspector');
  const top = element('div', 'pd-top');
  const title = element('div');
  const position = before && after && from !== to ? from + 1 + ' → ' + (to + 1) : (to ?? from) + 1;
  title.append(
    element('div', 'pd-kicker', tools[kind][0] + ' · Item ' + position),
    element('h2', '', report.title),
  );
  const actions = element('div', 'pd-actions');
  const message = element('p', 'pd-error');
  message.setAttribute('role', 'alert');
  for (const [side, item] of [
    ['before', before],
    ['after', after],
  ]) {
    if (!item) continue;
    const button = element('button', '', 'Open ' + side);
    button.type = 'button';
    button.dataset.diffOpen = side;
    button.title = 'Open ' + side + ' in ' + tools[kind][0];
    button.append(symbol('arrow'));
    button.onclick = async () => {
      button.disabled = true;
      message.textContent = '';
      try {
        if (kind === 'cases') await openItem('replay', structuredClone(item.data.release.scenario));
        else await openItem(kind, structuredClone(item.data));
      } catch (error) {
        message.textContent = error.message;
      } finally {
        button.disabled = false;
      }
    };
    actions.append(button);
  }
  top.append(title, actions);
  panel.append(
    top,
    message,
    element('p', 'pd-summary', report.summary),
    element('p', 'pd-evidence', report.source),
  );
  if (report.metrics.length) panel.append(comparison(report.metrics, true));
  if (report.concerns.length) {
    const concerns = element('div', 'pd-concerns');
    const heading = element('strong', '', 'Review points');
    heading.prepend(symbol('info'));
    const list = element('ul');
    for (const issue of report.concerns) list.append(element('li', '', issue));
    concerns.append(heading, list);
    panel.append(concerns);
  }
  const fields = changedFields(before?.data, after?.data);
  if (fields.length) {
    const table = comparison(fields);
    panel.append(element('h3', '', 'Input changes'));
    if (fields.length > 10) {
      const scroller = element('div', 'pd-scroll');
      scroller.setAttribute('role', 'region');
      scroller.setAttribute('aria-label', 'Input changes');
      scroller.tabIndex = 0;
      scroller.append(table);
      panel.append(scroller);
    } else panel.append(table);
  } else {
    panel.append(
      element(
        'p',
        'pd-match',
        change === 'moved' ? 'The input fields match. The pack order changed.' : 'The input fields match.',
      ),
    );
  }
  panel.append(sources(row));
  return panel;
}

export function mountDiff({ main, proposal, reference, openItem }) {
  const { base, head } = proposal;
  const rows = diffPacks(base, head);
  const changed = rows.filter((row) => row.change !== 'unchanged');
  const unchanged = rows.length - changed.length;
  const root = element('section', 'proposal-diff');
  root.setAttribute('aria-label', 'Pack comparison');
  const grid = element('div', 'pd-grid');
  const sidebar = element('section', 'pd-sidebar');
  const heading = element('div', 'pd-heading');
  const toggle = element('input');
  toggle.type = 'checkbox';
  toggle.dataset.diffUnchanged = '';
  const filter = element('label');
  filter.append(toggle, 'Show unchanged (' + unchanged + ')');
  heading.append(element('h3', '', changed.length + ' changed'));
  if (unchanged) heading.append(filter);
  const list = element('div', 'pd-list');
  list.setAttribute('role', 'group');
  list.setAttribute('aria-label', 'Select an input');
  const detail = element('div', 'pd-detail');
  const status = element('p', 'pd-status');
  status.setAttribute('role', 'status');

  const initial =
    changed.find((row) => row.change === 'modified') ??
    changed.find((row) => row.change === 'added') ??
    changed[0];
  let selected;
  function select(row) {
    selected = row;
    for (const [index, button] of buttons.entries()) {
      button.setAttribute('aria-pressed', String(rows[index] === row));
    }
    const report = impact(row.before, row.after, reference);
    detail.replaceChildren(inspect(row, report, openItem));
    status.textContent = report.title + '. ' + report.summary;
  }
  const buttons = rows.map((row, index) => {
    const button = element('button');
    button.type = 'button';
    button.dataset.diffItem = index;
    button.dataset.kind = row.kind;
    button.dataset.change = row.change;
    const glyph = element('span', 'pd-glyph');
    glyph.append(symbol(tools[row.kind][1]));
    const name = element('span', 'pd-name', itemName(row.after ?? row.before));
    const description = element('small', '', 'Item ' + ((row.to ?? row.from) + 1) + ' · ');
    description.append(element('span', '', row.change));
    name.append(description);
    button.append(glyph, name);
    button.onclick = () => select(row);
    list.append(button);
    return button;
  });
  function filterList() {
    buttons.forEach((button) => {
      button.hidden = !toggle.checked && button.dataset.change === 'unchanged';
    });
    if (!selected || (!toggle.checked && selected.change === 'unchanged')) select(initial);
    const active = buttons[rows.indexOf(selected)];
    if (active.offsetTop < list.scrollTop) list.scrollTop = active.offsetTop;
    else if (active.offsetTop + active.offsetHeight > list.scrollTop + list.clientHeight)
      list.scrollTop = active.offsetTop + active.offsetHeight - list.clientHeight;
  }
  toggle.onchange = filterList;
  list.onkeydown = (event) => {
    const visible = buttons.filter((button) => !button.hidden);
    const index = visible.indexOf(event.target);
    const next = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: visible.length - 1 };
    if (!Object.hasOwn(next, event.key) || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const button = visible[next[event.key]];
    button?.focus();
    button?.click();
  };
  sidebar.append(heading, list);
  grid.append(sidebar, detail);
  root.append(status, grid);
  const metadata = ({ title, author, notes }) => ({ title, author, notes });
  const edits = changedFields(metadata(base), metadata(head));
  if (edits.length) {
    const details = element('details', 'pd-pack');
    details.append(element('summary', '', 'Pack details · ' + edits.length + ' changed'), comparison(edits));
    root.append(details);
  }
  main.replaceChildren(root);
  filterList();
}

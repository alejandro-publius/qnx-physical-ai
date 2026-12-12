import { simulatePair } from '../replay/reduce.mjs';
import { warehouseSha } from './fork-examples.mjs';

// The separate review in scripts/replay-sensitivity.mjs covers one specific
// proposal changing event 3 from 9 to 5. Other edits have predicted verdicts.
const gateProposal = '8783694662c133cc38f60a0f51be8346053cd54282a375ebd2a07b3ad97c7e6a';

// Recompute every preview. The recording supplies aggregate cross-checks, not
// the output stream of a selected edit or a gate result for every edit.
export function exploreSensitivity(base, study) {
  const original = base?.items?.[0]?.data;
  function check(ok) {
    if (!ok) throw Error('Sensitivity study does not match the warehouse recording.');
  }
  check(
    base?.sha256 === warehouseSha &&
      base.items[0].kind === 'replay' &&
      original.id === 'shift-restart' &&
      study?.packSha256 === warehouseSha &&
      study.schema === 'qnx-hub/replay-sensitivity-v1' &&
      study.scenarioId === original.id &&
      study.source === 'host-c',
  );
  const stream = original.events.map((e) => [e.generation, e.sequence, e.value]);
  check(JSON.stringify(stream) === '[[1,1,8],[2,1,5],[1,2,9],[2,2,6]]');
  const edits = [];
  for (const [index, { value: before }] of original.events.entries()) {
    for (let n = -1; n < 100; n++) {
      if (n === before) continue;
      const after = n === -1 ? null : n;
      const scenario = structuredClone(original);
      if (after === null) scenario.events.splice(index, 1);
      else scenario.events[index].value = after;
      const { legacy, fixed } = simulatePair(scenario);
      const blocked = !fixed.passed || legacy.passed || after === null;
      edits.push({ event: index + 1, before, after, scenario, legacy, fixed, blocked });
    }
  }
  function verify(group, count) {
    check(
      count?.mutations === group.length &&
        count.fixedPass === group.filter((e) => e.fixed.passed).length &&
        count.legacyLost === group.filter((e) => e.legacy.passed).length &&
        count.blocked === group.filter((e) => e.blocked).length,
    );
  }
  verify(edits, study.total);
  verify(
    edits.filter((e) => e.after === null),
    study.deletions,
  );
  verify(
    edits.filter((e) => e.after !== null),
    study.substitutions,
  );
  const losses = edits.filter((e) => e.legacy.passed);
  check(
    losses.length === study.losses?.length &&
      losses.every(
        ({ event, before, after }, i) =>
          study.losses[i]?.event === event &&
          study.losses[i].before === before &&
          study.losses[i].after === after,
      ),
  );
  const host = study.host;
  check(
    host?.variants === 4 &&
      host.runs === edits.length * 4 &&
      host.gateRuns === 8 &&
      host.gateStatus === 'fail' &&
      host.gateBlockers?.length === 2 &&
      host.gateProposalSha256 === gateProposal,
  );
  return edits;
}

function el(tag, name, text) {
  const node = document.createElement(tag);
  if (name) node.className = name;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(text, click, id) {
  const node = el('button', '', text);
  node.type = 'button';
  if (id) node.id = 'sn-' + id;
  node.onclick = click;
  return node;
}

function label({ event, before, after }) {
  return 'Event ' + event + ' · ' + (after === null ? 'Delete' : before + ' → ' + after);
}

function output(original, edit) {
  const table = el('table', 'sn-output');
  const head = table.createTHead().insertRow();
  for (const name of ['Output', 'Original', 'Edited']) {
    const th = el('th', '', name);
    th.scope = 'col';
    head.append(th);
  }
  const body = table.createTBody();
  for (const [name, key] of [
    ['Expected', 'expected'],
    ['Legacy', 'legacy'],
    ['Fixed', 'fixed'],
  ]) {
    const row = body.insertRow();
    const th = el('th', '', name);
    th.scope = 'row';
    row.append(th);
    for (const run of [original, edit]) {
      const cell = row.insertCell();
      const expected = run.fixed.expected;
      const values = key === 'expected' ? expected : run[key].actual;
      values.forEach((value, index) => {
        if (index) cell.append(' ');
        const token = el('span', value === expected[index] ? '' : 'sn-miss', value);
        if (value !== expected[index]) token.title = 'Mismatch at event ' + (index + 1);
        cell.append(token);
      });
    }
  }
  return table;
}

export function mountSensitivity({ main, base, study, openItem, create, jsonFile }) {
  const edits = exploreSensitivity(base, study);
  const original = base.items[0].data;
  const baseline = simulatePair(original);
  const losses = edits.filter((e) => e.legacy.passed);
  const { total, host } = study;
  const root = el('section', 'sensitivity');
  const intro = el('div', 'sn-intro');
  intro.append(
    el('h2', '', total.legacyLost + ' of ' + total.mutations + ' edits hide the bug'),
    el(
      'p',
      '',
      'The fixed receiver passes all ' +
        total.fixedPass +
        ' edits. Two deletions and two value changes also make the legacy receiver look correct.',
    ),
  );
  const shortcuts = el('div', 'sn-losses');
  const lossButtons = losses.map((edit, i) => {
    const b = button(label(edit), () => select(edit));
    b.dataset.snLoss = i;
    shortcuts.append(b);
    return b;
  });
  intro.append(shortcuts);
  const layout = el('div', 'sn-layout');
  const controls = el('section', 'sn-controls');
  const events = el('div', 'sn-events');
  const eventButtons = original.events.map((item, i) => {
    const options = edits.filter((e) => e.event === i + 1);
    const b = button('Event ' + (i + 1), () => {
      if (current.event === i + 1) return;
      select(
        options.find((e) => e.legacy.passed && e.after !== null) ??
          options.find((e) => e.after === current.after) ??
          options.find((e) => e.after !== null),
      );
    });
    b.dataset.snEvent = i + 1;
    b.append(el('small', '', 'Value ' + item.value));
    events.append(b);
    return b;
  });
  const grid = el('div', 'sn-values');
  grid.setAttribute('role', 'group');
  grid.setAttribute('aria-label', 'Replacement value. Use arrow keys to move.');
  const choices = Array.from({ length: 100 }, (_, value) => {
    const b = button(value, () => select(options.get(value)));
    b.dataset.snValue = value;
    grid.append(b);
    return b;
  });
  const remove = button('', () => select(options.get(null)), 'delete');
  const caption = el('p', 'sn-caption');
  controls.append(el('h3', '', 'Choose an event'), events, caption, grid, remove);
  const panel = el('section', 'sn-result');
  const result = el('div');
  result.setAttribute('aria-live', 'polite');
  const actions = el('div', 'sn-actions');
  const error = el('p', 'sn-error');
  error.setAttribute('role', 'alert');
  async function run(callback) {
    actions.inert = true;
    error.textContent = '';
    try {
      await callback(structuredClone(current.scenario), current);
    } catch (e) {
      error.textContent = e.message;
    } finally {
      actions.inert = false;
    }
  }
  const propose = button(
    'Create change request',
    () =>
      run((scenario, edit) =>
        create(
          scenario,
          edit.after === null
            ? `Remove event ${edit.event} from the restart test.`
            : `Change event ${edit.event} from ${edit.before} to ${edit.after} in the restart test.`,
        ),
      ),
    'create',
  );
  propose.className = 'blue';
  actions.append(
    propose,
    button('Open in Replay', () => run((scenario) => openItem('replay', scenario)), 'open'),
  );
  const evidence = el('div', 'sn-evidence');
  evidence.append(
    el('strong', '', host.runs.toLocaleString('en-US') + ' recorded host C cross-checks'),
    el(
      'p',
      '',
      'For each edit, the scoreboard and platform receivers ran in both modes on the host. All outputs matched the model. No QNX target was used.',
    ),
    el(
      'p',
      '',
      total.blocked +
        ' predicted blocks across all edits. The review gate ran separately for event 3, 9 → 5, and blocked that change.',
    ),
  );
  if (jsonFile)
    evidence.append(button('Download study JSON', () => jsonFile('fork-sensitivity.json', study), 'study'));
  panel.append(result, actions, error, evidence);
  layout.append(controls, panel);
  root.append(intro, layout);
  let current, options;
  const pressed = (b, state) => b.setAttribute('aria-pressed', String(state));
  function select(edit) {
    const { event, before, after, legacy, blocked } = edit;
    current = edit;
    error.textContent = '';
    options = new Map(edits.filter((e) => e.event === event).map((e) => [e.after, e]));
    eventButtons.forEach((b, i) => pressed(b, i + 1 === event));
    lossButtons.forEach((b, i) => pressed(b, losses[i] === edit));
    const originalEvent = original.events[event - 1];
    caption.textContent = `Generation ${originalEvent.generation} · Sequence ${originalEvent.sequence}. Choose a new value. Amber hides the bug. Gray marks the original.`;
    choices.forEach((b, n) => {
      const option = options.get(n);
      b.disabled = n === before;
      b.tabIndex = n === (after ?? (before + 1) % 100) ? 0 : -1;
      b.classList.toggle('sn-hidden', Boolean(option?.legacy.passed));
      b.setAttribute(
        'aria-label',
        'Value ' +
          n +
          ', ' +
          (!option ? 'original value' : option.legacy.passed ? 'hides the bug' : 'reproduces the bug'),
      );
      pressed(b, n === after);
    });
    remove.textContent =
      'Delete event ' +
      event +
      ' · ' +
      (options.get(null).legacy.passed ? 'Hides the bug' : 'Reproduces the bug');
    pressed(remove, after === null);
    const explanation = legacy.passed
      ? after === null
        ? 'Removing this event erases the visible disagreement.'
        : 'The late update now carries the same count as the fresh one. Accepting it leaves no visible error.'
      : 'At event ' +
        legacy.firstMismatch +
        ' of the edited stream, legacy shows ' +
        legacy.actual[legacy.firstMismatch - 1] +
        ' instead of ' +
        legacy.expected[legacy.firstMismatch - 1] +
        '.';
    const confirmed = event === 3 && after === 5;
    const gate = confirmed
      ? 'Host gate confirmed a block for this edit.'
      : after === null
        ? 'Predicted block · Deleting an event reduces coverage.'
        : blocked
          ? 'Predicted block · The legacy mismatch disappears.'
          : 'No block predicted for this edit.';
    result.replaceChildren(
      el('div', 'sn-kicker', 'Browser model · ' + label(edit)),
      el('h2', '', legacy.passed ? 'The bug disappears from the test' : 'The test still exposes the bug'),
      el('p', '', explanation),
      output(baseline, edit),
      el('p', 'sn-gate' + (blocked ? ' sn-blocked' : ''), gate),
    );
  }
  grid.onkeydown = (e) => {
    const moves = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 10, ArrowUp: -10 };
    if (!Object.hasOwn(moves, e.key) || e.altKey || e.metaKey || e.ctrlKey) return;
    e.preventDefault();
    const delta = moves[e.key];
    let n = Number(e.target.dataset.snValue) + delta;
    if (choices[n]?.disabled) n += delta;
    if (choices[n]) {
      select(options.get(n));
      choices[n].focus();
    }
  };
  select(edits.find((e) => e.event === 3 && e.after === 5));
  main.replaceChildren(root);
}

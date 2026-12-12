// A review travels separately from its proposal. Each action points at the
// thread tips it saw, so merging older exports cannot undo new replies.
import { requireRecord } from '../replay/model.mjs';
import { verifyProposal } from './proposal.mjs';
import { caseStorage } from './case-storage.mjs';
import { itemName } from './proposal-diff.mjs';

export const REVIEW_SCHEMA = 'qnx-hub/review-notes-v1';
const MAX_BYTES = 256 * 1024;
const MAX_EVENTS = 200;
const MAX_FILES = 8;
const encoder = new TextEncoder();
const verdicts = ['comment', 'approve', 'request-changes'];
const fields = ['action', 'reviewer', 'body', 'target', 'parents', 'createdAt'];

async function digest(value) {
  const bytes = encoder.encode(JSON.stringify(value));
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
}

function list(value, min, max, label) {
  if (
    !Array.isArray(value) ||
    Object.getPrototypeOf(value) !== Array.prototype ||
    value.length < min ||
    value.length > max ||
    Reflect.ownKeys(value).length !== value.length + 1
  )
    throw Error(`Expected ${min} to ${max} entries in ${label}.`);
  return Array.from({ length: value.length }, (_, i) => {
    const entry = Object.getOwnPropertyDescriptor(value, i);
    if (!entry?.enumerable || !Object.hasOwn(entry, 'value')) throw Error(`Invalid ${label} entry.`);
    return entry.value;
  });
}

function text(value, name, max, optional = false, multiline = false) {
  if (
    typeof value !== 'string' ||
    (!value && !optional) ||
    value.length > max ||
    value !== value.trim() ||
    /[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029]/u.test(multiline ? value.replaceAll('\n', '') : value)
  )
    throw Error(`${name} must be plain text up to ${max} characters without surrounding spaces.`);
  return value;
}

function checkTarget(proposal, value) {
  if (value === null) return null;
  requireRecord(value, ['side', 'sha256'], 'review target');
  const { side, sha256 } = value;
  if (
    !['base', 'head'].includes(side) ||
    !proposal[side].items.some((item) => item.sha256 === sha256)
  )
    throw Error('Review target does not match an input on that side of the proposal.');
  return { side, sha256 };
}

function eventBody(proposal, value) {
  const { action, createdAt } = value;
  const parents = list(value.parents, 0, MAX_EVENTS, 'review parents');
  if (
    parents.some(
      (id, i) => typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(id) || (i && id <= parents[i - 1]),
    )
  )
    throw Error('Invalid or duplicate review parent.');
  if (!(parents.length ? ['reply', 'resolve', 'reopen'] : verdicts).includes(action))
    throw Error('Invalid review action for this thread.');
  if (
    typeof createdAt !== 'string' ||
    createdAt.length !== 24 ||
    !Number.isFinite(Date.parse(createdAt)) ||
    new Date(createdAt).toISOString() !== createdAt
  )
    throw Error('Invalid review timestamp.');
  const reviewer = text(value.reviewer, 'Reviewer name', 64);
  const stateChange = action === 'resolve' || action === 'reopen';
  const body = text(value.body, 'Review message', 2000, stateChange || action === 'approve', true);
  if (stateChange && body) throw Error('Use a reply to add a message.');
  return { action, reviewer, body, target: checkTarget(proposal, value.target), parents, createdAt };
}

// Validate links and transitions against the referenced history. A concurrent
// reply keeps a thread open even if another reviewer marked it resolved.
function group(events) {
  const index = new Map();
  const threads = [];
  for (const event of events) {
    if (index.has(event.sha256)) throw Error('Duplicate review entry.');
    const parents = event.parents.map((id) => index.get(id));
    const ancestors = new Set();
    let thread,
      depth = 0;
    if (!parents.length) {
      thread = { root: event, entries: [], tips: new Map() };
      threads.push(thread);
    } else {
      thread = parents[0]?.thread;
      if (!thread || parents.some((p) => p?.thread !== thread))
        throw Error('Missing parent or mixed review threads.');
      if (
        event.target?.side !== thread.root.target?.side ||
        event.target?.sha256 !== thread.root.target?.sha256
      )
        throw Error('A reply cannot change the review target.');
      for (const parent of parents) {
        for (const id of parent.ancestors) ancestors.add(id);
        depth = Math.max(depth, parent.depth + 1);
      }
      if (event.parents.some((id) => ancestors.has(id))) throw Error('Redundant review parent.');
      const closed = parents.every((p) => p.event.action === 'resolve');
      if (closed !== (event.action === 'reopen'))
        throw Error('Invalid transition. Reopen a resolved thread to reply.');
      for (const id of event.parents) {
        ancestors.add(id);
        thread.tips.delete(id);
      }
    }
    thread.entries.push(event);
    thread.tips.set(event.sha256, event);
    index.set(event.sha256, { thread, event, ancestors, depth });
  }
  for (const thread of threads)
    thread.resolved = [...thread.tips.values()].every((event) => event.action === 'resolve');
  return { threads, index };
}

// Call with a verified review, just as diffPacks takes verified packs.
export function reviewThreads(review) {
  return group(review.events).threads;
}

function sizeCheck(text) {
  if (text.length > MAX_BYTES || encoder.encode(text).length > MAX_BYTES)
    throw Error('A review can hold up to 256 KiB of JSON.');
}

async function seal(proposalSha256, events) {
  if (events.length > MAX_EVENTS) throw Error(`A review can hold up to ${MAX_EVENTS} entries.`);
  const { index } = group(events);
  // Stable order makes merging independent of file selection order.
  events.sort(
    (a, b) =>
      index.get(a.sha256).depth - index.get(b.sha256).depth ||
      (a.createdAt + a.sha256 < b.createdAt + b.sha256 ? -1 : 1),
  );
  const body = { schema: REVIEW_SCHEMA, proposalSha256, events };
  const review = { ...body, sha256: await digest(body) };
  // Hub's download helper emits indented JSON and a trailing newline.
  sizeCheck(JSON.stringify(review, null, 2) + '\n');
  return review;
}

async function check(proposal, value) {
  if (typeof value === 'string') {
    sizeCheck(value);
    try {
      value = JSON.parse(value);
    } catch {
      throw Error('Choose valid review JSON.');
    }
  }
  requireRecord(value, ['schema', 'proposalSha256', 'events', 'sha256'], 'review file');
  const { schema, proposalSha256, sha256 } = value;
  if (schema !== REVIEW_SCHEMA) throw Error('Unknown review version.');
  if (proposalSha256 !== proposal.sha256)
    throw Error('This review belongs to a different proposal revision.');
  const events = list(value.events, 1, MAX_EVENTS, 'review history').map((event) => {
    requireRecord(event, [...fields, 'sha256'], 'review entry');
    return { ...eventBody(proposal, event), sha256: event.sha256 };
  });
  await Promise.all(
    events.map(async ({ sha256, ...entry }) => {
      if (sha256 !== (await digest({ proposalSha256, ...entry })))
        throw Error('Review entry checksum mismatch.');
    }),
  );
  const order = events.map((event) => event.sha256);
  const review = await seal(proposalSha256, events);
  if (sha256 !== review.sha256 || order.some((id, i) => id !== review.events[i].sha256))
    throw Error('Review checksum mismatch. Ask for a fresh export.');
  return review;
}

export async function verifyReview(proposal, value) {
  return check(await verifyProposal(proposal), value);
}

export async function mergeReviews(proposal, files) {
  const inputs = list(files, 1, MAX_FILES, 'review files');
  const verified = await verifyProposal(proposal);
  const unique = new Map();
  for (const input of inputs) {
    const review = await check(verified, input);
    for (const event of review.events) unique.set(event.sha256, event);
    if (unique.size > MAX_EVENTS) throw Error(`A review can hold up to ${MAX_EVENTS} entries.`);
  }
  return seal(verified.sha256, [...unique.values()]);
}

export async function addNote(proposal, current, draft, createdAt = new Date().toISOString()) {
  const verified = await verifyProposal(proposal);
  const review = current === null ? null : await check(verified, current);
  requireRecord(draft, ['action', 'reviewer', 'body', 'target', 'thread'], 'review draft');
  const { action, reviewer, body, thread } = draft;
  let target = draft.target,
    parents = [];
  if (thread !== null) {
    const found = review && reviewThreads(review).find((t) => t.root.sha256 === thread);
    if (!found || target !== null) throw Error('Choose an existing thread to reply.');
    target = found.root.target;
    parents = [...found.tips.keys()].sort();
  }
  const entry = eventBody(verified, { action, reviewer, body, target, parents, createdAt });
  const sha256 = await digest({ proposalSha256: verified.sha256, ...entry });
  return seal(verified.sha256, [...(review?.events ?? []), { ...entry, sha256 }]);
}

// Preserve unsaved work across navigation when storage is full or a saved
// review is unreadable. Never repair or overwrite unreadable data in place.
const unsaved = new Map();
const temporary = 'Temporary review. Export before closing or reloading this page.';

export async function reviewStore(input, storage = caseStorage()) {
  const proposal = await verifyProposal(input);
  const key = 'qnx-hub.review-notes.v1.' + proposal.sha256;
  let review = unsaved.get(key) ?? null;
  let stored,
    blocked = false;
  let warning = storage.temporary || review ? temporary : '';
  try {
    stored = storage.getItem(key);
    if (stored !== null) review = await mergeReviews(proposal, review ? [review, stored] : [stored]);
  } catch {
    blocked = true;
    warning = 'Could not read the saved review. It will stay untouched. ' + temporary;
  }
  return {
    get review() {
      return review;
    },
    get warning() {
      return warning;
    },
    async save(next) {
      let merged = await mergeReviews(proposal, review ? [review, next] : [next]);
      if (!blocked) {
        try {
          const latest = storage.getItem(key);
          if (latest !== stored && latest !== null)
            merged = await mergeReviews(proposal, [merged, latest]);
          const json = JSON.stringify(merged);
          if (latest !== storage.getItem(key)) throw Error('Storage changed.');
          storage.setItem(key, json);
          stored = json;
          unsaved.delete(key);
          warning = storage.temporary ? temporary : '';
        } catch {
          blocked = true;
          warning = 'Could not update the saved review. ' + temporary;
        }
      }
      review = merged;
      if (blocked) unsaved.set(key, review);
    },
  };
}

function element(tag, props, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

const div = (className, ...children) => element('div', { className }, ...children);
const label = (name, control) => element('label', { className: 'field' }, name, control);
const button = (name, onclick, id = '') => element('button', { type: 'button', onclick, id }, name);
const option = (name, value) => element('option', { value }, name);
const verdictLabels = ['Comment', 'Approve', 'Request changes'];
const actions = {
  comment: 'Commented',
  approve: 'Approved locally',
  'request-changes': 'Requested changes',
  reply: 'Replied',
  resolve: 'Resolved',
  reopen: 'Reopened',
};

function choices(proposal) {
  const targets = new Map([['general', { target: null, name: 'Entire proposal' }]]);
  for (const side of ['base', 'head']) {
    proposal[side].items.forEach((input, i) => {
      const { sha256 } = input;
      const item = itemName(input);
      const name = `${side === 'base' ? 'Before' : 'After'} ${i + 1} · ${item} · ${sha256.slice(0, 10)}`;
      targets.set(side + ':' + i, { target: { side, sha256 }, name });
    });
  }
  return targets;
}

function message(event) {
  const { action, reviewer, body, createdAt } = event;
  const avatar = element('span', { className: 'rn-avatar' }, Array.from(reviewer)[0].toUpperCase());
  avatar.setAttribute('aria-hidden', 'true');
  const time = element(
    'time',
    { dateTime: createdAt, title: createdAt },
    new Date(createdAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }),
  );
  const byline = div(
    'rn-byline',
    element('bdi', {}, reviewer),
    element('span', { className: 'rn-' + action }, actions[action]),
    time,
  );
  const content = div('rn-content', byline);
  if (body) content.append(element('p', { dir: 'auto' }, body));
  return div('rn-entry', avatar, content);
}

export async function readReviewFiles(proposal, files) {
  if (
    files.length > MAX_FILES ||
    files.some((file) => file.size > MAX_BYTES) ||
    files.reduce((sum, file) => sum + file.size, 0) > 1024 * 1024
  )
    throw Error('Choose up to 8 reviews, 256 KiB each and 1 MiB in total.');
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let sources;
  try {
    sources = await Promise.all(files.map(async (file) => decoder.decode(await file.arrayBuffer())));
  } catch {
    throw Error('Could not read these files. Choose UTF-8 review JSON.');
  }
  return mergeReviews(proposal, sources);
}

export async function mountNotes({ main, proposal, jsonFile }) {
  const root = element('fieldset', { id: 'review-notes' }, 'Checking review…');
  root.setAttribute('aria-label', 'Review discussion');
  main.replaceChildren(root);
  const attached = () => main.contains(root) && root.isConnected;
  proposal = await verifyProposal(proposal);
  const store = await reviewStore(proposal);
  if (!attached()) return;

  const targets = choices(proposal);
  const replies = new Map();
  const count = element('span', { id: 'note-count' });
  const threads = div('rn-threads');
  const checksum = element('code', {});
  const details = element('details', {}, element('summary', {}, 'Review checksum'), checksum);
  const warning = element('p', { className: 'rn-warning' }, store.warning);
  const status = element('p', { id: 'note-status' });
  status.setAttribute('role', 'status');
  const picker = element('input', {
    id: 'note-import',
    type: 'file',
    accept: '.json,application/json',
    multiple: true,
    hidden: true,
  });
  const load = button('Import reviews', () => picker.click(), 'note-load');
  const download = button(
    'Export review',
    () =>
      run(async () => {
        const review = await verifyReview(proposal, store.review);
        if (!attached()) return;
        await jsonFile(
          `proposal-${proposal.sha256.slice(0, 12)}-${review.sha256.slice(0, 12)}.review.json`,
          review,
        );
        status.textContent = 'Exported review · SHA-256 ' + review.sha256;
      }),
    'note-export',
  );

  const reviewer = element('input', {
    id: 'note-reviewer',
    maxLength: 64,
    placeholder: 'Your name or team',
    autocomplete: 'off',
  });
  const target = element(
    'select',
    { id: 'note-target' },
    ...Array.from(targets, ([id, item]) => option(item.name, id)),
  );
  const verdict = element(
    'select',
    { id: 'note-verdict' },
    ...verdicts.map((value, i) => option(verdictLabels[i], value)),
  );
  const body = element('textarea', {
    id: 'note-body',
    rows: 3,
    maxLength: 2000,
    placeholder: 'What did you check? What should change?',
  });
  const submit = button('Add comment', () => post(verdict.value), 'note-submit');
  submit.className = 'blue';
  verdict.onchange = () => {
    submit.textContent = ['Add comment', 'Record approval', 'Request changes'][verdict.selectedIndex];
    body.placeholder =
      verdict.value === 'approve'
        ? 'What did you check? (optional)'
        : 'What did you check? What should change?';
  };
  const title = div('rn-title', element('h2', {}, 'Review discussion'), count);
  root.replaceChildren(
    div('rn-bar', title, div('rn-actions', load, picker, download)),
    element(
      'p',
      { className: 'rn-info' },
      'Names are self-reported. Local reviews never approve or merge a remote change.',
    ),
    warning,
    div(
      'rn-editor',
      div(
        'rn-fields',
        label('Reviewer', reviewer),
        label('Review target', target),
        label('Decision', verdict),
      ),
      label('Review message', body),
      div('rn-bar', status, submit),
    ),
    details,
    threads,
  );

  async function run(work) {
    if (root.disabled || !attached()) return;
    root.disabled = true;
    status.className = '';
    status.textContent = '';
    let focus;
    try {
      focus = await work();
    } catch (error) {
      status.className = 'rn-warning';
      status.textContent = error.message;
      focus = status;
      status.tabIndex = -1;
    } finally {
      root.disabled = false;
    }
    if (attached()) focus?.focus();
  }

  picker.onchange = () => {
    const files = Array.from(picker.files);
    picker.value = '';
    if (!files.length) return;
    run(async () => {
      const before = store.review?.events.length ?? 0;
      const incoming = await readReviewFiles(proposal, files);
      if (!attached()) return;
      await store.save(incoming);
      render();
      const added = store.review.events.length - before;
      status.textContent = added
        ? `Imported ${added} new ${added === 1 ? 'entry' : 'entries'}.`
        : 'All entries already included.';
      return load;
    });
  };

  function post(action, thread = null) {
    const input = thread ? replies.get(thread) : body;
    const message = ['resolve', 'reopen'].includes(action) ? '' : input.value.trim();
    if (!reviewer.value.trim() || (!message && !['approve', 'resolve', 'reopen'].includes(action))) {
      const missing = reviewer.value.trim() ? input : reviewer;
      status.className = 'rn-warning';
      status.textContent =
        missing === reviewer ? 'Enter your reviewer name first.' : 'Write a message first.';
      missing.focus();
      return;
    }
    run(async () => {
      const review = await addNote(proposal, store.review, {
        reviewer: reviewer.value.trim(),
        action,
        body: message,
        thread,
        target: thread ? null : targets.get(target.value).target,
      });
      if (!attached()) return;
      await store.save(review);
      if (action === 'reply') replies.delete(thread);
      if (!thread) {
        body.value = '';
        verdict.value = 'comment';
        verdict.onchange();
      }
      render();
      status.textContent =
        actions[action] + (store.warning ? ' · Temporary review.' : ' · Saved in this browser.');
      return thread ? threads.querySelector('#rn-' + thread) : submit;
    });
  }

  function discussion({ root: first, entries, resolved }) {
    const id = first.sha256;
    const choice = Array.from(targets.values()).find(
      ({ target }) => target?.side === first.target?.side && target?.sha256 === first.target?.sha256,
    );
    const state = element(
      'span',
      { className: resolved ? 'rn-resolved' : 'rn-open' },
      resolved ? 'Resolved' : 'Open',
    );
    const caption = element('h3', { title: first.target?.sha256 ?? proposal.sha256 }, choice.name);
    const card = element(
      'article',
      { id: 'rn-' + id, className: 'rn-thread', tabIndex: -1 },
      div('rn-bar rn-caption', caption, state),
      ...entries.map(message),
    );
    function control(action, name, onclick) {
      const node = button(name, onclick);
      node.dataset.noteAction = action;
      return node;
    }
    const actions = div('rn-actions');
    const editor = div('rn-reply-box');
    const reply = control('reply', 'Reply', () => {
      const input =
        replies.get(id) ??
        element('textarea', { maxLength: 2000, rows: 2, placeholder: 'Write a reply…' });
      input.dataset.noteReply = id;
      replies.set(id, input);
      const send = control('send', 'Add reply', () => post('reply', id));
      send.className = 'blue';
      const cancel = control('cancel', 'Cancel', () => {
        replies.delete(id);
        editor.replaceChildren();
        reply.hidden = false;
        reply.focus();
      });
      editor.replaceChildren(label('Reply', input), div('rn-actions', cancel, send));
      reply.hidden = true;
      input.focus();
    });
    if (!resolved) actions.append(reply);
    const toggle = resolved ? 'reopen' : 'resolve';
    actions.append(
      control(toggle, resolved ? 'Reopen thread' : 'Resolve thread', () => post(toggle, id)),
    );
    card.append(actions, editor);
    if (!resolved && replies.has(id)) reply.onclick();
    return card;
  }

  function render() {
    const all = store.review ? reviewThreads(store.review) : [];
    const closed = all.filter((thread) => thread.resolved).length;
    count.textContent = all.length ? `${all.length - closed} open · ${closed} resolved` : '0 threads';
    warning.textContent = store.warning;
    download.disabled = !store.review;
    details.hidden = !store.review;
    checksum.textContent = store.review ? 'SHA-256 ' + store.review.sha256 : '';
    threads.replaceChildren(...all.reverse().map(discussion));
  }

  render();
  return () => root.remove();
}

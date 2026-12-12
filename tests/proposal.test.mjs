import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { DEFAULT_CASE } from '../lab/bench.mjs';
import { packageRelease, reference, starterRows } from '../replay/casebook.mjs';
import { DEFAULT_LINE } from '../web/line.mjs';
import { buildPack, makeItem, MAX_ITEMS, verifyPack } from '../web/pack.mjs';
import {
  diffPacks,
  MAX_PROPOSAL_BYTES,
  mergePacks,
  PROPOSAL_SCHEMA,
  propose,
  readProposal,
  verifyProposal,
} from '../web/proposal.mjs';
import { preset } from '../web/scheduler.mjs';
import { deviceCase } from '../web/studio-case.mjs';

const recipe = {
  id: 'round-trip',
  name: 'Check a pipe',
  version: '1.0.0',
  author: 'Test team',
  description: 'Send one value.',
  category: 'IPC',
  steps: ['pipe'],
};
const [{ bundle }] = await starterRows();
const replay = bundle.release.scenario;
const climate = deviceCase('climate');
const light = deviceCase('light');
const scheduler = preset();
const bench = DEFAULT_CASE;
const line = DEFAULT_LINE;
const pack = async (inputs, fields = {}) =>
  buildPack({
    title: 'Shift handoff',
    author: 'Maintainers',
    notes: '',
    ...fields,
    items: await Promise.all(inputs.map(makeItem)),
  });
const base = await pack([recipe, replay, scheduler]);
const head = await pack([recipe, replay, scheduler, bench], { author: 'Bob' });
const draft = {
  base,
  head,
  summary: 'Add a display fault.\nCompare against the control.',
  author: 'Bo',
};
const sha = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const reverse = (value) => Object.fromEntries(Object.entries(value).reverse());

test('proposals bind canonical snapshots, author and summary and detach from caller objects', async () => {
  const input = structuredClone(draft);
  const proposal = await propose(input);
  assert.equal(PROPOSAL_SCHEMA, 'qnx-hub/proposal-v1');
  const body = { schema: PROPOSAL_SCHEMA, ...draft };
  assert.deepEqual(proposal, { ...body, sha256: sha(body) });
  input.head.items[0].data.name = 'Mutated';
  input.base.items.pop();
  assert.deepEqual(await propose(draft), proposal);
  const reordered = reverse(proposal);
  reordered.base = reverse(base);
  reordered.head = {
    ...head,
    items: head.items.map((item) => reverse({ ...item, data: reverse(item.data) })),
  };
  assert.deepEqual(await readProposal(JSON.stringify(reordered, null, 2)), proposal);
  assert.deepEqual(await verifyProposal(proposal), proposal);
  assert.notEqual((await propose({ ...draft, author: 'Pat' })).sha256, proposal.sha256);
});

test('rejects forged envelopes, metadata, nested checksums, malformed JSON and excess UTF-8 bytes', async () => {
  const proposal = await propose(draft);
  for (const patch of [
    { author: 'Pat' },
    { summary: 'Different summary' },
    { base: head, head: base },
    { sha256: '0'.repeat(64) },
  ])
    await assert.rejects(verifyProposal({ ...proposal, ...patch }), /Proposal checksum/);
  await assert.rejects(verifyProposal({ ...proposal, schema: 'other' }), /Unknown proposal/);
  await assert.rejects(verifyProposal({ ...proposal, approved: true }), /Invalid proposal/);
  await assert.rejects(
    verifyProposal({ ...proposal, base: { ...base, notes: 'other' } }),
    /Pack checksum/,
  );
  const { sha256, ...forged } = structuredClone(proposal);
  forged.head.items[0].data.name = 'Another name';
  await assert.rejects(verifyProposal({ ...forged, sha256: sha(forged) }), /Item 1 failed/);
  await assert.rejects(readProposal('{'), /valid JSON/);
  await assert.rejects(readProposal(JSON.stringify(base)), /Invalid proposal/);
  await assert.rejects(readProposal('é'.repeat(MAX_PROPOSAL_BYTES / 2 + 1)), /KiB/);
  await assert.rejects(readProposal(' '.repeat(MAX_PROPOSAL_BYTES + 1)), /KiB/);
  let accessed = false;
  Object.defineProperty(proposal, 'summary', {
    get() {
      accessed = true;
    },
  });
  await assert.rejects(verifyProposal(proposal), /Invalid proposal/);
  assert.equal(accessed, false);
});

test('requires bounded plain text and an input edit, including a reorder', async () => {
  for (const patch of [
    { summary: '' },
    { summary: ' leading' },
    { summary: 42 },
    { summary: 'x'.repeat(501) },
    { summary: 'a\rb' },
    { author: '' },
    { author: 'a\nb' },
    { author: 'x'.repeat(65) },
    { author: 'a\u202eb' },
    { author: 'a\ud800' },
    { extra: [] },
  ])
    await assert.rejects(propose({ ...draft, ...patch }));
  await propose({ ...draft, summary: 'x'.repeat(500), author: 'x'.repeat(64) });
  const renamed = await pack([recipe, replay, scheduler], { title: 'New title', author: 'Pat' });
  for (const head of [base, renamed])
    await assert.rejects(propose({ ...draft, head }), /Change at least one input/);
  const reordered = await pack([replay, scheduler, recipe]);
  await propose({ ...draft, head: reordered });
  assert.deepEqual(
    diffPacks(base, reordered).map((r) => r.change),
    ['unchanged', 'unchanged', 'moved'],
  );
  const swapped = await pack([scheduler, replay, recipe, bench]);
  assert.deepEqual(
    diffPacks(head, swapped).map((r) => r.change),
    ['moved', 'unchanged', 'moved', 'unchanged'],
  );
});

test('diff returns complete rows in head order and ignores shifts from additions and removals', async () => {
  const next = await pack([line, recipe, { ...replay, events: replay.events.slice(1) }]);
  const rows = diffPacks(base, next);
  assert.deepEqual(
    rows.map(({ kind, change, from, to }) => [kind, change, from, to]),
    [
      ['twin', 'added', null, 0],
      ['recipe', 'unchanged', 0, 1],
      ['replay', 'modified', 1, 2],
      ['scheduler', 'removed', 2, null],
    ],
  );
  for (const { before, after, from, to } of rows) {
    assert.deepEqual(before, base.items[from] ?? null);
    assert.deepEqual(after, next.items[to] ?? null);
  }
  const changed = await pack([{ ...recipe, id: 'new' }, { ...replay, id: 'new' }, scheduler]);
  assert.deepEqual(
    diffPacks(base, changed).map((r) => r.change),
    ['added', 'added', 'unchanged', 'removed', 'removed'],
  );
});

test('exact matches take priority over same-version edits, version bumps and model similarity', async () => {
  const v2 = { ...recipe, version: '2.0.0' };
  const v3 = { ...recipe, version: '3.0.0' };
  const two = await pack([recipe, v2]);
  const edited = await pack([{ ...v2, samples: 250 }, v3]);
  assert.deepEqual(
    diffPacks(two, edited).map((r) => r.from),
    [1, 0],
  );
  const updated = await packageRelease({ ...bundle.release, version: 2, parent: reference(bundle) });
  const before = await pack([bundle, bench, { ...bench, stuck: 'on' }, climate, scheduler]);
  const after = await pack([
    updated,
    { ...bench, segment: 'c' },
    bench,
    light,
    preset('preemption'),
    scheduler,
  ]);
  assert.deepEqual(
    diffPacks(before, after).map((r) => [r.change, r.from]),
    [
      ['modified', 0],
      ['modified', 2],
      ['moved', 1],
      ['added', null],
      ['added', null],
      ['unchanged', 4],
      ['removed', 3],
    ],
  );
  const models = await pack([
    { ...bench, stuck: 'on', position: 0 },
    { ...bench, position: 2 },
  ]);
  const old = await pack([bench, { ...bench, stuck: 'on' }]);
  assert.deepEqual(
    diffPacks(old, models).map((r) => r.from),
    [1, 0],
  );
});

async function clean(original, incoming, local, expected) {
  const snapshot = structuredClone([original, incoming, local]);
  const result = await mergePacks(original, incoming, local);
  assert.deepEqual(result.conflicts, []);
  assert.deepEqual(result.pack, expected);
  assert.deepEqual(await verifyPack(result.pack), expected);
  assert.deepEqual([original, incoming, local], snapshot);
}

async function conflict(original, incoming, local, pattern) {
  for (const [a, b] of [
    [incoming, local],
    [local, incoming],
  ]) {
    const result = await mergePacks(original, a, b);
    assert.equal(result.pack, null);
    assert.match(result.conflicts.join('\n'), pattern);
  }
}

test('merge verifies every snapshot, fast-forwards, and coalesces the same change', async () => {
  await clean(base, head, base, head);
  await clean(base, head, head, head);
  await clean(base, base, head, head);
  const bad = { ...base, sha256: '0'.repeat(64) };
  for (const inputs of [
    [bad, head, base],
    [base, bad, base],
    [base, head, bad],
  ])
    await assert.rejects(mergePacks(...inputs), /Pack checksum/);
});

test('merge preserves independent device edits, insertions and pack fields', async () => {
  const a = deviceCase('climate', { ...climate.input, bit: 7 });
  const b = deviceCase('light', { ...light.input, count: 512 });
  const original = await pack([climate, light]);
  const incoming = await pack([a, bench, light], { title: 'For review', author: 'Pat' });
  const local = await pack([climate, line, b], { notes: 'Local note' });
  const fields = { title: 'For review', author: 'Pat', notes: 'Local note' };
  await clean(original, incoming, local, await pack([a, line, bench, b], fields));
  await clean(original, local, incoming, await pack([a, bench, line, b], fields));
});

test('merge preserves deletions, independent reorders and edits at a moved position', async () => {
  const changed = { ...recipe, samples: 300 };
  const original = await pack([recipe, replay, scheduler, line, bench]);
  const incoming = await pack([replay, recipe, line, bench]);
  const local = await pack([changed, replay, scheduler, bench, line]);
  const expected = await pack([replay, changed, bench, line]);
  await clean(original, incoming, local, expected);
  await clean(original, local, incoming, expected);
});

test('overlapping edits, remove/edit and metadata collisions return no partial pack', async () => {
  const a = await pack([{ ...recipe, samples: 350 }, replay, scheduler]);
  const b = await pack([{ ...recipe, samples: 300 }, replay, scheduler]);
  await conflict(base, a, b, /Input 1.*modified/);
  await conflict(base, a, await pack([replay, scheduler]), /modified.*removed/);
  await conflict(base, head, await pack([recipe, replay], { author: 'Elsewhere' }), /author/);
  await conflict(base, await pack([recipe]), await pack([replay]), /1 to 24/);
});

test('rejects conflicting moves, removed anchors and contradictory insertion positions', async () => {
  const swapped = await pack([replay, recipe, scheduler]);
  await conflict(base, swapped, await pack([replay, scheduler, recipe]), /reordered/);
  await conflict(base, swapped, await pack([replay, scheduler]), /moved.*removed/);
  await conflict(base, head, await pack([bench, recipe, replay, scheduler]), /incompatible/);
  await conflict(base, swapped, await pack([recipe, bench, replay, scheduler]), /incompatible/);
});

test('merge applies Exchange identity, ancestry and size checks to the combined result', async () => {
  const original = await pack([bench]);
  await conflict(
    original,
    await pack([bench, recipe]),
    await pack([bench, { ...recipe, samples: 300 }]),
    /Conflicting ID/,
  );
  const child = await packageRelease({
    ...bundle.release,
    scenario: { ...replay, id: 'fork' },
    parent: reference(bundle),
  });
  const wrongParent = await packageRelease({ ...bundle.release, title: 'Unrelated parent' });
  await conflict(
    original,
    await pack([bench, child]),
    await pack([bench, wrongParent]),
    /Parent fingerprint/,
  );
  const many = Array.from({ length: MAX_ITEMS - 1 }, (_, i) => ({ ...replay, id: 'case-' + i }));
  await conflict(original, await pack([bench, ...many]), await pack([bench, scheduler]), /1 to 24/);
});

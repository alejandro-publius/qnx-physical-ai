import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { listRecipes } from '../lib/registry.mjs';
import { DEFAULT_CASE } from '../lab/bench.mjs';
import { packageRelease, reference, starterRows } from '../replay/casebook.mjs';
import { DEFAULT_LINE } from '../web/line.mjs';
import { preset } from '../web/scheduler.mjs';
import {
  buildPack,
  makeItem,
  mergeItems,
  verifyPack,
  readPayload,
  MAX_BYTES,
  MAX_ITEMS,
  PACK_SCHEMA,
} from '../web/pack.mjs';

const [recipe, other] = listRecipes();
const bundle = (await starterRows())[0].bundle;
const replay = bundle.release.scenario;
const raw = [recipe, other, bundle, replay, DEFAULT_CASE, DEFAULT_LINE, preset()];
const items = await Promise.all(raw.map(makeItem));
const draft = {
  title: 'Handoff',
  author: 'Test team',
  notes: 'Verify the inputs.\nSend back a minimal case.',
  items,
};
const pack = await buildPack(draft);
const sha = (obj) => createHash('sha256').update(JSON.stringify(obj)).digest('hex');
const reverse = (record) => Object.fromEntries(Object.entries(record).reverse());

test('two recipes and all supported scenario kinds round-trip offline into their native JSON formats', async () => {
  assert.equal(pack.schema, PACK_SCHEMA);
  assert.deepEqual(
    pack.items.map((x) => x.kind),
    ['recipe', 'recipe', 'cases', 'replay', 'bench', 'twin', 'scheduler'],
  );
  assert.deepEqual(
    pack.items.map((x) => x.data),
    raw,
  );
  const { sha256, ...body } = pack;
  assert.equal(sha256, sha(body));
  for (const { kind, data, sha256 } of items) {
    assert.equal(sha256, sha({ kind, data }));
    assert.deepEqual(await readPayload(JSON.stringify(data)), { kind, data, sha256 });
  }
  const reordered = reverse(pack);
  reordered.items = pack.items.map((entry) => reverse({ ...entry, data: reverse(entry.data) }));
  assert.deepEqual(await readPayload(JSON.stringify(reordered, null, 2)), pack);
  assert.deepEqual(await buildPack(draft), pack);
});

test('metadata, order, item kind, nested release and data edits fail independent checks', async () => {
  for (const patch of [
    { author: 'Another author' },
    { title: 'New title' },
    { notes: '' },
    { items: [...items].reverse() },
    { items: items.slice(1) },
    { sha256: 'f'.repeat(64) },
  ])
    await assert.rejects(verifyPack({ ...pack, ...patch }), /Pack checksum/);
  for (const patch of [
    { kind: 'replay' },
    { data: { ...recipe, name: 'Altered name' } },
    { sha256: '0'.repeat(64) },
  ]) {
    const copy = structuredClone(pack);
    Object.assign(copy.items[0], patch);
    await assert.rejects(verifyPack(copy), /Item 1 failed/);
  }
  const edited = structuredClone(pack);
  edited.items[2].data.release.notes = 'Different notes';
  await assert.rejects(verifyPack(edited), /ingerprint/);
});

test('unknown content, executable fields, untrusted keys and out-of-range values fail closed', async () => {
  for (const input of [
    ...raw.map((value) => ({ ...value, command: 'not a valid data field' })),
    { ...DEFAULT_CASE, position: 10 },
    { ...DEFAULT_LINE, fault: 'other' },
    { ...preset(), tasks: [] },
    { ...recipe, steps: ['custom'] },
    { ...replay, id: '../escape' },
    { schema: 'qnx-hub/pack-v2' },
    pack,
    null,
    JSON.parse('{"__proto__":{"steps":["clock"]}}'),
  ])
    await assert.rejects(makeItem(input));
  await assert.rejects(verifyPack({ ...pack, files: [] }), /Invalid project pack/);
  await assert.rejects(verifyPack({ ...pack, schema: 'other' }), /Unknown project/);
  const extra = structuredClone(pack);
  extra.items[0].path = 'private';
  await assert.rejects(verifyPack(extra), /Invalid pack item/);
  await assert.rejects(readPayload('truncated {'), /valid JSON/);
  await assert.rejects(readPayload('é'.repeat(MAX_BYTES / 2 + 1)), /256 KiB/);
});

test('invalid labels and collection sizes, sparse arrays and accessors are rejected', async () => {
  for (const patch of [
    { author: '' },
    { title: ' ' },
    { title: 'x'.repeat(81) },
    { notes: '\u202econtrol' },
    { author: 'a\nb' },
    { notes: 'x'.repeat(501) },
    { items: [] },
    { items: new Array(2) },
    { items: [...Array(MAX_ITEMS + 1)].map(() => items[0]) },
  ])
    await assert.rejects(buildPack({ ...draft, ...patch }));
  let called = false;
  const unsafe = {
    ...pack,
    get items() {
      called = true;
      return items;
    },
  };
  await assert.rejects(verifyPack(unsafe));
  assert.equal(called, false);
});

test('merging skips exact duplicates and colliding IDs, keeps other versions and never overwrites', async () => {
  const variants = await Promise.all(
    [
      { ...recipe, name: 'Changed description' },
      { ...replay, events: replay.events.slice(1) },
      { ...recipe, version: '234.0.1' },
      { ...DEFAULT_CASE, stuck: 'on' },
      preset('preemption'),
    ].map(makeItem),
  );
  const snapshot = structuredClone(items);
  const result = mergeItems(items, [items[0], ...variants]);
  assert.equal(result.added, 3);
  assert.match(result.skipped[0], /Duplicate/);
  assert.match(result.skipped[1], /Conflicting ID/);
  assert.match(result.skipped[2], /Conflicting ID/);
  assert.deepEqual(items, snapshot);
  assert.deepEqual(result.items, [...items, ...variants.slice(2)]);
  for (const incoming of [items[0], variants[0], variants[1]]) {
    await assert.rejects(buildPack({ ...draft, items: [...items, incoming] }), /Duplicate|Conflicting/);
  }
  // Even a correctly re-hashed external pack must satisfy the identity rules.
  const { sha256, ...body } = pack;
  body.items = [...items, items[0]];
  await assert.rejects(verifyPack({ ...body, sha256: sha(body) }), /Duplicate/);
});

test('Casebook ancestry survives transfer and conflicting parents are blocked in either order', async () => {
  const fork = await packageRelease({
    ...bundle.release,
    scenario: { ...replay, id: 'fork' },
    parent: reference(bundle),
  });
  const altered = await packageRelease({ ...bundle.release, title: 'Different title' });
  const child = await makeItem(fork);
  const wrongParent = await makeItem(altered);
  const parent = await makeItem(bundle);
  assert.deepEqual((await buildPack({ ...draft, items: [child, parent] })).items, [child, parent]);
  await assert.rejects(buildPack({ ...draft, items: [parent, wrongParent] }), /Conflicting/);
  for (const pair of [
    [child, wrongParent],
    [wrongParent, child],
  ]) {
    await assert.rejects(buildPack({ ...draft, items: pair }), /Parent fingerprint/);
    assert.match(mergeItems([pair[0]], [pair[1]]).skipped[0], /Parent fingerprint/);
  }
});

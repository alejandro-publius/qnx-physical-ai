import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  MAX_FILE,
  MAX_SAVED,
  MAX_STORAGE,
  checkAddition,
  packageRelease,
  readEvents,
  readSaved,
  reference,
  serializeSaved,
  starterRows,
  validateRelease,
  verifyPackage,
} from '../replay/casebook.mjs';
import { simulatePair } from '../replay/reduce.mjs';

const starters = await starterRows();
const original = starters[0].bundle;
const release = original.release;
const fork = await packageRelease({
  ...release,
  title: 'Another score',
  parent: reference(original),
  scenario: { ...release.scenario, id: 'my-score' },
});
const revision = await packageRelease({
  ...fork.release,
  notes: 'New notes',
  version: 2,
  parent: reference(fork),
});

test('starter scenarios match Replay and include failing and passing controls', async () => {
  const expected = JSON.parse(await readFile(new URL('../replay/late-score.json', import.meta.url)));
  assert.deepEqual(release.scenario, expected);
  assert.deepEqual(starters, await starterRows());
  assert.deepEqual(
    starters.map(({ bundle }) => {
      const { fixed, legacy } = simulatePair(bundle.release.scenario);
      assert.ok(fixed.passed);
      return legacy.firstMismatch;
    }),
    [5, 3, 4, null, null],
  );
});

test('portable casebook package checks the canonical scenario, metadata and ancestry', async () => {
  const exchanged = JSON.parse(JSON.stringify(revision, null, 2));
  exchanged.release = Object.fromEntries(Object.entries(exchanged.release).reverse());
  assert.deepEqual(await verifyPackage(exchanged), revision);
  for (const corrupt of [
    { ...revision.release, author: 'Someone else' },
    { ...revision.release, scenario: { ...revision.release.scenario, events: readEvents('1 1 9') } },
    { ...revision.release, parent: { ...reference(fork), sha256: 'f'.repeat(64) } },
  ])
    await assert.rejects(verifyPackage({ ...exchanged, release: corrupt }), /ingerprint/);
  await assert.rejects(verifyPackage({ ...revision, source: 'starter' }), /casebook package/);
  assert.equal(reference(fork).id, 'my-score');
  assert.equal(fork.release.parent.sha256, original.sha256);
  assert.equal(revision.release.parent.sha256, fork.sha256);
});

test('identity conflicts, duplicate imports and broken links never overwrite a release', async () => {
  assert.throws(() => checkAddition(starters, original), /already/);
  const different = await packageRelease({ ...release, title: 'A different title' });
  assert.throws(() => checkAddition(starters, different), /different release/);
  const otherFork = await packageRelease({ ...fork.release, parent: reference(different) });
  assert.throws(() => checkAddition(starters, otherFork), /Parent fingerprint/);
  assert.throws(() => checkAddition([{ bundle: otherFork }], original), /Parent fingerprint/);
  assert.doesNotThrow(() => checkAddition([], otherFork));
  assert.doesNotThrow(() => checkAddition([{ bundle: revision }], fork));
});

test('reject unknown data, invalid versions, invalid events and unsafe metadata', () => {
  const scenarios = [
    { schema: 'unknown' },
    { version: 2 },
    { version: 3, parent: reference(original) },
    { version: 1, parent: reference(original) },
    { parent: { ...reference(fork), sha256: 'bad' } },
    { parent: { ...reference(fork), id: 'bad/path' } },
    { author: '' },
    { title: 'ab\ncd' },
    { notes: 'x'.repeat(501) },
    { author: 'text\u202e' },
    { license: 'made up' },
    { extra: {} },
    { scenario: { ...release.scenario, events: readEvents('1 2 100') } },
    { scenario: { ...release.scenario, events: Array(65).fill(release.scenario.events[0]) } },
  ];
  for (const patch of scenarios) assert.throws(() => validateRelease({ ...release, ...patch }));
  assert.throws(() => readEvents('1 1 a'), /Line 1/);
  assert.throws(() => readEvents('1 1 7\n2 1.5 0'), /Line 2/);
  assert.deepEqual(readEvents('  2  3 08\r\n2 4 0  '), [
    { generation: 2, sequence: 3, value: 8 },
    { generation: 2, sequence: 4, value: 0 },
  ]);
});

test('storage checks every release and enforces origin labels, size and count bounds', async () => {
  const rows = [
    { source: 'import', bundle: revision },
    { source: 'local', bundle: fork },
  ];
  assert.deepEqual(await readSaved(serializeSaved(rows), starters), rows);
  const inputs = [
    'null',
    '[',
    ' '.repeat(MAX_STORAGE + 1),
    serializeSaved([{ source: 'starter', bundle: fork }]),
    serializeSaved([...rows, rows[1]]),
    serializeSaved([{ source: 'local', bundle: original }]),
    JSON.stringify(Array(MAX_SAVED + 1).fill(rows[0])),
  ];
  for (const json of inputs) await assert.rejects(readSaved(json, starters));
  assert.throws(() => serializeSaved(Array(MAX_SAVED + 1).fill(rows[0])), /up to/);
  assert.throws(() => serializeSaved(['é'.repeat(MAX_STORAGE)]), /full/);
  const largest = await packageRelease({
    ...release,
    title: '世'.repeat(80),
    author: '界'.repeat(60),
    notes: 'é'.repeat(500),
    scenario: { ...release.scenario, events: Array(64).fill({ generation: 999, sequence: 999, value: 99 }) },
  });
  assert.ok(Buffer.byteLength(JSON.stringify(largest, null, 2)) < MAX_FILE);
});

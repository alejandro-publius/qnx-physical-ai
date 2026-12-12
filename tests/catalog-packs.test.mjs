import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { linkSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { catalogPacks } from '../scripts/catalog-packs.mjs';
import { MAX_BYTES, buildPack, makeItem, verifyPack } from '../web/pack.mjs';
import { DEFAULT_LINE, simulateLine } from '../web/line.mjs';
import { simulate } from '../web/scheduler.mjs';
import { sample } from '../lab/bench.mjs';
import { simulatePair } from '../replay/reduce.mjs';

const packs = await catalogPacks();
const find = (title) => packs.find((p) => p.title === title);
const automation = find('When the parcel count looks right');
const deadlines = find('Which thread misses its deadline?');
const ipc = find('First QNX messages and pulses');

function folder(t) {
  const dir = mkdtempSync(join(tmpdir(), 'pack-shelf-'));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  const root = join(dir, 'packs');
  mkdirSync(root);
  const write = (name, value) =>
    writeFileSync(join(root, name), typeof value === 'string' ? value : JSON.stringify(value));
  return { dir, root, write };
}

test('the checked-in packs reproduce their example outcomes and support CLI verification', async () => {
  for (const pack of packs) assert.deepEqual(await verifyPack(pack), pack);
  const [twin, release, display] = automation.items.map((item) => item.data);
  assert.deepEqual(simulateLine(twin).stats, { correct: 2, wrong: 5, held: 1 });
  assert.deepEqual(simulateLine({ ...twin, policy: 'tracked' }).stats, { correct: 7, wrong: 0, held: 1 });
  const { legacy, fixed } = simulatePair(release.release.scenario);
  assert.equal(legacy.firstMismatch, 3);
  assert.equal(fixed.passed, true);
  assert.equal(sample(display, 5).observed, '0009');
  const [normal, short] = deadlines.items;
  assert.deepEqual(
    [normal, short].map((item) =>
      simulate(item.data, true)
        .tasks.map((t) => t.finish)
        .slice(0, 2),
    ),
    [
      [5, 10],
      [5, 8],
    ],
  );
  assert.deepEqual(
    ipc.items.map((i) => i.data.steps),
    [['ipc', 'pulse'], ['ipc'], ['clock', 'pulse']],
  );
  const cli = fileURLToPath(new URL('../scripts/catalog-packs.mjs', import.meta.url));
  const output = execFileSync(process.execPath, [cli], { encoding: 'utf8', cwd: tmpdir() });
  for (const pack of packs) assert.ok(output.includes(pack.sha256));
});

test('catalog order follows filenames even when titles and write order differ', async (t) => {
  const { root, write } = folder(t);
  write('z-last.json', ipc);
  write('a-first.pack.json', deadlines);
  assert.deepEqual(await catalogPacks(root), [deadlines, ipc]);
});

test('reject duplicate titles after normalization and matching item sets with different metadata or order', async (t) => {
  const { root, write } = folder(t);
  write('first.json', ipc);
  const title = ipc.title.toUpperCase().replaceAll(' ', '   ');
  const meta = { author: 'A second team', notes: '' };
  write('second.json', await buildPack({ ...meta, title, items: automation.items }));
  await assert.rejects(catalogPacks(root), /Duplicate title with first.json/);
  write(
    'second.json',
    await buildPack({ ...meta, title: 'Another project', items: [...ipc.items].reverse() }),
  );
  await assert.rejects(catalogPacks(root), /Duplicate content with first.json/);
});

test('all pack and item checksums are mandatory, including nested release fingerprints', async (t) => {
  const { root, write } = folder(t);
  write('input.json', { ...automation, title: 'Edited' });
  await assert.rejects(catalogPacks(root), /checksum/);
  const changed = structuredClone(automation);
  changed.items[0].sha256 = '0'.repeat(64);
  write('input.json', changed);
  await assert.rejects(catalogPacks(root), /Item 1 failed/);
  const nested = structuredClone(automation);
  nested.items[1].data.release.notes = 'Edited';
  write('input.json', nested);
  await assert.rejects(catalogPacks(root), /ingerprint/);
  write('input.json', automation.items[0].data);
  await assert.rejects(catalogPacks(root), /full project pack/);
  write('input.json', 'x'.repeat(MAX_BYTES + 1));
  await assert.rejects(catalogPacks(root), /262144 bytes/);
});

test('symlinked roots, linked files, nested folders and non-JSON entries fail', async (t) => {
  const { dir, root, write } = folder(t);
  symlinkSync(root, join(dir, 'alias'));
  await assert.rejects(catalogPacks(join(dir, 'alias')), /symlinks/);
  const source = join(dir, 'source.json');
  writeFileSync(source, JSON.stringify(automation));
  const entry = join(root, 'entry.json');
  for (const link of [linkSync, symlinkSync]) {
    link(source, entry);
    await assert.rejects(catalogPacks(root), /Links/);
    rmSync(entry);
  }
  mkdirSync(entry);
  await assert.rejects(catalogPacks(root), /directories/);
  rmSync(entry, { recursive: true });
  write('unrecognized.mjs', ipc);
  await assert.rejects(catalogPacks(root), /JSON filename/);
});

test('catalog limits count and total file bytes before embedding the shelf', async (t) => {
  for (const [maximum, padding] of [
    [8, MAX_BYTES],
    [64, 0],
  ]) {
    const { root, write } = folder(t);
    for (let i = 0; i < maximum; i++) {
      const pack = await buildPack({
        title: 'Conveyor ' + i,
        author: 'Test',
        notes: '',
        items: [await makeItem({ ...DEFAULT_LINE, delayMs: i })],
      });
      write('case-' + i + '.json', JSON.stringify(pack).padEnd(padding));
    }
    assert.equal((await catalogPacks(root)).length, maximum);
    write('extra.json', deadlines);
    await assert.rejects(catalogPacks(root), /64 files or 2 MiB/);
  }
});

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../scripts/compare-copies.mjs', import.meta.url));
const bench = new URL('../twins/bench/i2c/', import.meta.url);
const original = readFileSync(new URL('sources/upstream.c', bench));
const basePin = JSON.parse(readFileSync(new URL('pins.json', bench)))['upstream.c'];
const pins = JSON.parse(readFileSync(new URL('../docs/variant-pins.json', import.meta.url)));
const routines = ['open_smbus_fd', 'close_smbus_fd', 'smbus_cleanup'];
// The pinned qehack copy changes only the header path. Recreate it in memory.
const localHeader = Buffer.from(original.toString().replace('public/rpi_i2c.h', 'rpi_i2c.h'));
const marker = 'PRIVATE_COMPARE_INPUT';

function hashes(bytes) {
  return {
    sha256: createHash('sha256').update(bytes).digest('hex'),
    blob: createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex'),
  };
}

function sandbox(t, entry = script) {
  const cwd = mkdtempSync(join(tmpdir(), 'hub compare-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  function write(name, bytes) {
    const path = join(cwd, marker + ' ' + name);
    writeFileSync(path, bytes);
    return path;
  }
  function run(status, ...args) {
    const result = spawnSync(process.execPath, [entry, ...args], { cwd, encoding: 'utf8', timeout: 10000 });
    assert.ifError(result.error);
    const log = result.stdout + result.stderr;
    assert.ok(!log.includes(cwd) && !log.includes(marker), 'output leaked a private path or source');
    assert.equal(result.status, status, log);
    if (status === 2) {
      assert.equal(result.stdout, '', 'bad input must not produce a partial report');
      assert.ok(result.stderr.trim());
    } else {
      assert.equal(result.stderr, '');
    }
    return result.stdout;
  }
  return { cwd, write, run };
}

test('variant pins identify unique revisions and agree with both reproducible byte sequences', () => {
  assert.deepEqual(pins.map(p => p.id).sort(), ['cuhack', 'qehack', 'uotta', 'upstream', 'uw']);
  for (const key of ['sha256', 'blob']) assert.equal(new Set(pins.map(p => p[key])).size, pins.length);
  for (const pin of pins) {
    assert.match(pin.ref, /^[0-9a-f]{40}$/);
    assert.match(pin.blob, /^[0-9a-f]{40}$/);
    assert.match(pin.sha256, /^[0-9a-f]{64}$/);
  }
  const upstream = pins.find(p => p.id === 'upstream');
  assert.equal([upstream.repo, upstream.ref, upstream.path].join('/'), basePin.raw);
  assert.equal(upstream.sha256, basePin.sha256);
  for (const [id, bytes] of [['upstream', original], ['qehack', localHeader]]) {
    const { sha256, blob } = pins.find(p => p.id === id);
    assert.deepEqual(hashes(bytes), { sha256, blob });
  }
});

test('CLI recognizes renamed copies in argument order, distinguishes routine matches and leaves both files alone', t => {
  const { write, run } = sandbox(t);
  const a = write('renamed.c', original);
  const b = write('upstream.c', localHeader);
  const { scope, results } = JSON.parse(run(0, '--json', b, a));
  assert.match(scope, /source comparison only.*patch compatibility and runtime behavior are unverified/i);
  assert.deepEqual(results, [
    { index: 1, id: 'qehack', status: 'exact-routines', ...hashes(localHeader), routines },
    { index: 2, id: 'upstream', status: 'whole-file', ...hashes(original), routines },
  ]);
  const text = run(0, b, a);
  for (const row of results) {
    for (const value of [row.id, row.status, row.blob, row.sha256]) assert.ok(text.includes(value));
  }
  assert.deepEqual(readFileSync(a), original);
  assert.deepEqual(readFileSync(b), localHeader);
});

test('unchanged routines alone cannot authenticate an unpinned file, even in a mixed batch', t => {
  const { write, run } = sandbox(t);
  const edits = [
    Buffer.concat([original, Buffer.from('\n')]),
    Buffer.from(original.toString().replaceAll('\n', '\r\n')),
    Buffer.from(original.toString().replace('smbus_cleanup', 'changed_cleanup')),
    Buffer.concat([Buffer.from('/* ' + marker + ' */\n'), localHeader]),
    Buffer.alloc(0), Buffer.from([0xff, 0, 0x80]), Buffer.alloc(256 * 1024, 65),
  ];
  const files = edits.map((bytes, i) => write(i + '.c', bytes));
  const good = write('valid.c', original);
  const { results } = JSON.parse(run(1, '--json', ...files, good));
  assert.deepEqual(results, [
    ...edits.map((bytes, i) => ({ index: i + 1, id: null, status: 'unknown', ...hashes(bytes), routines: [] })),
    { index: files.length + 1, id: 'upstream', status: 'whole-file', ...hashes(original), routines },
  ]);
  assert.match(run(1, files[3]), /unknown/);
});

test('usage errors and bad inputs fail without printing earlier matches or private names', t => {
  const { cwd, write, run } = sandbox(t);
  const file = write('valid.c', original);
  const link = join(cwd, marker + ' alias.c');
  symlinkSync(file, link);
  const large = write('large.c', Buffer.alloc(256 * 1024 + 1));
  assert.match(run(0, '--help'), /--json/);
  for (const args of [[], ['--json'], ['--invalid', file]]) run(2, ...args);
  for (const invalid of [link, cwd, large, join(cwd, marker + ' missing')]) {
    run(2, '--json', file, invalid);
  }
});

test('the 128-file batch limit is inclusive and an extra file invalidates the whole request', t => {
  const { write, run } = sandbox(t);
  const paths = Array.from({ length: 128 }, (_, i) => write(i + '.c', original));
  const { results } = JSON.parse(run(0, '--json', ...paths));
  assert.equal(results.length, 128);
  assert.equal(results.at(-1).index, 128);
  run(2, '--json', ...paths, write('extra.c', original));
});

test('a minimal extraction rejects a replaced reference even when its routines still match', t => {
  const cli = 'scripts/compare-copies.mjs';
  const reference = 'twins/bench/i2c/sources/upstream.c';
  const { cwd, write, run } = sandbox(t, cli);
  for (const path of [cli, 'docs/variant-pins.json', reference]) {
    const target = join(cwd, path);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(new URL('../' + path, import.meta.url), target);
  }
  const input = write('candidate.c', original);
  assert.equal(JSON.parse(run(0, '--json', input)).results[0].status, 'whole-file');
  writeFileSync(join(cwd, reference), localHeader);
  run(2, '--json', input);
});

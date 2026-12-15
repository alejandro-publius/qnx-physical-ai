import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { compareBatch, batchReview } from '../web/port-batch.mjs';
import { probeSources } from '../ports/check.mjs';
import { portBaselines } from '../lib/port-kits.mjs';

const names = { control: 'Runner control', sqlite: 'SQLite', zlib: 'zlib', curl: 'libcurl', libpng: 'libpng' };
const refs = Object.entries(names).map(([id,name]) => ({
  id, name, digest: probeSources(id).digest,
  host: readFileSync(new URL('../ports/' + id + '/host.txt', import.meta.url), 'utf8').replaceAll('\r\n', '\n'),
}));
const [control, sqlite, zlib, curl, libpng] = refs.map(r => r.host);
const host = [sqlite, zlib, curl, libpng];
const row = (batch, id) => batch.rows.find(r => r.id === id);
const compare = texts => compareBatch(refs, texts, 'host');

// Parser fixtures only. No QNX capture is written or claimed as observed.
const fixture = (text, arch = 'x86_64') =>
  text.replace(/system=.+/, 'system=QNX release=8.0.3 machine=private_name arch=' + arch);

test('comparison validates the recorded sources and ordered tests before considering any local results', () => {
  const initial = compare([]);
  assert.equal(initial.matched, 0);
  assert.equal(initial.complete, false);
  assert.deepEqual(initial.outstanding, ['SQLite', 'zlib', 'libcurl', 'libpng']);
  assert.throws(() => batchReview(initial));
  for (const invalid of [refs.slice(1), [...refs, refs[0]], [...refs.slice(1), refs[1]]])
    assert.throws(() => compareBatch(invalid, host, 'host'), /reference/);
  const changed = refs.with(1, { ...refs[1], host: sqlite.replace('events=1', 'events=9') });
  assert.throws(() => compareBatch(changed, host, 'host'), /Unexpected/);
  assert.throws(() => compareBatch(refs, host, 'any'), /target/);
});

test('order does not matter across files and the optional runner can never count as a library', () => {
  const all = compare([libpng, zlib, curl, sqlite.replaceAll('\n', '\r\n')]);
  assert.equal(all.matched, 4);
  assert.equal(all.complete, true);
  assert.equal(row(all, 'control').state, 'missing');
  assert.deepEqual(all.rows.slice(0,4).map(r => r.cases.length), [4,3,3,2]);
  const only = compare([control]);
  assert.equal(only.complete, false);
  assert.equal(only.matched, 0);
  assert.equal(only.outstanding.length, 4);
  assert.equal(row(only, 'control').state, 'matched');
  const bundled = compare([...host, control]);
  assert.equal(bundled.complete, true);
  assert.equal(bundled.matched, 4);
  assert.match(batchReview(bundled, true), /Bundled Mac results/);
});

test('duplicate and malformed selections are never treated as a complete review', () => {
  for (const duplicate of [sqlite, sqlite.replace('events=1', 'events=9')]) {
    const batch = compare([duplicate, ...host]);
    assert.equal(batch.complete, false);
    assert.equal(batch.matched, 3);
    assert.equal(row(batch, 'sqlite').state, 'duplicate');
    assert.deepEqual(batch.outstanding, ['SQLite']);
  }
  for (const extra of ['<script>invalid</script>', null, 'a'.repeat(4097)]) {
    const batch = compare([...host, extra]);
    assert.equal(batch.unidentified, 1);
    assert.equal(batch.complete, false);
    assert.equal(batch.issues, 1);
    assert.doesNotMatch(batchReview(batch), /script|invalid/);
  }
  assert.equal(compare([...host, control, control]).complete, false);
  assert.throws(() => compare(Array(11).fill(sqlite)), /up to 10/);
});

test('changes to header, source, library, cases or terminator cannot pass', () => {
  for (const bad of [sqlite.replace('hub_port=1', 'hub_port=2'), sqlite.replace(refs[1].digest, refs[2].digest),
    sqlite.replace('library=sqlite', 'library=curl'), sqlite.replace('events=1', 'events=7'),
    sqlite.slice(0,-1), sqlite + 'extra\n', sqlite + zlib]) {
    const batch = compare([bad]);
    assert.equal(batch.matched, 0);
    assert.equal(batch.issues, 1);
    assert.throws(() => batchReview(batch));
  }
});

test('a change of target rechecks every file, including the control, without mixing architectures', () => {
  const mixed = [fixture(sqlite), fixture(zlib, 'aarch64'), curl, fixture(libpng), control];
  const x86 = compareBatch(refs, mixed, 'qnx-x86_64');
  assert.equal(x86.matched, 2);
  assert.equal(row(x86, 'control').state, 'rejected');
  assert.deepEqual(x86.outstanding, ['zlib','libcurl']);
  assert.match(row(x86, 'zlib').reason, /qnx-aarch64.*qnx-x86_64/);
  assert.equal(compareBatch(refs, mixed, 'qnx-aarch64').matched, 1);
  assert.equal(compare(mixed).matched, 1);
  assert.equal(compareBatch(refs, host, 'qnx-x86_64').matched, 0);
  for (const arch of ['x86_64','aarch64']) {
    const all = compareBatch(refs, host.map(text => fixture(text, arch)), 'qnx-' + arch);
    assert.equal(all.complete, true);
    assert.equal(all.matched, 4);
  }
});

test('a partial review includes the selected target, observed version, case names and exact source only for matches', () => {
  const sample = fixture(sqlite.replace(/version=.+/, 'version=3.99.0'));
  const batch = compareBatch(refs, [sample, zlib, '/Users/private/log.txt'], 'qnx-x86_64');
  const review = batchReview(batch);
  assert.match(review, /QNX 8\.0 · x86_64/);
  assert.match(review, /1 of 4 libraries matched/);
  assert.match(review, /Outstanding libraries — zlib, libcurl, libpng/);
  assert.match(review, /Returned version 3\.99\.0/);
  assert.match(review, /4 rows matched — baseline, rollback, retry, redelivery/);
  assert.ok(review.includes(refs[1].digest));
  assert.ok(!review.includes(refs[2].digest));
  assert.match(review, /Build ≠ run/);
  assert.doesNotMatch(review, /private|Users|\.txt|hub_port|machine=|Bundled|https?:/i);
  assert.doesNotMatch(JSON.stringify(batch), /private|Users|\.txt|machine=/);
});

test('mixed releases and host platforms retain individual observations but cannot form one complete comparison', () => {
  const logs = host.map(text => fixture(text));
  logs[1] = logs[1].replace('8.0.3', '8.0.0');
  const batch = compareBatch(refs, logs, 'qnx-x86_64');
  assert.equal(batch.matched, 4);
  assert.equal(batch.complete, false);
  assert.match(batch.warning, /different QNX releases/);
  const review = batchReview(batch);
  assert.match(review, /QNX 8\.0\.3 · x86_64/);
  assert.match(review, /QNX 8\.0\.0 · x86_64/);
  assert.match(review, /different QNX releases/);
  const linux = sqlite.replace(/system=.+/, 'system=Linux release=6.1.private machine=private arch=x86_64');
  const mixed = compare([linux, zlib, curl, libpng]);
  assert.equal(mixed.complete, false);
  assert.match(batchReview(mixed), /different host systems/);
  assert.doesNotMatch(batchReview(mixed), /private/);
});

test('the pinned QEMU boot matches twelve Mac cases and the separate control across the recorded versions', () => {
  const baselines = portBaselines();
  const guest = baselines.map(ref => ref.qnx);
  const batch = compareBatch(baselines, guest, 'qnx-x86_64');
  assert.equal(batch.complete, true);
  assert.equal(batch.recordedQnx, true);
  assert.equal(batch.matched, 4);
  assert.equal(batch.caseCount, 12);
  assert.deepEqual(batch.rows.map(r => [r.id, r.reference, r.version, r.cases.length]), [
    ['sqlite', '3.43.2', '3.50.4', 4],
    ['zlib', '1.2.12', '1.2.13', 3],
    ['curl', '8.7.1', '8.8.0', 3],
    ['libpng', '1.6.58', '1.6.58', 2],
    ['control', '1.0', '1.0', 1],
  ]);
  const review = batchReview(batch, 'qnx');
  assert.match(review, /Recorded QNX 8\.0\.0 · x86_64 · QEMU/);
  assert.match(review, /4 of 4 libraries matched · 12 cases matched/);
  assert.match(review, /Runner control \(optional\) — matched/);
  assert.match(review, /QNX guest version 3\.50\.4/);
  assert.match(review, /Recorded Mac version 3\.43\.2/);
  assert.match(review, /physical board/);
  assert.doesNotMatch(review, /locally selected|Bundled Mac results|x86pc|machine=|13 cases/);
  // Even a byte-for-byte copy submitted by the user must retain its local origin.
  const local = batchReview(batch);
  assert.match(local, /Results from locally selected files/);
  assert.doesNotMatch(local, /QEMU|Recorded QNX|Bundled Mac results/);
  assert.throws(() => batchReview(batch, true));
  const mac = compareBatch(baselines, baselines.map(r => r.host), 'host');
  assert.match(batchReview(mac, true), /Bundled Mac results/);
  assert.throws(() => batchReview(mac, 'qnx'));
});

test('other matching builds and subsets cannot be presented as the full recorded guest run', () => {
  const baselines = portBaselines();
  const guest = baselines.map(ref => ref.qnx);
  const changed = guest.map(text => text.replace('version=3.50.4', 'version=3.50.5'));
  const different = compareBatch(baselines, changed, 'qnx-x86_64');
  assert.equal(different.caseCount, 12);
  assert.equal(different.recordedQnx, false);
  assert.throws(() => batchReview(different, 'qnx'));
  const librariesOnly = compareBatch(baselines, guest.filter(text => !text.includes('library=control')), 'qnx-x86_64');
  assert.equal(librariesOnly.complete, true);
  assert.equal(librariesOnly.recordedQnx, false);
  assert.throws(() => batchReview(librariesOnly, 'qnx'));
  const wrong = compareBatch(baselines, guest, 'qnx-aarch64');
  assert.equal(wrong.matched, 0);
  assert.equal(wrong.caseCount, 0);
  assert.throws(() => batchReview(wrong, 'qnx'));
});

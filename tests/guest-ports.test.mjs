import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { probeSources } from '../ports/check.mjs';
import { inspectGuest, saveOrCheck } from '../ports/guest/check.mjs';
import { cases, checkReport } from '../web/port-report.mjs';

const ids = ['control', 'sqlite', 'zlib', 'curl', 'libpng'];
const sha = text => createHash('sha256').update(text).digest('hex');
const temp = t => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'hub-guest-ports-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const run = (...args) => spawnSync(process.execPath, ['ports/guest/check.mjs', ...args], {
  cwd: new URL('../', import.meta.url), env: { PATH: '' }, timeout: 10000, encoding: 'utf8',
});

test('offline staging produces exact C sources, fresh nonces and no evidence', t => {
  const first = temp(t), second = join(first, 'other');
  const read = (job, file) => readFileSync(join(job, 'src', file), 'utf8');
  const nonces = new Set();
  for (const job of [first, second]) {
    const staged = run('stage', job);
    assert.equal(staged.status, 0, staged.stderr);
    assert.deepEqual(readdirSync(job), ['src']);
    const nonce = read(job, 'nonce.txt');
    assert.match(nonce, /^[a-f0-9]{32}\n$/);
    nonces.add(nonce);
    for (const id of ids) {
      const { runner, probe, digest } = probeSources(id);
      assert.equal(read(job, id + '/probe.c'), probe);
      assert.equal(read(job, id + '/runner.c'), runner);
      assert.equal(read(job, id + '/digest.txt'), digest + '\n');
    }
    assert.equal(run('stage', job).status, 1);
    assert.equal(read(job, 'nonce.txt'), nonce);
    assert.match(run('verify', job).stderr, /build.tsv/);
    assert.ok(!existsSync(join(job, 'results')));
  }
  assert.equal(nonces.size, 2);
  writeFileSync(join(first, 'src/sqlite/probe.c'), 'changed');
  assert.match(run('verify', first).stderr, /source differs/);
});

// Synthetic parser inputs only. These never go to the filesystem or the CLI.
const nonce = 'a'.repeat(32);
function fixture(missing = {}) {
  let build = '', serial = 'boot messages\nHUB-SERIAL-ONLY-v1\nHUB-BEGIN ' + nonce + '\n';
  for (const id of ids) {
    const { digest } = probeSources(id);
    const reason = missing[id];
    build += [id, digest, reason ? 'unavailable' : 'built', reason ? '-' : sha('fixture ' + id),
      reason || 'ok'].join('\t') + '\n';
    if (reason) continue;
    const rows = id === 'control' ? ['case=publish status=ok delivered=1 duplicate=0'] : cases[id];
    serial += ['HUB-PROBE ' + id + ' BEGIN',
      'hub_port=1 source=' + digest + ' system=QNX release=8.0.0 machine=x86pc arch=x86_64',
      'library=' + id + ' version=1.0', ...rows, 'hub_end=ok', 'HUB-PROBE ' + id + ' END 0', ''].join('\n');
  }
  return { build, serial: serial + 'HUB-END ' + nonce + '\n' };
}
const inspect = ({ build, serial }) => inspectGuest(nonce, Buffer.from(build), Buffer.from(serial));

test('one complete boot returns deterministic, portable reports with source and build identities', () => {
  const input = fixture();
  input.serial = input.serial.replaceAll('\n', '\r\n') + 'console noise';
  const { summary, files } = inspect(input);
  assert.deepEqual(inspect(input), { summary, files });
  assert.equal(summary.status, 'verified');
  assert.equal(summary.buildSha256, sha(input.build));
  assert.equal(summary.serialSha256, sha(input.serial));
  assert.deepEqual(summary.probes.map(p => p.id), ids);
  assert.deepEqual(JSON.parse(files['summary.json']), summary);
  for (const probe of summary.probes) {
    const text = files[probe.id + '.txt'];
    assert.equal(probe.status, 'verified');
    assert.equal(probe.sourceSha256, probeSources(probe.id).digest);
    assert.equal(probe.binarySha256, sha('fixture ' + probe.id));
    assert.equal(probe.reportSha256, sha(text));
    assert.doesNotMatch(text, /\r|HUB-|noise|messages/);
    assert.equal(checkReport(probe.id, probe.sourceSha256, text, 'qnx-x86_64').rows.length, probe.cases);
  }
});

test('an unavailable dependency never counts as a pass, even with a successful control', () => {
  for (const absent of [{ curl: 'missing-header' }, { sqlite: 'compile-failed', zlib: 'missing-library',
    curl: 'missing-header', libpng: 'missing-dependency' }]) {
    const input = fixture(absent), { summary, files } = inspect(input);
    assert.equal(summary.status, 'partial');
    for (const p of summary.probes) {
      assert.equal(p.status, absent[p.id] ? 'unavailable' : 'verified');
      assert.equal(p.reason, absent[p.id] || 'ok');
      assert.equal(Boolean(files[p.id + '.txt']), !absent[p.id]);
      if (absent[p.id]) assert.equal(p.binarySha256, null);
    }
    assert.throws(() => inspect({ ...input, serial: fixture().serial }));
  }
  assert.throws(() => inspect(fixture({ control: 'compile-failed' })), /control/);
});

test('reject stale, duplicate, reordered, malformed and contradictory build rows', () => {
  const { build, serial } = fixture(), [first, second] = build.split('\n');
  for (const changed of [build.slice(0, -1), build + first + '\n', build.replace(first, second),
    build.replace(first + '\n' + second, second + '\n' + first), build.replace(probeSources('curl').digest, sha('stale')),
    build.replace(sha('fixture curl'), sha('fixture zlib')), build.replace(sha('fixture curl'), '-'),
    build.replace('built', 'unavailable'), build.replace('ok', 'missing-library'),
    fixture({ curl: 'unknown' }).build, build.replace('ok', 'ok\textra')]) {
    assert.throws(() => inspect({ build: changed, serial }));
  }
});

test('reject incomplete, replayed, inconsistent, host, wrong-architecture and failed serial runs', () => {
  const { build, serial } = fixture();
  for (const changed of [serial.slice(0, -1), serial + serial, serial + 'HUB-PROBE curl BEGIN\n',
    serial.replace(nonce, 'b'.repeat(32)), serial.replace('HUB-END', 'END'), serial.replace('END 0', 'END 1'),
    serial.replace('HUB-PROBE control BEGIN', 'HUB-PROBE zlib BEGIN'), serial.replace('hub_end=ok\n', ''),
    serial.replace('version=1.0', 'version=2.0'), serial.replace('arch=x86_64\n', 'arch=x86_64\r\r\n'),
    serial.replace('duplicate=0', 'duplicate=1'), serial.replace('Z_BUF_ERROR', 'other'), serial.replace('arch=x86_64', 'arch=aarch64'),
    serial.replace('QNX', 'Darwin'), serial.replace('8.0.0', '7.1.0'), serial.replace('8.0.0', '8.0.3'),
    serial.replace('x86pc', 'different'), serial.replace(probeSources('curl').digest, sha('wrong')),
    serial.replace('hub_port=1', 'hub_port=1 extra=1'), serial.replace('hub_port', '\uFEFFhub_port'),
    Buffer.concat([Buffer.from([0xff]), Buffer.from(serial)]), 'x'.repeat(1048577)]) {
    assert.throws(() => inspect({ build, serial: changed }));
  }
});

test('a repeat check reads the same files without rewriting or repairing earlier results', t => {
  // Exercise only the storage helper using neutral text, never synthetic receipts.
  const job = temp(t), files = { 'example.txt': 'plain text\n' }, path = join(job, 'results/example.txt');
  saveOrCheck(job, files);
  const before = statSync(path, { bigint: true });
  saveOrCheck(job, files);
  assert.equal(statSync(path, { bigint: true }).mtimeNs, before.mtimeNs);
  assert.throws(() => saveOrCheck(job, { 'example.txt': 'other text\n' }), /differs/);
  assert.equal(readFileSync(path, 'utf8'), files['example.txt']);
  rmSync(path);
  assert.throws(() => saveOrCheck(job, files), /differs/);
  assert.equal(existsSync(path), false);
});

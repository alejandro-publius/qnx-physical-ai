import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  appendFileSync, cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, renameSync,
  rmSync, symlinkSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { fieldKit, verifyResults } from '../lib/field-kit.mjs';

const cli = fileURLToPath(new URL('../scripts/field-kit.mjs', import.meta.url));
const sha = path => createHash('sha256').update(readFileSync(path)).digest('hex');
const read = path => readFileSync(path, 'utf8');
const bad = '0'.repeat(64);

function lab(t) {
  const dir = mkdtempSync(join(tmpdir(), 'hub field-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const env = { PATH: dir + ':' + process.env.PATH, TMPDIR: dir };
  for (const tool of ['ssh', 'qcc']) {
    writeFileSync(join(dir, tool), '#!/bin/sh\necho unexpected >> "$TMPDIR/used"\nexit 127\n', { mode: 0o700 });
  }
  const run = (command, args, cwd = dir, extra = {}) => {
    const result = spawnSync(command, args, { cwd, timeout: 90_000, encoding: 'utf8', env: { ...env, ...extra } });
    assert.ifError(result.error);
    assert.equal(result.signal, null);
    return result;
  };
  function node(script, args, status = 0, extra) {
    const result = run(process.execPath, [script, ...args], dir, extra);
    assert.equal(result.status, status, result.stderr);
    return status === 2 ? result.stderr : JSON.parse(result.stdout);
  }
  function unpack(target) {
    const zip = join(dir, target + '.zip');
    const info = node(cli, [target, zip]);
    const kit = join(dir, target);
    assert.equal(sha(zip), info.zipSha256);
    const extracted = run('unzip', ['-q', zip, '-d', kit]);
    assert.equal(extracted.status, 0, extracted.stderr);
    const script = join(kit, 'scripts/field-kit.mjs');
    assert.deepEqual(node(script, ['check', target, info.zipSha256]), info);
    return { kit, script, zip, hash: info.zipSha256 };
  }
  return { dir, run, node, unpack };
}

test('native kits are reproducible source only, target-specific and fail closed without SDP', t => {
  const { dir, node, unpack } = lab(t);
  const hashes = new Set();
  for (const target of ['x86_64', 'aarch64le']) {
    const { script, kit, zip, hash } = unpack(target);
    hashes.add(hash);
    const manifest = JSON.parse(read(join(kit, 'manifest.json')));
    assert.equal(manifest.target, target);
    assert.equal(manifest.recipe, 'board-bringup@1.0.0');
    for (const [name, digest] of Object.entries(manifest.sha256)) {
      assert.match(name, /^(?:LICENSE|[a-zA-Z0-9./-]+\.(?:sh|md|c|h|json|mjs))$/);
      assert.equal(sha(join(kit, name)), digest);
    }
    const again = fieldKit(target);
    assert.deepEqual(again.archive, readFileSync(zip));
    assert.match(again.inputs['run.sh'], /clock,mutex,pipe,shm,ipc,pulse/);
    assert.match(node(script, ['build', target, join(dir, 'out'), hash], 2), /SDP 8/);
    assert.equal(existsSync(join(dir, 'out')), false);
    node(cli, [target, zip], 2);
    assert.equal(sha(zip), hash);
  }
  assert.equal(hashes.size, 2);
  node(cli, ['host;uname', join(dir, 'bad.zip')], 2);
  assert.equal(existsSync(join(dir, 'bad.zip')), false);
  assert.equal(existsSync(join(dir, 'used')), false);
});

test('unpacked host kit builds real C, checks transfers and verifies returned data offline', t => {
  const { dir, run, node, unpack } = lab(t);
  const { kit, script, hash } = unpack('host');
  const prepared = join(dir, 'build');
  const build = ['build', 'host', prepared, hash];
  node(script, ['check', 'host', bad], 2);
  for (const name of ['runtime/probes.c', 'manifest.json']) {
    const path = join(kit, name);
    const original = read(path);
    appendFileSync(path, ' ');
    node(script, build, 2);
    assert.equal(existsSync(prepared), false);
    writeFileSync(path, original);
  }
  const { buildSha256 } = node(script, build);
  assert.equal(buildSha256, sha(join(prepared, 'SHA256SUMS')));
  node(script, build, 2);
  const broken = join(dir, 'broken');
  cpSync(prepared, broken, { recursive: true });
  appendFileSync(join(broken, 'events.txt'), 'bad');
  assert.match(run('/bin/sh', ['run.sh'], broken).stderr, /SHA-256 mismatch/);
  assert.equal(existsSync(join(broken, 'results/probes.json')), false);
  assert.throws(() => verifyResults('host', join(broken, 'results'), buildSha256), /Missing/);

  const board = join(dir, 'copy');
  cpSync(prepared, board, { recursive: true });
  const capture = run('/bin/sh', ['run.sh'], board);
  assert.equal(capture.status, 0, capture.stderr);
  assert.notEqual(run('/bin/sh', ['run.sh'], board).status, 0);
  const results = join(dir, 'returned');
  cpSync(join(board, 'results'), results, { recursive: true });
  const resultsSha256 = sha(join(results, 'SHA256SUMS'));
  assert.ok(capture.stdout.includes('resultsSha256 ' + resultsSha256));
  const args = ['verify', 'host', results, buildSha256, resultsSha256];
  const report = node(script, args, 0, { PATH: dir });
  assert.deepEqual(node(cli, args, 0, { PATH: dir }), report);
  assert.equal(report.zipSha256, hash);
  assert.match(report.scope, /No QNX execution/);
  assert.equal(report.status, 'pass');
  assert.equal(report.samples, 500);
  assert.deepEqual(report.probes.map(row => row.id), ['clock', 'mutex', 'pipe', 'shm']);
  assert.deepEqual(report.replays.map(pair => pair.consumer), ['scoreboard', 'platform']);
  for (const { reproduced, legacy, fixed } of report.replays) {
    assert.ok(reproduced && fixed.passed);
    assert.equal(legacy.firstMismatch, 5);
    assert.equal(fixed.actual[4], 12);
  }
  assert.equal(existsSync(join(dir, 'used')), false);
  assert.throws(() => verifyResults('x86_64', results, buildSha256), /selected kit/);
  assert.throws(() => verifyResults('host', results, bad), /Build SHA/);
  assert.throws(() => verifyResults('host', results, buildSha256, bad), /Results SHA/);

  const verify = () => verifyResults('host', results, buildSha256);
  const extra = join(results, 'extra');
  writeFileSync(extra, 'unexpected');
  assert.throws(verify, /unexpected/);
  unlinkSync(extra);
  const fixed = join(results, 'platform-fixed.txt');
  const saved = join(dir, 'saved');
  renameSync(fixed, saved);
  symlinkSync(saved, fixed);
  assert.throws(verify, /ELOOP|symbolic link/);
  unlinkSync(fixed);
  renameSync(saved, fixed);

  // Even internally consistent, rehashed data must pass the independent oracle.
  const sums = join(results, 'SHA256SUMS');
  const rehash = (name, data) => {
    const path = join(results, name);
    const prior = sha(path) + '  ' + name;
    writeFileSync(path, data);
    writeFileSync(sums, read(sums).replace(prior, sha(path) + '  ' + name));
  };
  assert.equal(readdirSync(results).length, 8);
  rehash('platform-fixed.txt', read(join(results, 'platform-legacy.txt')));
  node(script, args, 2);
  const failure = node(script, args.slice(0, -1), 1);
  assert.equal(failure.status, 'fail');
  assert.equal(failure.replays[1].fixed.firstMismatch, 5);
  rehash('platform-legacy.txt', '7\n');
  assert.throws(verify, /observation/);
  rehash('platform-legacy.txt', read(fixed));
  const raw = JSON.parse(read(join(results, 'probes.json')));
  raw.results[0].p99_ns = -1;
  rehash('probes.json', JSON.stringify(raw) + '\n');
  assert.throws(verify, /timing/);
});

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync,
  symlinkSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { verifyTargetCheck } from '../lib/target-check.mjs';

const cli = fileURLToPath(new URL('../scripts/target-check.mjs', import.meta.url));
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const save = (path, data) => writeFileSync(path, JSON.stringify(data, null, 2) + '\n');
const sha = path => createHash('sha256').update(readFileSync(path)).digest('hex');

function sandbox(t) {
  const dir = mkdtempSync(join(tmpdir(), 'target check-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  const stub = (name, body) => writeFileSync(join(bin, name), '#!/bin/sh\nset -eu\n' + body, { mode: 0o700 });
  // Keep all tests hermetic even on a configured runner.
  const env = {
    PATH: bin + ':' + process.env.PATH, TMPDIR: dir, LAB: dir,
    QNXHUB_SSH: 'test@private-alias', QNX_HOST: 'local-sdp', QNX_TARGET: 'target-sdp',
  };
  function run(args, options = {}) {
    const result = spawnSync(process.execPath, [cli, ...args], {
      cwd: dir, encoding: 'utf8', timeout: 90_000, env: { ...env, ...options },
    });
    assert.ifError(result.error);
    assert.equal(result.signal, null);
    return { ...result, data: result.stdout && JSON.parse(result.stdout) };
  }
  return { dir, env, stub, run };
}

test('default runs the real host C subset, verifies offline and rejects altered evidence', async t => {
  const { dir, run, stub } = sandbox(t);
  for (const tool of ['qcc', 'ssh']) stub(tool, 'echo unexpected >> "$LAB/network"; exit 127');
  const out = join(dir, 'host');
  const capture = run(['run', out], { TMPDIR: '.' });
  assert.ok([0, 1].includes(capture.status), capture.stderr);
  const { data } = capture;
  assert.equal(data.target, 'host');
  assert.match(data.scope, /No QNX execution/);
  assert.equal(data.preflight.status, 'pass');
  assert.equal(data.checks.length, 7);
  assert.equal(data.checks.filter(c => c.ref).length, 5);
  assert.equal(data.checks.filter(c => c.reproduced && c.status === 'pass').length, 2);
  const manifest = join(out, 'manifest.json');
  assert.equal(sha(manifest), data.manifestSha256);
  for (const job of data.checks) assert.equal(sha(join(out, job.file)), job.sha256);
  const verify = run(['verify', out, '--sha256', data.manifestSha256, '--expect', 'host'], { PATH: dir });
  assert.equal(verify.status, capture.status, verify.stderr);
  assert.deepEqual(verify.data, data);
  assert.equal(existsSync(join(dir, 'network')), false);
  assert.equal(run(['run', out]).status, 2);
  assert.equal(sha(manifest), data.manifestSha256);
  assert.equal(run(['verify', out, '--expect', 'aarch64le']).status, 2);
  assert.equal(run(['verify', out, '--sha256', '0'.repeat(64)]).status, 2);

  const original = read(manifest);
  const modified = structuredClone(original);
  modified.checks[0].file = '../outside.json';
  save(manifest, modified);
  await assert.rejects(verifyTargetCheck(out), /Manifest differs/);
  save(manifest, original);

  const first = join(out, data.checks[0].file);
  const copy = join(dir, 'original');
  renameSync(first, copy);
  await assert.rejects(verifyTargetCheck(out), /incomplete/);
  symlinkSync(copy, first);
  await assert.rejects(verifyTargetCheck(out), /ELOOP|symbolic link/);
  unlinkSync(first);
  renameSync(copy, first);
  writeFileSync(join(out, 'untracked'), 'x');
  await assert.rejects(verifyTargetCheck(out), /Unexpected files/);
  unlinkSync(join(out, 'untracked'));

  // Matching rehashed files do not override independent report validation.
  const badRun = read(first);
  badRun.passed = !badRun.passed;
  save(first, badRun);
  original.checks[0].sha256 = sha(first);
  save(manifest, original);
  await assert.rejects(verifyTargetCheck(out), /verdict/);
});

// Test fixtures stay in disposable directories. Neither stub can connect to a
// guest. The shell launchers still compile via the selected command, dispatch
// over their own SSH arguments and validate the resulting streams.
function simulated(t) {
  const box = sandbox(t);
  const { stub, env } = box;
  Object.assign(env, {
    PATH: box.dir + '/bin:/usr/bin:/bin', SYSTEM: 'QNX', CPU: 'x86_64', RELEASE: '8.0.0', FAULT: '',
  });
  stub('qcc', `
    echo "$1" >> "$LAB/compiler"
    [ "$FAULT" != compiler ] || exit 1
    while [ "$1" != -o ]; do shift; done
    printf 'test-only' > "$2"
  `);
  stub('ssh', `
    while [ "$1" != -- ]; do echo "$1" >> "$LAB/options"; shift; done
    shift
    [ "$1" = "$QNXHUB_SSH" ]
    [ "$#" = 2 ]
    case "$2" in
      'set -- '*) ;;
      *)
        [ "$FAULT" != utilities ] || exit 42
        [ "$FAULT" != temporary ] || exit 43
        [ "$FAULT" != banner ] || echo 'banner'
        printf '%s\\n' "$SYSTEM" "$RELEASE" "$CPU"
        exit 0 ;;
    esac
    cat >/dev/null
    set -- $(printf '%s\\n' "$2" | head -n 1)
    echo "$3 $4" >> "$LAB/dispatch"
    case "$4" in
      legacy|fixed)
        value=12
        if [ "$4" = legacy ] && [ "$FAULT" != no-defect ]; then value=9; fi
        if [ "$4" = fixed ] && [ "$FAULT" = fixed ]; then value=8; fi
        printf '%s\\n' 7 8 10 12 "$value" 13 13 14
        exit 0 ;;
      clock)
        if [ "$FAULT" = partial ]; then echo '{"schema":1}'; exit 0; fi ;;
      clock,mutex)
        if [ "$FAULT" = budget-then-partial ]; then exit 1; fi ;;
    esac
    printf '{"schema":1,"system":"QNX","target":"%s","arch":"%s","samples":%s,"results":[' "$3" "$3" "$5"
    IFS=,
    comma=''
    for probe in $4; do
      ns=1
      if [ "$FAULT" = budget ] && [ "$4" = ipc ]; then ns=5000001; fi
      if [ "$FAULT" = budget-then-partial ] && [ "$4" = clock ]; then ns=1000001; fi
      printf '%s{"id":"%s","status":"pass","p50_ns":1,"p99_ns":%s,"max_ns":%s}' "$comma" "$probe" "$ns" "$ns"
      comma=,
    done
    echo ']}'
  `);
  return box;
}

test('simulated native labels enforce variant, probe coverage and replay identity', async t => {
  const { dir, run } = simulated(t);
  for (const [target, CPU] of [['aarch64le', 'arm64'], ['x86_64', 'amd64']]) {
    const out = join(dir, target);
    const result = run(['run', out, '--qnx', target], { CPU });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.data.target, target);
    assert.equal(result.data.preflight.processor, CPU);
    assert.equal(result.data.checks.length, 11);
    assert.equal(result.data.status, 'pass');
    assert.doesNotMatch(result.stdout, /private-alias|local-sdp|target-sdp/);
    assert.match(result.data.scope, /unauthenticated/);
    assert.deepEqual(read(join(out, 'mailbox-pair.json')).results.map(row => row.id), ['ipc', 'pulse']);
    const calls = name => readFileSync(join(dir, name), 'utf8').trim().split('\n');
    assert.ok(calls('compiler').slice(-14).every(flag => flag === '-Vgcc_nto' + target));
    assert.equal(calls('dispatch').filter(call => call.startsWith(target + ' ')).length, 13);
    for (const flag of ['-T', 'BatchMode=yes', 'StrictHostKeyChecking=yes', 'ForwardAgent=no']) {
      assert.ok(calls('options').includes(flag));
    }
    assert.deepEqual(await verifyTargetCheck(out, { expect: target }), result.data);
    const manifest = join(out, 'manifest.json');
    const modified = read(manifest);
    modified.preflight.release = '7.1';
    save(manifest, modified);
    await assert.rejects(verifyTargetCheck(out), /preflight/);
    modified.preflight.release = '8.0.0';
    const pair = join(out, 'platform-pair.json');
    save(pair, read(join(out, 'scoreboard-pair.json')));
    modified.checks.at(-1).sha256 = sha(pair);
    save(manifest, modified);
    await assert.rejects(verifyTargetCheck(out), /slot/);
  }
});

test('simulated preflight failures never transfer and malformed options never opt in', async t => {
  const { dir, run } = simulated(t);
  for (const args of [
    ['--qnx', 'host'], ['--qnx', 'arm64'], ['--qnx', 'x86_64', 'extra'], ['x86_64'],
  ]) assert.equal(run(['run', 'invalid', ...args]).status, 2);
  assert.equal(existsSync(join(dir, 'invalid')), false);
  let i = 0;
  for (const [options, reason] of [
    [{ QNXHUB_SSH: '-oBad=1' }, 'environment'], [{ QNX_TARGET: '' }, 'environment'],
    [{ FAULT: 'compiler' }, 'compiler'], [{ SYSTEM: 'Darwin' }, 'identity'],
    [{ QNX_HOST: '   ' }, 'environment'],
    [{ RELEASE: '7.1' }, 'identity'], [{ RELEASE: '8..0' }, 'identity'],
    [{ CPU: 'arm64' }, 'identity'], [{ FAULT: 'banner' }, 'ssh'],
    [{ FAULT: 'utilities' }, 'utilities'], [{ FAULT: 'temporary' }, 'temporary'],
  ]) {
    const out = join(dir, 'preflight-' + ++i);
    const result = run(['run', out, '--qnx', 'x86_64'], options);
    assert.equal(result.status, 2);
    assert.equal(result.data.status, 'incomplete');
    assert.equal(result.data.preflight.reason, reason);
    assert.ok(result.data.checks.every(job => job.status === 'skipped'));
    assert.deepEqual(readdirSync(out), ['manifest.json']);
    assert.deepEqual(await verifyTargetCheck(out), result.data);
    if (i <= 2) assert.equal(existsSync(join(dir, 'compiler')), false);
    if (i <= 3) assert.equal(existsSync(join(dir, 'options')), false);
  }
  assert.equal(existsSync(join(dir, 'dispatch')), false);
});

test('incomplete transport preserves prior reports and never counts as a pass', async t => {
  const { dir, run } = simulated(t);
  const out = join(dir, 'partial');
  const result = run(['run', out, '--qnx', 'x86_64'], { FAULT: 'partial' });
  assert.equal(result.status, 2);
  assert.equal(result.data.status, 'incomplete');
  assert.deepEqual(result.data.checks.map(c => c.status), ['pass', 'incomplete', ...Array(9).fill('skipped')]);
  assert.deepEqual(readdirSync(out).sort(), ['manifest.json', 'posix-baseline.json']);
  assert.deepEqual(await verifyTargetCheck(out), result.data);
  assert.equal(run(['verify', out]).status, 2);

  const mixed = join(dir, 'mixed');
  const interrupted = run(['run', mixed, '--qnx', 'x86_64'], { FAULT: 'budget-then-partial' });
  assert.equal(interrupted.status, 2);
  assert.equal(interrupted.data.status, 'incomplete');
  assert.deepEqual(interrupted.data.checks.slice(0, 3).map(c => c.status), ['pass', 'fail', 'incomplete']);
  assert.deepEqual(interrupted.data.checks[1].failedProbes, ['clock']);
  assert.deepEqual(await verifyTargetCheck(mixed), interrupted.data);
});

test('budget breaches and both unexpected replay outcomes retain all measured evidence', async t => {
  const { dir, run } = simulated(t);
  for (const FAULT of ['budget', 'fixed', 'no-defect']) {
    const out = join(dir, FAULT);
    const result = run(['run', out, '--qnx', 'x86_64'], { FAULT });
    assert.equal(result.status, 1, result.stderr);
    assert.equal(result.data.status, 'fail');
    assert.equal(readdirSync(out).length, 12);
    const failed = result.data.checks.filter(c => c.status === 'fail');
    if (FAULT === 'budget') assert.deepEqual(failed.map(c => c.failedProbes), [['ipc']]);
    else {
      assert.equal(failed.length, 2);
      assert.equal(failed[0].reproduced, FAULT !== 'no-defect');
      assert.equal(failed[0].fixedFirstMismatch, FAULT === 'fixed' ? 5 : null);
    }
    const verified = run(['verify', out, '--expect', 'x86_64'], { PATH: dir });
    assert.equal(verified.status, 1);
    assert.deepEqual(verified.data, result.data);
  }
});

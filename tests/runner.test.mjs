import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile, execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const runner = fileURLToPath(new URL('../runtime/run.sh', import.meta.url));
const exec = promisify(execFile);

function sandbox(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'qnx hub runner-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const env = { PATH: process.env.PATH, TMPDIR: join(cwd, 'local') };
  mkdirSync(env.TMPDIR);
  return { cwd, env, encoding: 'utf8', timeout: 60_000 };
}

function invoke(box, args, overrides = {}) {
  const options = { ...box, env: { ...box.env, ...overrides } };
  const child = spawnSync('/bin/bash', [runner, ...args], options);
  assert.ifError(child.error);
  assert.equal(child.signal, null);
  assert.deepEqual(readdirSync(box.env.TMPDIR), [], 'local workdir leaked');
  return child;
}

function rejected(child, reason) {
  assert.notEqual(child.status, 0);
  assert.equal(child.stdout, '', 'a failed run must never emit evidence');
  assert.match(child.stderr, reason);
}

test('real host probes run concurrently with independent workdirs at both sample limits', async t => {
  const box = sandbox(t);
  const uname = option => execFileSync('uname', [option], { encoding: 'utf8' }).trim();
  const steps = ['pipe', 'shm', 'mutex', 'clock'];
  await Promise.all([20, 5000].map(async samples => {
    const { stdout } = await exec('/bin/bash', [runner, 'host', steps.join(','), String(samples)], box);
    const { results, ...header } = JSON.parse(stdout);
    assert.deepEqual(header, { schema: 1, target: 'host', system: uname('-s'), arch: uname('-m'), samples });
    assert.deepEqual(results.map(row => row.id), steps);
    for (const { status, p50_ns, p99_ns, max_ns } of results) {
      assert.equal(status, 'pass');
      assert.ok([p50_ns, p99_ns, max_ns].every(Number.isSafeInteger));
      assert.ok(0 <= p50_ns && p50_ns <= p99_ns && p99_ns <= max_ns);
    }
  }));
  assert.deepEqual(readdirSync(box.env.TMPDIR), []);
});

test('rejects malformed input and native-only host requests before compiling', t => {
  const box = sandbox(t);
  box.env.PATH = box.cwd; // No external tools on PATH, even if the machine has an SDP.
  const bad = (args, reason) => rejected(invoke(box, args), reason);
  bad([], /Usage/);
  bad(['host', 'clock', '20', 'extra'], /Usage/);
  bad(['arm64', 'clock', '20'], /Target/);
  for (const value of ['0', '19', '5001', '020', '-20', '20.0', '2e2', '20\n', 'a[$(echo x)]']) {
    bad(['host', 'clock', value], /Samples/);
  }
  for (const value of ['', 'clock,', ',clock', 'clock,,pipe', 'clock, pipe', 'clock\npipe', 'clock;id', 'x']) {
    bad(['host', value, '20'], /step/i);
  }
  bad(['host', 'clock,pipe,clock', '20'], /Duplicate/);
  for (const id of ['ipc', 'pulse']) bad(['host', 'clock,' + id, '20'], /requires a QNX/);
  for (const destination of ['', '-oProxyCommand=x', 'a@-b', 'a b', 'a@b@c', 'a:22', 'a;id', 'a\nb']) {
    rejected(invoke(box, ['x86_64', 'ipc', '20'], { QNXHUB_SSH: destination }), /QNXHUB_SSH/);
  }
  rejected(invoke(box, ['aarch64le', 'pulse', '20'], { QNXHUB_SSH: 'board' }), /qcc/);
});

// Exercise the actual remote shell fragment locally. These stand-ins never
// connect to a machine, compile for QNX, or produce benchmark measurements.
function simulatedTransport(t) {
  const box = sandbox(t);
  const { cwd, env } = box;
  for (const dir of ['bin', 'guest-bin', 'guest']) mkdirSync(join(cwd, dir));
  const stub = (name, body) => writeFileSync(join(cwd, name), '#!/bin/sh\nset -eu\n' + body, { mode: 0o700 });
  Object.assign(env, {
    LAB: cwd, PATH: `${cwd}/bin:/usr/bin:/bin`, QNXHUB_SSH: 'ci@lab-1.example',
    SYSTEM: 'QNX', RELEASE: '8.0.0', PROCESSOR: 'x86_64', FAULT: '',
  });
  stub('bin/qcc', `
    printf '%s\\n' "$@" > "$LAB/compile"
    echo 'compiler diagnostic'
    if [ "$FAULT" = compile ]; then exit 1; fi
    while [ "$1" != -o ]; do shift; done
    cat "$LAB/stub-probe" > "$2"
  `);
  stub('bin/ssh', `
    while [ "$1" != -- ]; do echo "$1" >> "$LAB/ssh"; shift; done
    shift
    [ "$#" = 2 ]
    [ "$1" = "$QNXHUB_SSH" ]
    export PATH="$LAB/guest-bin:/usr/bin:/bin"
    if [ "$FAULT" = truncate ]; then exec </dev/null; fi
    if [ "$FAULT" = banner ]; then echo 'login banner'; fi
    exec /bin/sh -c "$2"
  `);
  stub('guest-bin/uname', `
    case "$1" in
      -s) echo "$SYSTEM" ;;
      -r) echo "$RELEASE" ;;
      -p) echo "$PROCESSOR" ;;
      -m) echo 'board-name' ;;
      *) exit 1 ;;
    esac
  `);
  stub('guest-bin/mktemp', `
    [ "$#" = 1 ]
    echo "$1" > "$LAB/staged"
    exec /usr/bin/mktemp "$LAB/guest/probe.XXXXXXXXXX"
  `);
  stub('stub-probe', `
    printf '%s\\n' "$@" > "$LAB/args"
    echo '{"simulation":true}'
    if [ "$FAULT" = probe ]; then exit 1; fi
  `);
  return box;
}

test('simulated qcc and SSH dispatch each variant, preserving ordered native arguments', t => {
  const box = simulatedTransport(t);
  const lines = name => readFileSync(join(box.cwd, name), 'utf8').trim().split('\n');
  for (const [target, processor] of [
    ['x86_64', 'x86_64'], ['x86_64', 'amd64'], ['aarch64le', 'aarch64le'],
    ['aarch64le', 'aarch64'], ['aarch64le', 'arm64'],
  ]) {
    const args = [target, 'pulse,mutex,clock,ipc,shm,pipe', '200'];
    const child = invoke(box, args, { PROCESSOR: processor, QNXHUB_SSH: processor === 'arm64' ? 'board' : box.env.QNXHUB_SSH });
    assert.equal(child.status, 0, child.stderr);
    assert.equal(child.stdout, '{"simulation":true}\n');
    assert.match(child.stderr, /compiler diagnostic/);
    assert.ok(lines('compile').includes('-Vgcc_nto' + target));
    assert.deepEqual(lines('args'), args);
    assert.deepEqual(readdirSync(join(box.cwd, 'guest')), []);
  }
  for (const flag of ['-T', 'BatchMode=yes', 'StrictHostKeyChecking=yes', 'ForwardAgent=no']) {
    assert.ok(lines('ssh').includes(flag), flag);
  }
});

test('simulated mismatched OS, release and processor stop before remote staging', t => {
  const box = simulatedTransport(t);
  const args = ['x86_64', 'ipc', '20'];
  rejected(invoke(box, args, { SYSTEM: 'Linux' }), /QNX OS 8/);
  for (const release of ['7.1.0', '9.0.0', '80.0', '8.', '8..0', '8.0bad']) {
    rejected(invoke(box, args, { RELEASE: release }), /QNX OS 8|Invalid QNX release/);
  }
  rejected(invoke(box, args, { PROCESSOR: 'aarch64le' }), /Processor/);
  assert.equal(existsSync(join(box.cwd, 'staged')), false);
});

test('simulated failures never leak partial output or remote files', t => {
  const box = simulatedTransport(t);
  const fail = (fault, reason) => {
    rejected(invoke(box, ['x86_64', 'clock', '20'], { FAULT: fault }), reason);
    assert.deepEqual(readdirSync(join(box.cwd, 'guest')), []);
  };
  fail('compile', /compiler diagnostic/);
  assert.equal(existsSync(join(box.cwd, 'ssh')), false);
  fail('truncate', /Incomplete probe transfer/);
  assert.equal(existsSync(join(box.cwd, 'args')), false);
  fail('probe', /session failed/);
  fail('banner', /JSON object/);
});

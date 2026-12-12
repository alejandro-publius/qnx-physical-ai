import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const launcher = fileURLToPath(new URL('../replay/run.sh', import.meta.url));
const one = '1\n2 5 0\n';
const host = ['host', 'platform', 'fixed'];

function run(args, input = one, env = {}) {
  const result = spawnSync('/bin/bash', [launcher, ...args], {
    env: { PATH: process.env.PATH, TMPDIR: tmpdir(), ...env },
    timeout: 30_000, encoding: 'utf8', input,
  });
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  return result;
}

function rejects(result) {
  assert.notEqual(result.status, 0);
  assert.equal(result.stdout, '');
  assert.ok(result.stderr);
}

test('both C displays isolate generations, ignore duplicates and continue after a stale update', () => {
  const events = '7\n1 999 98\n2 1 0\n2 1 9\n1 999 99\n2 1 3\n2 5 7\n2 4 8\n';
  for (const consumer of ['scoreboard', 'platform']) {
    for (const [mode, expected] of [
      ['legacy', '98\n0\n0\n99\n3\n7\n7\n'],
      ['fixed', '98\n0\n0\n0\n0\n7\n7\n'],
    ]) {
      const result = run(['host', consumer, mode], events);
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.stdout, expected);
    }
  }
});

test('host transport accepts maximum request and response lengths', () => {
  const result = run(host, '64\n' + '999 999 99\n'.repeat(64));
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, '99\n'.repeat(64));
});

test('runtime only accepts a complete bounded stream and a fixed consumer, mode and target', () => {
  for (const input of [
    '', '0\n', '01\n1 1 1\n', '65\n' + '1 1 1\n'.repeat(65),
    '2\n1 1 1\n', '1\n1 1 1', '1\n1 1 1\n\n', '1\n1 1 1\n2 1 2\n',
    '1\n0 1 1\n', '1\n1 0 1\n', '1\n1000 1 1\n', '1\n1 1000 1\n',
    '1\n1 1 -1\n', '1\n1 1 100\n', '1\n01 1 1\n', '1\n1\t1 1\n', '1\n1 1 1\r\n',
    '1\n1 1 1\n\0', '1\n1 1 $(true)\n', '1'.repeat(800),
  ]) rejects(run(host, input));
  for (const args of [
    [], [...host, 'extra'], ['host', '../platform', 'fixed'], ['host', 'platform', 'both'],
    ['unlisted', 'platform', 'legacy'], ['x86_64', 'scoreboard', 'fixed'],
  ]) rejects(run(args, one, { QNXHUB_SSH: '-oNotAnAlias' }));
});

// Local stand-ins exercise the real remote shell, never a QNX build or network.
function simulate(t) {
  const root = mkdtempSync(join(tmpdir(), 'display dispatch-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const name of ['bin', 'utils', 'guest', 'work']) mkdirSync(join(root, name));
  function stub(name, body) {
    writeFileSync(join(root, name), '#!/bin/sh\nset -eu\n' + body, { mode: 0o700 });
  }
  stub('bin/qcc', `
    echo "$1" > "$LAB/variant"
    while [ "$1" != -o ]; do shift; done
    cat "$LAB/fake-display" > "$2"
  `);
  stub('bin/ssh', `
    while [ "$1" != -- ]; do echo "$1" >> "$LAB/options"; shift; done
    shift
    [ "$#" = 2 ] && [ "$1" = "$QNXHUB_SSH" ] || exit 3
    export PATH="$LAB/utils:/usr/bin:/bin"
    if [ "$FAULT" = banner ]; then echo 'Welcome'; fi
    if [ "$FAULT" = truncate ]; then exec < /dev/null; fi
    exec /bin/sh -c "$2"
  `);
  stub('utils/uname', `
    case "$1" in -s) echo "$SYSTEM";; -r) echo "$RELEASE";; -p) echo "$CPU";; *) exit 3;; esac
  `);
  stub('utils/mktemp', `
    printf '%s\\n' "$1" > "$LAB/staged"
    exec /usr/bin/mktemp "$LAB/guest/example.XXXXXXXXXX"
  `);
  stub('fake-display', `
    echo "$@" > "$LAB/args"
    cat > "$LAB/stdin"
    case "$FAULT" in
      partial) printf 0 ;;
      excess) printf '0\\n9\\n' ;;
      out-of-range) printf '100\\n' ;;
      nonzero) echo 0; exit 1 ;;
      *) echo 0 ;;
    esac
  `);
  function dispatch(target, options = {}) {
    const result = run([target, 'scoreboard', 'legacy'], one, {
      LAB: root, TMPDIR: join(root, 'work'), PATH: join(root, 'bin') + ':/usr/bin:/bin',
      SYSTEM: 'QNX', RELEASE: '8.0.0', CPU: target, FAULT: '', QNXHUB_SSH: 'ci@lab-1',
      ...options,
    });
    for (const dir of ['guest', 'work']) assert.deepEqual(readdirSync(join(root, dir)), []);
    return result;
  }
  return { root, dispatch, read: name => readFileSync(join(root, name), 'utf8') };
}

test('simulated native transfers preserve event boundaries, mode and strict SSH options', t => {
  const { dispatch, read } = simulate(t);
  for (const target of ['aarch64le', 'x86_64']) {
    const result = dispatch(target);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, '0\n');
    assert.equal(read('stdin'), one);
    assert.equal(read('args'), target + ' legacy\n');
    assert.equal(read('variant'), '-Vgcc_nto' + target + '\n');
  }
  for (const arg of ['-T', 'BatchMode=yes', 'StrictHostKeyChecking=yes', 'ForwardAgent=no']) {
    assert.ok(read('options').split('\n').includes(arg));
  }
});

test('native preflight rejects an incorrect guest and never publishes incomplete simulated runs', t => {
  const { root, dispatch } = simulate(t);
  for (const options of [
    { SYSTEM: 'Linux' }, { RELEASE: '7.1' }, { RELEASE: '8..1' }, { CPU: 'arm64' },
  ]) rejects(dispatch('x86_64', options));
  assert.equal(existsSync(join(root, 'staged')), false);
  for (const FAULT of ['truncate', 'banner', 'partial', 'excess', 'out-of-range', 'nonzero']) {
    rejects(dispatch('x86_64', { FAULT }));
  }
});

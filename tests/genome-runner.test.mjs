import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const input = '2 25\n0 101 0 3133712345\n383 65535 10000 4294967295\n';

// Only the transport is under test. A temporary C reader fingerprints every
// byte, including the final newline. Its JSON includes intentional whitespace.
const mock = String.raw`
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

int main(int argc, char **argv) {
    (void)argv;
    if (argc != 1 || getenv("counters")) return 2;
    uint32_t hash = 0;
    unsigned count = 0;
    int c;
    while ((c = getchar()) != EOF) {
        hash = hash * 33u + (unsigned)c;
        ++count;
    }
    const char *fault = getenv("FAULT");
    if (!strcmp(fault, "large")) {
        printf("{\"test\":\"%05000d\"}\n", 0);
        return 0;
    }
    printf("{ \"bytes\": %u, \"check\": %u }\n", count, (unsigned)hash);
    return !strcmp(fault, "exit");
}
`;

function expected(text) {
  let hash = 0;
  for (const byte of Buffer.from(text)) hash = (hash * 33 + byte) >>> 0;
  return `{ "bytes": ${text.length}, "check": ${hash} }\n`;
}

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'hub relay-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const sub of ['src', 'tmp', 'bin', 'guest', 'guest-bin']) mkdirSync(join(dir, sub));
  const runner = join(dir, 'src/run.sh');
  copyFileSync(new URL('../genome/run.sh', import.meta.url), runner);
  writeFileSync(join(dir, 'src/relay.c'), mock);
  const env = {
    LAB: dir, PATH: `${dir}/bin:${process.env.PATH}`, TMPDIR: join(dir, 'tmp'),
    QNXHUB_SSH: 'ci@guest.example', SYSTEM: 'QNX', PROCESSOR: 'x86_64', RELEASE: '8.0.0',
    FAULT: '', counters: 'inherited-export-flag',
  };
  const stub = (path, body) => writeFileSync(join(dir, path), '#!/bin/sh\nset -eu\n' + body, { mode: 0o700 });
  // The fake qcc builds a real host executable, including embedded NULs.
  // The fake SSH runs the actual remote script with local dd and a fake uname.
  stub('bin/qcc', `
    echo "$1" > "$LAB/variant"
    shift
    echo 'compiler diagnostic'
    if [ "$FAULT" = compile ]; then exit 1; fi
    exec cc "$@"
  `);
  stub('bin/ssh', `
    printf '%s\\n' "$@" > "$LAB/command"
    while [ "$1" != -- ]; do shift; done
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
      *) exit 1 ;;
    esac
  `);
  stub('guest-bin/mktemp', `
    echo "$1" > "$LAB/staged"
    exec /usr/bin/mktemp "$LAB/guest/relay.XXXXXXXXXX"
  `);

  function run(args, text = input, options = {}) {
    const child = spawnSync('/bin/bash', [runner, ...args], {
      cwd: dir, env: { ...env, ...options }, input: text, encoding: 'utf8', timeout: 30_000,
    });
    assert.ifError(child.error);
    assert.equal(child.signal, null);
    for (const sub of ['tmp', 'guest']) assert.deepEqual(readdirSync(join(dir, sub)), [], sub);
    return child;
  }
  return { run, has: path => existsSync(join(dir, path)), read: path => readFileSync(join(dir, path), 'utf8') };
}

function reject(child, reason) {
  assert.notEqual(child.status, 0);
  assert.equal(child.stdout, '');
  assert.match(child.stderr, reason);
}

test('relay wrapper preserves host stdin and JSON bytes through the transport limit', t => {
  const { run, has } = fixture(t);
  // The mock deliberately accepts more numeric bytes than the real protocol.
  for (const text of [input, '1'.repeat(65535) + '\n']) {
    const child = run(['host'], text);
    assert.equal(child.status, 0, child.stderr);
    assert.equal(child.stdout, expected(text));
  }
  assert.equal(has('variant'), false);
  assert.equal(has('command'), false);
});

test('relay rejects files, extra arguments, unsafe destinations and nonnumeric data before sending', t => {
  const { run, has } = fixture(t);
  // Argument and destination checks exit before reading stdin. Writing to
  // that closing pipe can race the expected diagnostic and raise EPIPE.
  reject(run([], ''), /Usage/);
  reject(run(['host', 'file'], ''), /Usage/);
  reject(run(['x86_64;id'], ''), /Target/);
  for (const text of ['', '1'.repeat(65536) + '\n', input + '\0', 'abc\n', '1 1\n$(id)\n', '1 1']) {
    reject(run(['x86_64'], text), /stdin|numeric counters/);
  }
  for (const destination of ['', '-oProxyCommand=x', 'qnx -p 2222', 'guest;id', 'u@a@b']) {
    reject(run(['x86_64'], '', { QNXHUB_SSH: destination }), /QNXHUB_SSH/);
  }
  assert.equal(has('variant'), false);
  assert.equal(has('command'), false);
});

test('simulated native relay streams binary followed by counters through one strict SSH command', t => {
  const { run, read } = fixture(t);
  const batch = '1024 1000\n' + '383 65535 10000 4294967295\n'.repeat(1024);
  for (const [target, processor, text] of [
    ['x86_64', 'x86_64', input], ['aarch64le', 'aarch64le', batch], ['aarch64le', 'arm64', input],
  ]) {
    const child = run([target], text, { PROCESSOR: processor });
    assert.equal(child.status, 0, child.stderr);
    assert.equal(child.stdout, expected(text));
    assert.match(child.stderr, /compiler diagnostic/);
    assert.equal(read('variant'), '-Vgcc_nto' + target + '\n');
    const command = read('command');
    assert.doesNotMatch(command, /3133712345|4294967295/);
    for (const flag of ['-T', 'BatchMode=yes', 'StrictHostKeyChecking=yes', 'ForwardAgent=no']) {
      assert.ok(command.split('\n').includes(flag), flag);
    }
  }
});

test('simulated native relay refuses the wrong system, release or processor before staging', t => {
  const { run, has } = fixture(t);
  for (const options of [{ SYSTEM: 'Linux' }, { RELEASE: '7.1.0' }, { RELEASE: '8.bad' }, { PROCESSOR: 'arm64' }]) {
    reject(run(['x86_64'], input, options), /QNX OS 8|release|Processor/);
  }
  assert.equal(has('staged'), false);
});

test('relay suppresses partial results and cleans up after compiler, transfer and execution failures', t => {
  const { run, has } = fixture(t);
  const fail = (fault, reason) => reject(run(['x86_64'], input, { FAULT: fault }), reason);
  fail('compile', /compiler diagnostic/);
  assert.equal(has('command'), false);
  fail('truncate', /Incomplete executable transfer/);
  fail('banner', /JSON object/);
  fail('large', /4096/);
  fail('exit', /session failed/);
});

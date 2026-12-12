import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { closeSync, mkdtempSync, openSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const dir = mkdtempSync(join(tmpdir(), 'hub capture-'));
const client = join(dir, 'trace-client');
const checks = join(dir, 'check-header');
const header = 'generation,sequence,value,observed\n';
after(() => rmSync(dir, { recursive: true, force: true }));

before(() => {
  const args = ['-std=c11', '-O2', '-Wall', '-Wextra', '-Wpedantic', '-Werror',
    '-I', fileURLToPath(new URL('../runtime/', import.meta.url))];
  const source = fileURLToPath(new URL('../examples/trace-client.c', import.meta.url));
  const options = { cwd: dir, timeout: 20_000 };
  execFileSync('cc', [...args, source, '-o', client], options);
  execFileSync('cc', [...args, '-x', 'c', '-', '-o', checks], { ...options, input: harness() });
});

function run(path, args, status = 0, output = 'pipe') {
  const result = spawnSync(path, args, {
    cwd: dir, encoding: 'utf8', timeout: 5000, stdio: ['ignore', output, 'pipe'],
  });
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  assert.equal(result.status, status, result.stderr);
  return result;
}

test('client records the output after each arrival, including ignored updates', () => {
  const start = '7,11,21,21\n7,12,20,20\n8,1,25,25\n8,2,26,26\n';
  const end = '8,3,23,23\n8,3,18,23\n8,4,22,22\n';
  assert.equal(run(client, ['legacy']).stdout, header + start + '7,13,19,19\n' + end);
  assert.equal(run(client, ['fixed']).stdout, header + start + '7,13,19,26\n' + end);
  assert.equal(run(client, ['control']).stdout, header + start + '8,3,23,23\n8,4,22,22\n');
});

test('client distinguishes bad arguments from a broken output stream', () => {
  for (const args of [[], ['other'], ['fixed', 'extra']]) {
    const result = run(client, args, 2);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /Usage/);
  }
  const readOnly = openSync('/dev/null', 'r');
  try {
    assert.match(run(client, ['fixed'], 1, readOnly).stderr, /Discard/);
  } finally { closeSync(readOnly); }
});

test('header accepts one through 64 rows, preserves boundary values and leaves ownership with the caller', () => {
  const result = run(checks, ['valid']);
  assert.equal(result.stdout, header + '1,1,0,99\n' + '999,999,99,0\n'.repeat(63) + header + '1,1,0,0\n');
});

test('invalid fields, empty or closed traces and row 65 fail without accepting later writes', () => {
  run(checks, ['invalid']);
});

test('real pipe failures are reported at begin, record and final flush', () => {
  run(checks, ['pipe']);
});

function harness() {
  return String.raw`
#define _POSIX_C_SOURCE 200809L
#include "hub_trace.h"
#include "hub_trace.h"
#include <assert.h>
#include <signal.h>
#include <string.h>
#include <unistd.h>

static void valid(void) {
    struct hub_trace t;
    assert(hub_trace_begin(&t, stdout) == 0);
    assert(hub_trace_record(&t, 1, 1, 0, 99) == 0);
    for (unsigned i = 1; i < 64; ++i)
        assert(hub_trace_record(&t, 999, 999, 99, 0) == 0);
    assert(hub_trace_end(&t) == 0);
    assert(hub_trace_record(&t, 1, 1, 0, 0) == -1);
    assert(hub_trace_end(&t) == -1);
    assert(hub_trace_begin(&t, stdout) == 0);
    assert(hub_trace_record(&t, 1, 1, 0, 0) == 0);
    assert(hub_trace_end(&t) == 0);
    assert(fclose(stdout) == 0);
}

static void invalid(void) {
    struct hub_trace t = {0};
    FILE *out = tmpfile();
    assert(out);
    assert(hub_trace_begin(NULL, out) == -1);
    assert(hub_trace_begin(&t, NULL) == -1);
    assert(hub_trace_record(NULL, 1, 1, 0, 0) == -1);
    assert(hub_trace_record(&t, 1, 1, 0, 0) == -1);
    assert(hub_trace_end(NULL) == -1);
    assert(hub_trace_begin(&t, out) == 0);
    assert(hub_trace_end(&t) == -1);
    const unsigned bad[][4] = {
        {0,1,0,0}, {1000,1,0,0}, {1,0,0,0}, {1,1000,0,0}, {1,1,100,0}, {1,1,0,100}
    };
    for (size_t i = 0; i < sizeof bad / sizeof bad[0]; ++i) {
        assert(hub_trace_begin(&t, out) == 0);
        assert(hub_trace_record(&t, 1, 1, 1, 1) == 0);
        long before = ftell(out);
        assert(before >= 0);
        assert(hub_trace_record(&t, bad[i][0], bad[i][1], bad[i][2], bad[i][3]) == -1);
        assert(hub_trace_record(&t, 1, 2, 2, 2) == -1);
        assert(hub_trace_end(&t) == -1);
        assert(ftell(out) == before);
    }
    assert(hub_trace_begin(&t, out) == 0);
    for (unsigned i = 1; i <= 64; ++i)
        assert(hub_trace_record(&t, 1, i, 0, 0) == 0);
    assert(hub_trace_record(&t, 1, 65, 0, 0) == -1);
    assert(hub_trace_end(&t) == -1);
    assert(fclose(out) == 0);
}

static void broken_pipe(int stage) {
    int fds[2];
    char buffer[4096];
    assert(pipe(fds) == 0);
    FILE *out = fdopen(fds[1], "w");
    assert(out);
    assert(setvbuf(out, buffer, stage == 2 ? _IOFBF : _IONBF, sizeof buffer) == 0);
    struct hub_trace t;
    if (stage > 0) assert(hub_trace_begin(&t, out) == 0);
    if (stage == 2) assert(hub_trace_record(&t, 1, 1, 0, 0) == 0);
    assert(close(fds[0]) == 0);
    if (stage == 0) assert(hub_trace_begin(&t, out) == -1);
    if (stage == 1) assert(hub_trace_record(&t, 1, 2, 0, 0) == -1);
    assert(hub_trace_end(&t) == -1);
    assert(ferror(out));
    assert(hub_trace_record(&t, 1, 3, 0, 0) == -1);
    assert(hub_trace_begin(&t, out) == -1);
    fclose(out);
}

int main(int argc, char **argv) {
    assert(argc == 2);
    if (!strcmp(argv[1], "valid")) valid();
    else if (!strcmp(argv[1], "invalid")) invalid();
    else {
        assert(!strcmp(argv[1], "pipe"));
        assert(signal(SIGPIPE, SIG_IGN) != SIG_ERR);
        for (int i = 0; i < 3; ++i) broken_pipe(i);
    }
    return 0;
}
`;
}

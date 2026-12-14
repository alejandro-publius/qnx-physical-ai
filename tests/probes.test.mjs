import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir, type } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

// Exercise the deployed executable directly. No shell validation in front of it.
const source = fileURLToPath(new URL('../runtime/probes.c', import.meta.url));
const root = mkdtempSync(join(tmpdir(), 'qnx hub probes-'));
const scratch = join(root, 'scratch');
const binary = join(root, 'probes');
after(() => rmSync(root, { force: true, recursive: true }));

function build(path, input = '') {
  const flags = ['-std=c11', '-O2', '-Wall', '-Wextra', '-Wpedantic', '-Werror', '-pthread'];
  const libs = process.platform === 'linux' ? ['-lrt'] : [];
  const files = input ? ['-I', dirname(source), '-x', 'c', '-'] : [source];
  execFileSync('cc', [...flags, ...files, '-o', path, ...libs], { cwd: root, input });
}

before(() => {
  mkdirSync(scratch);
  build(binary);
});

function invoke(args, { path = binary, temporary = scratch } = {}) {
  const result = spawnSync(path, args, {
    encoding: 'utf8', timeout: 10_000, cwd: root, env: { TMPDIR: temporary },
  });
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  assert.deepEqual(readdirSync(scratch), [], 'shared mapping left a backing file');
  return result;
}

test('single-line host report preserves ordering and nearest-rank p99 for 99 observations', () => {
  const steps = ['shm', 'clock', 'pipe', 'mutex'];
  const { status, stderr, stdout } = invoke(['host', steps.join(','), '99']);
  assert.equal(status, 0, stderr);
  assert.equal(stderr, '');
  assert.match(stdout, /^\{[^\r\n]+\}\n$/);
  const { results, ...header } = JSON.parse(stdout);
  const arch = execFileSync('uname', ['-m'], { encoding: 'utf8' }).trim();
  assert.deepEqual(header, { schema: 1, target: 'host', system: type(), arch, samples: 99 });
  assert.deepEqual(results.map(row => row.id), steps);
  for (const row of results) {
    const { p50_ns, p99_ns } = row;
    assert.ok(Number.isSafeInteger(p50_ns) && Number.isSafeInteger(p99_ns));
    assert.ok(0 <= p50_ns && p50_ns <= p99_ns);
    assert.deepEqual(row, { id: row.id, status: 'pass', p50_ns, p99_ns, max_ns: p99_ns });
  }
});

test('host executable rejects native labels, native probes and malformed arguments', () => {
  for (const args of [
    [], ['host', 'pipe'], ['host', 'pipe', '20', 'extra'],
    ['x86_64', 'pipe', '20'], ['aarch64le', 'pipe', '20'], ['HOST', 'pipe', '20'],
    ...['clock,ipc', 'pulse', 'unknown', 'shm,shm', '', ',pipe', 'clock,', 'shm,,pipe', ' shm']
      .map(steps => ['host', steps, '20']),
    ...['', '19', '5001', '020', '+20', '-20', '20.0', '20\n', '4294967316', '9'.repeat(100)]
      .map(n => ['host', 'clock', n]),
  ]) {
    const child = invoke(args);
    assert.notEqual(child.status, 0, JSON.stringify(args));
    assert.equal(child.stdout, '');
    assert.ok(child.stderr.trim());
  }
});

test('failure opening shared memory suppresses results from earlier probes', () => {
  // A regular file cannot serve as a temporary directory, even as root.
  const child = invoke(['host', 'clock,shm', '20'], { temporary: binary });
  assert.notEqual(child.status, 0);
  assert.match(child.stderr, /mkstemp/);
  assert.equal(child.stdout, '');
});

test('a damaged pipe payload fails the check without discarding valid timings', () => {
  // Inject a bit flip after the real read in a separate test-only executable.
  const damaged = join(root, 'damaged');
  build(damaged, `
    #define _POSIX_C_SOURCE 200809L
    #define _DARWIN_C_SOURCE 1
    #include <unistd.h>
    static ssize_t damaged_read(int fd, void *buffer, size_t size) {
        ssize_t n = read(fd, buffer, size);
        if (n > 0) ((unsigned char *)buffer)[0] ^= 1;
        return n;
    }
    #define read damaged_read
    #include "probes.c"
`);
  const child = invoke(['host', 'pipe,clock', '20'], { path: damaged });
  assert.equal(child.status, 0, child.stderr);
  const { results } = JSON.parse(child.stdout);
  assert.deepEqual(results.map(({ id, status }) => [id, status]), [['pipe', 'fail'], ['clock', 'pass']]);
  assert.ok(results[0].max_ns > 0);
});

import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { crc32 } from 'node:zlib';

const source = fileURLToPath(new URL('../genome/relay.c', import.meta.url));
const root = mkdtempSync(join(tmpdir(), 'counter relay-'));
const binary = join(root, 'relay');
after(() => rmSync(root, { recursive: true, force: true }));

function build(path, input = '') {
  const files = input ? ['-I', dirname(source), '-x', 'c', '-'] : [source];
  execFileSync('cc', [
    '-std=c11', '-O2', '-Wall', '-Wextra', '-Werror', '-pthread', ...files, '-o', path,
  ], { input, cwd: root });
}

before(() => build(binary));

function invoke(input, path = binary, args = []) {
  const result = spawnSync(path, args, { input, cwd: root, encoding: 'utf8', timeout: 6000 });
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  return result;
}

function record(id, value, delay, damage = false) {
  const crc = crc32(`${id}:${value}:${delay}`);
  return `${id} ${value} ${delay} ${damage ? (crc ^ 1) >>> 0 : crc}`;
}

function check(rows, budget, expected) {
  const child = invoke(`${rows.length} ${budget}\n${rows.join('\n')}\n`);
  assert.equal(child.status, 0, child.stderr);
  assert.equal(child.stderr, '');
  assert.match(child.stdout, /^\{[^\r\n]+\}\n$/);
  const { p50Ns, p99Ns, maxNs, ...summary } = JSON.parse(child.stdout);
  assert.deepEqual(summary, { transport: 'posix-pipe', count: rows.length, ...expected });
  assert.ok([p50Ns, p99Ns, maxNs].every(Number.isSafeInteger));
  assert.ok(p50Ns >= 0 && p50Ns <= p99Ns && p99Ns <= maxNs && maxNs > 0);
  if (rows.length < 100) assert.equal(p99Ns, maxNs);
  if (rows.length === 1) assert.equal(p50Ns, maxNs);
}

test('one packet uses IEEE CRC-32 of the decimal fields without a line ending', () => {
  check(['0 0 0 3750648859'], 1, {
    accepted: 1, missing: 383, corrupt: 0, duplicates: 0, late: 0, reordered: 0,
  });
  check(['0 0 0 0', '0 0 0 4294967295'], 1, {
    accepted: 0, missing: 384, corrupt: 2, duplicates: 0, late: 0, reordered: 0,
  });
});

test('CRC takes priority over duplicates and only accepted IDs advance the high-water mark', () => {
  check([
    record(383, 0, 9999, true), record(100, 4, 10),
    record(100, 5, 9999), record(100, 6, 11, true),
    record(2, 7, 11), record(3, 8, 10),
    record(383, 9, 10), record(0, 10, 10000),
  ], 10, {
    accepted: 5, missing: 379, corrupt: 2, duplicates: 1, late: 2, reordered: 3,
  });
});

test('maximum packet count and virtual delays complete without replaying wall time', () => {
  const rows = Array.from({ length: 1024 }, (_, i) => record(383 - i % 384, 65535, 10000));
  check(rows, 1000, {
    accepted: 384, missing: 0, corrupt: 0, duplicates: 640, late: 384, reordered: 383,
  });
});

test('rejects invalid framing, out-of-range values and overflow before printing anything', () => {
  const valid = '1 1\n0 0 0 3750648859\n';
  const inputs = [
    '', '1 1\n', '2 1\n0 0 0 0\n', valid.slice(0, -1), valid + '\n', valid + '0 0 0 0\n',
    valid + '\0', valid.replace(' ', '\0'), valid.replaceAll('\n', '\r\n'),
    ...['0 1', '1 0', '1025 1', '1 1001', '01 1', '1  1', '1\t1', '4294967297 1']
      .map(header => header + '\n0 0 0 0\n'),
    ...['384 0 0 0', '0 65536 0 0', '0 0 10001 0', '0 0 0 4294967296', '0 0 0 ' + '9'.repeat(200),
      '-1 0 0 0', '0 0 0 +1', '0 1.0 0 0', '0 0 00 0', '0 0 0 0 ', '0 0 0 0 0']
      .map(row => '1 1\n' + row + '\n'),
  ];
  for (const input of inputs) {
    const result = invoke(input);
    assert.notEqual(result.status, 0, JSON.stringify(input));
    assert.equal(result.stdout, '');
    assert.ok(result.stderr.trim());
  }
  // Bad arguments exit before the first read. Writing to this pipe can
  // race the diagnostic, so check the argument error itself with empty stdin.
  const extra = invoke('', binary, ['host']);
  assert.notEqual(extra.status, 0);
  assert.equal(extra.stdout, '');
  assert.match(extra.stderr, /expected a packet stream on standard input only/);
});

test('a stalled input stream triggers the relay deadline with no partial JSON', async () => {
  const child = spawn(binary, [], { cwd: root, timeout: 7000 });
  let output = '';
  child.stdout.on('data', chunk => { output += chunk; });
  child.stdin.write('2 5\n0 0 0 3750648859\n'); // Keep stdin open intentionally.
  const [status, signal] = await once(child, 'close');
  assert.equal(signal, null);
  assert.equal(status, 124);
  assert.equal(output, '');
});

test('a lost reply times out and an invalid worker status fails closed', () => {
  // Intercept only the worker's write in a separate test binary.
  const faulty = join(root, 'faulty');
  build(faulty, `
    #define _POSIX_C_SOURCE 200809L
    #define _DARWIN_C_SOURCE 1
    #include <unistd.h>
    static ssize_t inject(int fd, const void *data, size_t size);
    #define write inject
    #include "relay.c"
    #undef write
    static ssize_t inject(int fd, const void *data, size_t size) {
        if (size != sizeof(struct reply)) return write(fd, data, size);
        struct reply reply = *(const struct reply *)data;
        if (reply.id == 0) return (ssize_t)size;
        reply.verdict = 0;
        return write(fd, &reply, sizeof reply);
    }
`);
  for (const [id, reason] of [[0, /timed out/], [1, /reply status/]]) {
    const result = invoke('1 10\n' + record(id, 1, 1) + '\n', faulty);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, reason);
    assert.equal(result.stdout, '');
  }
});

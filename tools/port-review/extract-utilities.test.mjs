import assert from 'node:assert/strict';
import test from 'node:test';
import { utilities } from './extract-utilities.mjs';

// Generate complete marker streams so CI needs neither network access nor
// archived logs. Vary the order and line endings in the middle run.
function names(suite, count) {
  return Array.from({length:count}, (_, i) => suite + '_test_' + i);
}
const cases = [...names('bsdcat',18), ...names('bsdtar',80), ...names('bsdcpio',50), ...names('bsdunzip',32)];
function block(lib, count) {
  return ['PPTEST-LIB ' + lib + ' ' + count, ...names(lib,count).map(name => 'PPTEST ' + lib + ' ' + name + ' PASS rc=0')];
}
function fixture(run) {
  const tests = run === 1 ? [...names('libarchive',957), ...cases] : run === 2 ? cases.toReversed() : cases;
  const lines = ['', 'booting', 'PPTEST-BEGIN QNX portpilot 8.0.0 2026/06/05-16:26:03EDT x86pc x86_64'];
  if (run === 1) lines.push(...block('fmt',21), ...block('spdlog',1), ...block('yaml-cpp',1),
    ...block('osqp',3), ...block('ruckig',1), ...block('backward-cpp',5), ...block('mbedtls',148), ...block('wolfssl',2));
  if (run < 3) lines.push(...block('json-c',28));
  lines.push('PPTEST-LIB libarchive ' + tests.length);
  for (const name of tests) {
    const verdict = name === 'bsdcat_test_0' && run === 2 ? 'FAIL rc=1' :
      name === 'bsdtar_test_0' && run === 3 ? 'SKIP rc=2' : 'PASS rc=0';
    lines.push('PPTEST libarchive ' + name + ' ' + verdict);
    if (verdict.startsWith('FAIL')) lines.push('PPLOG additional diagnostic');
  }
  if (run === 1) lines.push(...block('libzmq',121));
  lines.push('PPTEST-END', '');
  return lines.join(run === 2 ? '\r\n' : '\n');
}
const logs = Object.freeze([1,2,3].map(fixture));

test('extracts all four utility suites by name and preserves physical line references in first-run order', () => {
  const rows = utilities(logs);
  assert.deepEqual(rows.map(([name]) => name), cases);
  assert.deepEqual(rows[0].filter((_, i) => i % 2), ['PASS','FAIL','PASS']);
  assert.equal(rows[18][5], 'SKIP');
  const sources = logs.map(text => text.split(/\r?\n/));
  for (const [name, ...results] of rows) {
    assert.equal(results.length, 6);
    for (const [i, lines] of sources.entries()) {
      const status = results[2*i], line = results[2*i+1];
      assert.ok(Number.isInteger(line));
      assert.ok(lines[line-1].startsWith('PPTEST libarchive ' + name + ' ' + status + ' rc='));
    }
  }
});

test('rejects missing, extra, reversed or non-text inputs', () => {
  for (const bad of [null, logs.slice(1), [...logs,logs[0]], logs.toReversed(),
    [logs[0], logs[2], logs[1]], [logs[0], null, logs[2]]]) {
    assert.throws(() => utilities(bad));
  }
});

test('rejects target, staging, identity, cardinality and verdict drift', () => {
  for (const [index, from, to, reason] of [
    [0, 'x86_64', 'aarch64le', /target/],
    [1, '8.0.0', '7.1.0', /target/],
    [2, 'PPTEST-END', '', /end marker/],
    [0, 'PPTEST-LIB libarchive 1137', 'PPTEST-LIB libarchive 1136', /PortPilot/],
    [1, 'PPTEST-LIB libarchive 180', 'PPTEST-LIB libarchive 181', /PortPilot/],
    [2, 'bsdcat_test_0 ', 'bsdcat_test_1 ', /Duplicate/],
    [0, 'libarchive_test_1 ', 'bsdcat_test_19 ', /suite sizes/],
    [2, 'bsdtar_test_7 ', 'bsdtar_test_new ', /names changed/],
    [1, 'bsdunzip_test_7 ', 'other_test_7 ', /test name/],
    [2, 'bsdcpio_test_0 ', 'bsdunzip_test_extra ', /suite sizes/],
    [1, 'FAIL rc=1', 'PASS rc=1', /PortPilot/],
    [1, 'FAIL rc=1', 'UNKNOWN rc=1', /PortPilot/],
    [1, 'FAIL rc=1', 'FAIL rc=2', /verdict/],
    [2, 'PPTEST libarchive bsdcat_test_0 ', 'PPLOG PPTEST libarchive bsdcat_test_0 ', /verdict/]
  ]) {
    const changed = logs.with(index, logs[index].replace(from,to));
    assert.notEqual(changed[index], logs[index]);
    assert.throws(() => utilities(changed), reason);
  }
});

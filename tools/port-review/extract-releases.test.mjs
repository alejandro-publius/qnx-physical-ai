import assert from 'node:assert/strict';
import test from 'node:test';
import {releaseTests} from './extract-releases.mjs';

const header = '$ ctest --show-only=json-v1 (in /build); every test command runs on user@guest over ssh';
const log = (results, summary) => [header, ...results, '', summary, ''].join('\n');
const reported = (name, status = 'PASS') => ({name:'qnx-target::' + name, status});
const before = log([
  'PASS  one (exit 0)',
  'PASS  old-test (exit 0)',
  'FAIL  two (exit 139)'
], '2/3 tests passed on the QNX target');
const after = log([
  'N/A   helper_1 (needs cmake on the target)',
  'PASS  two (exit 0)',
  'SKIP  one (disabled or not built)',
  'PASS  new-test (exit 0)'
], '2/2 tests passed on the QNX target; 1 not runnable there');
const first = [reported('old-test'), reported('two', 'FAIL'), reported('one')];
const second = [reported('one', 'SKIP'), reported('two'), reported('new-test'), reported('helper_1', 'SKIP')];

test('join exact names in log order, cite both original lines and distinguish both skip forms from absence', () => {
  const rows = releaseTests([before, after.replaceAll('\n', '\r\n')], [first, second]);
  assert.deepEqual(rows, [
    ['qnx-target::one', 'PASS', 2, 'SKIP', 4],
    ['qnx-target::old-test', 'PASS', 3, null, null],
    ['qnx-target::two', 'FAIL', 4, 'PASS', 3],
    ['qnx-target::helper_1', null, null, 'SKIP', 2],
    ['qnx-target::new-test', null, null, 'PASS', 5]
  ]);
  const disabled = log(['SKIP  disabled (disabled or not built)'], '0/0 tests passed on the QNX target');
  const last = releaseTests([before, disabled], [first, [reported('disabled', 'SKIP')]]).at(-1);
  assert.deepEqual(last, ['qnx-target::disabled', null, null, 'SKIP', 2]);
});

test('each JUnit row must match exactly one log record in both directions', () => {
  for (const invalid of [
    [], first.slice(1), [...first, reported('extra')], first.with(0, first[1]),
    first.with(0, reported('OLD-test')), first.with(1, reported('two', 'ERROR')),
    first.with(0, {name:'old-test', status:'PASS'})
  ]) {
    assert.throws(() => releaseTests([before, after], [invalid, second]), /JUnit/);
    assert.throws(() => releaseTests([after, before], [second, invalid]), /JUnit/);
  }
  for (const i of [0, 3]) {
    const changed = second.with(i, {...second[i], status:'PASS'});
    assert.throws(() => releaseTests([before, after], [first, changed]), /JUnit/);
  }
  assert.throws(() => releaseTests([before.replace('old-test', 'one'), after], [first, second]), /Duplicate/);
});

test('contradictory exits, unknown lines, altered counters and incomplete logs fail closed', () => {
  for (const invalid of [
    before.replace('exit 0', 'exit 1'), before.replace('exit 139', 'exit 0'),
    before.replace('PASS', 'UNKNOWN'), before.replace('PASS', 'unsigned\nPASS'),
    before.replace('2/3', '3/3'), before.replace('2/3', '2/4'), before.slice(header.length),
    before.split('\n').slice(0, 4).join('\n'), before + 'PASS  extra (exit 0)\n'
  ]) assert.throws(() => releaseTests([invalid, after], [first, second]), /CTest/);
  for (const invalid of [
    after.replace('1 not runnable', '2 not runnable'), after.replace('2/2', '2/4'),
    after.replace('N/A', 'SKIP'), after.replace('disabled or not built', 'exit 0')
  ]) assert.throws(() => releaseTests([before, invalid], [first, second]), /CTest/);
  assert.throws(() => releaseTests([before], [first, second]), /two logs/);
  assert.throws(() => releaseTests([before, after], [first]), /two JUnit reports/);
});

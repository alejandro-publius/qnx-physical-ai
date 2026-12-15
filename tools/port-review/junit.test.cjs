const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM } = require('jsdom');
const { readJUnit } = require('../../web/port-junit.mjs');
const { runs } = require('../../web/port-decision.mjs');

const { DOMParser } = new JSDOM('').window;
const read = text => readJUnit(text, DOMParser);
const suite = (body, attrs = '') => '<testsuite ' + attrs + '>' + body + '</testsuite>';
const row = '<testcase name="one"/>';

test('the recorded I²C reports preserve the lost LCD pass despite the higher pass count', () => {
  const expected = ['10K potentiometer', 'GG board', 'LED control', 'LCD 1602',
    'BH1750 light sensor', 'SHT3x sensor', 'PCA9685 controller'];
  const [before, mixed, fixed] = [35, 61, 63].map(set => {
    const file = join(__dirname, '../guest-proof/junit/set-' + set + '.xml');
    const rows = read(readFileSync(file, 'utf8'));
    assert.deepEqual(rows.map(r => r.name), expected);
    return rows;
  });
  assert.deepEqual([before, mixed, fixed].map(rows => rows.filter(r => r.status === 'PASS').length), [4, 6, 7]);
  const comparison = runs(before, mixed);
  assert.equal(comparison.gained, 3);
  assert.deepEqual(comparison.rows.filter(r => r.change === 'Lost pass').map(r => r.name), ['LCD 1602']);
  assert.equal(runs(before, fixed).lost, 0);
  assert.equal(runs(mixed, fixed).gained, 1);
});

test('CTest repeats classname and splits disabled from skipped in the suite totals', () => {
  // Shape observed with ctest --output-junit, including timeouts reported as failures.
  const xml = '<?xml version="1.0" encoding="UTF-8"?>' + suite([
    '<testcase classname="test_json_patch" name="test_json_patch" status="run"><properties/></testcase>',
    '<testcase name="skip" status="notrun"><skipped message="SKIP_RETURN_CODE=1"/></testcase>',
    '<testcase name="off" status="disabled"><system-out>Disabled</system-out></testcase>',
    '<testcase name="timeout" status="fail"><failure message="Timeout"/></testcase>',
  ].join('\n'), 'tests="4" failures="1" skipped="1" disabled="1"');
  assert.deepEqual(read(xml), [
    { name: 'test_json_patch', status: 'PASS' }, { name: 'skip', status: 'SKIP' },
    { name: 'off', status: 'SKIP' }, { name: 'timeout', status: 'FAIL' },
  ]);
});

test('nested suites, optional counters, Unicode and repeated names in distinct classes', () => {
  const xml = '<testsuites tests="4" errors="1" failures="1" skipped="1">' +
    suite('<testcase name=" check " classname="A"/>' +
      suite('<testcase name="check" classname=" B " status="run"><failure/></testcase>', 'failures="1"') +
      '<testcase name="µ &amp; 雪"><error>private diagnostics</error></testcase>', 'tests="3"') +
    suite('<testcase classname="" name="last"><skipped/></testcase>') + '</testsuites>';
  assert.deepEqual(read(xml), [
    { name: 'A::check', status: 'PASS' }, { name: 'B::check', status: 'FAIL' },
    { name: 'µ & 雪', status: 'ERROR' }, { name: 'last', status: 'SKIP' },
  ]);
});

test('GoogleTest separates execution state and outcome, and a suppressed test is disabled', () => {
  assert.deepEqual(read(suite(
    '<testcase name="X" classname="C" status="run" result="completed"><failure/></testcase>' +
    '<testcase name="Y" classname="C" status="notrun" result="suppressed"/>' +
    '<testcase name="Z" class="C" status="run" result="skipped"><skipped/></testcase>',
    'disabled="1" skipped="1" failures="1" tests="3"')),
  [{ name: 'C::X', status: 'FAIL' }, { name: 'C::Y', status: 'SKIP' }, { name: 'C::Z', status: 'SKIP' }]);
});

test('output, error details and properties never escape as names, verdicts or errors', () => {
  const xml = suite('<properties><property name="env" value="private"/></properties>' +
    '<testcase name="one" file="/private/source" time="0.3">' +
    '<system-err><![CDATA[<failure/> private]]></system-err>' +
    '<system-out><![CDATA[<testcase name="private"/>]]></system-out></testcase>' +
    '<testcase name="two"><error message="/private">private</error></testcase>', 'name="/private"');
  assert.deepEqual(read(xml), [{ name: 'one', status: 'PASS' }, { name: 'two', status: 'ERROR' }]);
  class BrokenParser { parseFromString() { throw Error('/private'); } }
  assert.throws(() => readJUnit(xml, BrokenParser), /^Error: Could not parse the JUnit XML report\.$/);
  for (const name of ['/private/file', 'C:\\private\\x', '../private', '~/private', 'case[/private]']) {
    assert.throws(() => read(suite('<testcase name="' + name + '"/>')), e => !e.message.includes('private'));
  }
});

test('rejects empty, truncated, ambiguous and unsupported structures without a partial result', () => {
  for (const xml of [
    undefined, 4, '', '   ', '<testsuite/>', '<testsuites/>', '<html/>', '<testcase name="one"/>',
    '<testsuites>' + row + '</testsuites>', '<testsuite>' + row, suite(row) + suite(row),
    '<testsuite xmlns="urn:foreign">' + row + '</testsuite>', suite('<testcase xmlns="urn:other" name="one"/>'),
    suite(row + '<testcase/>'), suite(row + '<testcase name=" "/>'), suite(row + 'unfinished'),
    suite('<testcase name="one" name="two"/>'), suite('<testcase name="one"><unknown/></testcase>'),
    suite('<testcase name="one"><error/><failure/></testcase>'), suite('<testcase name="one"><skipped/><skipped/></testcase>'),
    suite('<testcase name="one"><failure>' + row + '</failure></testcase>'),
    suite(row + '<system-out>' + row + '</system-out>'), suite(row + '<error/>'),
    suite('<testcase name="one" status="running"/>'), suite('<testcase name="one" result="unknown"/>'),
    suite(row, 'status="running"'), suite(row, 'incomplete="true"'), suite(row, 'total="3"'),
    suite('<testcase name="one" disabled="true"/>'), suite('<testcase name="one" Status="failed"/>'),
    suite('<testcase name="one" xmlns:m="urn:test" m:status="fail"/>'),
    suite('<testcase name="one" class="X" classname="Y"/>'),
    suite('<testcase name="one" status="notrun" result="completed"/>'),
    suite('<testcase name="one" status="passed"><failure/></testcase>'),
    suite('<testcase name="one" status="fail" result="passed"/>'),
    suite('<testcase name="one" status="fail"><skipped/></testcase>'),
    suite('<testcase name="bad&#10;control"/>'), suite('<testcase name="bad&#x202e;direction"/>'),
    '<testsuite>'.repeat(65) + row + '</testsuite>'.repeat(65),
  ]) assert.throws(() => read(xml), Error, String(xml));
});

test('deduplicates the final identity across suites, trimming and class qualification', () => {
  for (const body of [
    row + row, row + '<testcase name=" one " classname="one"/>',
    suite(row) + suite(row), '<testcase name="A::one"/><testcase classname="A" name="one"/>',
  ]) assert.throws(() => read(suite(body)), /Duplicate/);
});

test('checks counters at every level even if the outer totals agree', () => {
  for (const attrs of ['tests="-1"', 'tests="1.0"', 'tests="1e0"', 'tests=""', 'tests=" 1"',
    'tests="0"', 'tests="2"', 'passed="0"', 'failures="1"', 'errors="1"', 'disabled="1"', 'skipped="1"']) {
    assert.throws(() => read('<testsuites tests="1">' + suite(row, attrs) + '</testsuites>'), /counters/);
  }
  assert.throws(() => read('<testsuites tests="2">' + suite(row) + '</testsuites>'), /counters/);
  assert.throws(() => read(suite('<testcase name="one"><failure/></testcase>', 'failures="0"')), /counters/);
});

test('rejects DTDs and XML processing instructions before parsing', () => {
  let calls = 0;
  class Spy { parseFromString() { calls++; } }
  for (const prefix of [
    '<!DOCTYPE testsuite SYSTEM "file:///private">',
    '<!DOCTYPE testsuite [<!ENTITY x SYSTEM "https://example.invalid/">]>',
    '<?xml-stylesheet href="https://example.invalid/"?>', '<?other data?>',
  ]) assert.throws(() => readJUnit(prefix + suite(row), Spy), /DTD/);
  assert.equal(calls, 0);
});

test('enforces inclusive identity, UTF-8 byte and case limits', () => {
  const id = n => suite('<testcase classname="A" name="' + 'x'.repeat(n) + '"/>');
  assert.equal(read(id(237))[0].name.length, 240);
  assert.throws(() => read(id(238)), /240/);
  const shell = suite(row + '<system-out>µ</system-out>');
  const exact = shell.replace('µ', 'µ' + 'x'.repeat(2 * 1024 * 1024 - Buffer.byteLength(shell)));
  assert.equal(read(exact).length, 1);
  assert.throws(() => read(exact.replace('µ', '雪')), /2 MiB/);
  const many = Array.from({ length: 5000 }, (_, i) => '<testcase name="' + i + '"/>').join('');
  assert.equal(read(suite(many)).length, 5000);
  assert.throws(() => read(suite(many + row)), /5,000/);
});

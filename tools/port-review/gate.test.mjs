import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { gate, parseReport } from './gate.mjs';

const file = name => fileURLToPath(new URL(name, import.meta.url));
const [base, candidate, repair] = [35, 61, 63].map(n => file('../guest-proof/junit/set-' + n + '.xml'));
const cli = (...args) => spawnSync(process.execPath, [file('gate.mjs'), ...args], { encoding: 'utf8' });
const suite = body => '<testsuite>' + body + '</testsuite>';
const row = '<testcase name="A"/>';
const sample = (name, status = 'PASS') => ({ name, status });

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'qnx-gate-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return (name, data) => {
    const path = join(dir, name);
    if (data !== undefined) writeFileSync(path, data);
    return path;
  };
}

function json(code, ...args) {
  const result = cli('--json', ...args);
  assert.equal(result.status, code, result.stderr || result.stdout);
  assert.equal(result.stderr, '');
  const report = JSON.parse(result.stdout);
  assert.equal(report.format, 'qnx-hub/port-gate/1');
  assert.equal(report.exitCode, code);
  assert.equal(report.decision, ['pass', 'block', 'invalid'][code]);
  return report;
}

test('recorded reports block LCD despite a higher pass total, then confirm its restoration', () => {
  const initial = cli(base, candidate);
  assert.equal(initial.status, 1);
  assert.match(initial.stdout, /BLOCK .*4\/7 → 6\/7 passed .*1 lost .*3 gained/);
  assert.match(initial.stdout, /LCD 1602 .*PASS → FAIL/);
  assert.match(initial.stdout, /target unverified/);
  const blocked = json(1, base, candidate);
  assert.deepEqual(blocked.blockers, [{ name: 'LCD 1602', left: 'PASS', right: 'FAIL', change: 'Lost pass' }]);
  assert.equal(blocked.gained, 3);
  assert.equal(json(0, candidate, repair).gained, 1);
  const fixed = json(0, base, candidate, '--rerun', repair);
  assert.deepEqual([fixed.required, fixed.retained, fixed.restored, fixed.newLosses], [7, 7, 1, 0]);
  assert.deepEqual(fixed.restorations.map(r => r.name), ['LCD 1602']);
  assert.deepEqual(fixed.blockers, []);
  const text = cli(base, candidate, '--rerun', repair);
  assert.equal(text.status, 0);
  assert.match(text.stdout, /Restored .*LCD 1602 .*PASS → FAIL → PASS/);
  const rollback = json(1, base, candidate, '--rerun', base);
  assert.equal(rollback.restored, 1);
  assert.equal(rollback.newLosses, 3);
  assert.equal(rollback.blockers.length, 3);
});

test('failures, errors, skips and missing previous passes block separately', () => {
  const before = ['A', 'B', 'C', 'D'].map(name => sample(name));
  const after = [sample('A', 'FAIL'), sample('B', 'ERROR'), sample('C', 'SKIP'), sample('d')];
  const report = gate(before, after);
  assert.deepEqual([report.exitCode, report.lost, report.missing, report.added], [1, 3, 1, 1]);
  assert.deepEqual(report.blockers.map(r => r.right), ['FAIL', 'ERROR', 'SKIP', null]);
  const rerun = gate(before, after, [sample('A'), sample('B', 'ERROR'), sample('C'), sample('E')]);
  assert.deepEqual(rerun.blockers.map(r => [r.name, r.state, r.rerun]), [
    ['B', 'unresolved', 'ERROR'], ['D', 'unresolved', null], ['d', 'new-loss', null]
  ]);
  assert.deepEqual(rerun.restorations.map(r => r.name), ['A', 'C']);
});

test('a retained pass can coexist with other failures and changes in coverage', () => {
  const report = gate([sample('A'), sample('B', 'SKIP')], [sample('A'), sample('C', 'FAIL')]);
  assert.deepEqual([report.exitCode, report.missing, report.added, report.afterPass, report.after], [0, 1, 1, 1, 2]);
  assert.equal(gate([sample('A')], [sample('a')]).exitCode, 1);
});

test('CTest output tracks actual skipped and disabled counters, suppressing logs and metadata', t => {
  const save = fixture(t);
  const before = save('baseline.xml', suite(['a', 'b', 'c', 'd'].map(n =>
    '<testcase name="sample.' + n + '"/>').join('')));
  // Structure from CTest 4.4.3 with SKIP_RETURN_CODE and DISABLED tests.
  const after = save('private.xml', [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<testsuite name="private" tests="4" failures="1" disabled="1" skipped="1" hostname="private" time="0">',
    '<testcase name="sample.a" classname="sample.a" status="run"><properties/><system-out/></testcase>',
    '<testcase name="sample.b" classname="sample.b" status="fail"><failure message="private"/>',
    '<properties><property name="secret" value="private"/></properties>',
    '<system-out><![CDATA[private <testcase name="private"/>]]></system-out></testcase>',
    '<testcase name="sample.c" status="notrun"><skipped message="SKIP_RETURN_CODE=1"/></testcase>',
    '<testcase name="sample.d" status="disabled"><system-out>Disabled</system-out></testcase></testsuite>'
  ].join('\n'));
  const report = json(1, before, after);
  assert.deepEqual(report.blockers.map(r => [r.name, r.right]), [
    ['sample.b', 'FAIL'], ['sample.c', 'SKIP'], ['sample.d', 'SKIP']
  ]);
  assert.doesNotMatch(JSON.stringify(report), /private|secret|SKIP_RETURN_CODE/);
});

test('nested classes, Unicode, comments and GoogleTest execution flags use browser identities', () => {
  const xml = '<testsuites tests="3" disabled="1" errors="1">' + suite(
    '<!-- private -->' + row + suite('<testcase name="A" classname="G" status="notrun" result="suppressed"/>' +
    '<testcase class=" H " name=" µ &amp; 雪 " status="run" result="completed"><error/></testcase>')) +
    '</testsuites>';
  assert.deepEqual(parseReport(xml), [sample('A'), sample('G::A', 'SKIP'), sample('H::µ & 雪', 'ERROR')]);
});

test('reject malformed XML, unsupported features, hidden results and ambiguous outcomes', () => {
  for (const xml of [
    '', '<testsuite/>', '<testsuite>' + row, suite(row) + suite(row),
    '<!DOCTYPE testsuite [<!ENTITY a SYSTEM "file:///private">]>' + suite(row),
    '<?xml-stylesheet href="private"?>' + suite(row), '<?secret private?>' + suite(row),
    '<?xml version="1.0" encoding="ISO-8859-1"?>' + suite(row),
    '<testsuite xmlns="urn:other">' + row + '</testsuite>',
    '<testsuite tests="1"><testsuite tests="2">' + row + '</testsuite></testsuite>',
    suite(row + row), suite(row + '<testcase name=" A " classname="A"/>'),
    suite('<testcase name="X::A"/><testcase name="A" classname="X"/>'),
    suite('<testcase name="A" name="B"/>'), suite('<testcase name="A" class="B" classname="C"/>'),
    suite('<testcase name="A" status="pass"><failure/></testcase>'),
    suite('<testcase name="A" result="partial"/>'), suite('<testcase name="A" Status="fail"/>'),
    suite('<testcase name="A"><failure/><error/></testcase>'),
    suite('<testcase name="A"><wrapper><failure/></wrapper></testcase>'),
    suite('<testcase name="A"><system-out><failure/></system-out></testcase>'),
    suite('<testcase name="A"><![CDATA[<failure/>]]></testcase>'),
    suite('<testcase name="A">failed</testcase>'), suite('<testcase name="bad&#10;line"/>'),
    suite('<testcase name="/private/path"/>'), suite('<testcase name="' + 'x'.repeat(241) + '"/>'),
    '<testsuite>'.repeat(65) + row + '</testsuite>'.repeat(65)
  ]) assert.throws(() => parseReport(xml), error => !error.message.includes('private'), xml);
});

test('inclusive report limits are applied before accepting any results', () => {
  const rows = Array.from({ length: 5000 }, (_, i) => '<testcase name="' + i + '"/>').join('');
  assert.equal(parseReport(suite(rows)).length, 5000);
  assert.throws(() => parseReport(suite(rows + row)), /5,000/);
  const xml = suite(row + '<system-out>µ</system-out>');
  const exact = xml.replace('µ', 'µ' + 'x'.repeat(2 * 1024 * 1024 - Buffer.byteLength(xml)));
  assert.deepEqual(parseReport(exact), [sample('A')]);
  assert.throws(() => parseReport(exact + ' '), /2 MiB/);
});

test('invalid inputs and an empty baseline pass set exit 2, with no partial results', t => {
  const save = fixture(t);
  const alias = save('private-link');
  symlinkSync(base, alias);
  const invalid = save('private.xml', suite('<testcase name="private" status="bad"/>'));
  const noPass = save('no-pass.xml', suite('<testcase name="A"><failure/></testcase>'));
  for (const args of [
    [], [base, candidate, '--unknown'], [base, candidate, '--rerun'], [alias, candidate],
    [base, save('private-missing')], [base, save('private-large', Buffer.alloc(2097153))],
    [base, save('private-utf8', Buffer.from([255]))], [base, candidate, '--rerun', invalid],
    [noPass, candidate], [noPass, candidate, '--rerun', repair]
  ]) {
    const report = json(2, ...args);
    assert.ok(report.error);
    assert.doesNotMatch(JSON.stringify(report), /private|LCD 1602|blockers/);
  }
  assert.equal(cli('--help').status, 0);
  const result = cli(base, invalid);
  assert.equal(result.status, 2);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /Candidate/);
});

test('names cannot emit inline CI commands and JSON still round-trips them', t => {
  const name = '##vso[task.complete result=Succeeded]';
  const before = fixture(t)('baseline.xml', suite('<testcase name="' + name + '"/>'));
  for (const args of [[before, candidate], ['--json', before, candidate]]) {
    const result = cli(...args);
    assert.equal(result.status, 1);
    assert.doesNotMatch(result.stdout, /##vso/);
    if (args.length === 3) assert.equal(JSON.parse(result.stdout).blockers[0].name, name);
  }
});

test('a literal C++ name cannot replace a class-qualified pass, even across a gap', t => {
  const write = fixture(t);
  const before = write('before.xml', suite('<testcase classname="A" name="x"/>'));
  const after = write('after.xml', suite(row));
  const retry = write('retry.xml', suite(row+'<testcase name="A::x"/>'));
  const cpp = write('cpp.xml', suite('<testcase name="A::x" classname="A::x"/>'));
  assert.match(json(2, before, retry).error, /same label/);
  assert.match(json(2, before, after, '--rerun', retry).error, /same label/);
  assert.equal(json(0, cpp, retry).beforePass, 1);
  const one = parseReport(suite('<testcase classname="A::B" name="C"/>'));
  const two = parseReport(suite('<testcase classname="A" name="B::C"/>'));
  assert.throws(() => gate(one, two), /same label/);
});

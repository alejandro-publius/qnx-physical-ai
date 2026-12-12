import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { validateCase } from '../replay/model.mjs';
import { compareTraces, inspectTrace, parseTrace, TRACE_HEADER } from '../web/traces.mjs';

const csv = (...rows) => [TRACE_HEADER, ...rows].join('\n') + '\n';
const good = csv('1,7,2,2', '2,1,9,9', '1,8,3,9', '2,1,5,9', '2,2,8,8');
const wrong = good.replace('1,8,3,9', '1,8,3,3');

test('strict four-column recordings preserve arrival order and repeated inputs', () => {
  const row = '999,999,99,0';
  const data = parseTrace('\uFEFF' + csv(row, row).replaceAll('\n', '\r\n'));
  assert.deepEqual(data.observed, [0, 0]);
  assert.deepEqual(data.events, Array(2).fill({ generation: 999, sequence: 999, value: 99 }));
  assert.equal(parseTrace(csv(...Array(64).fill(row)).trimEnd()).events.length, 64);
  for (const bad of [
    null, '', TRACE_HEADER, csv(), csv(row, ''), csv('', row), row,
    csv(row).replace('observed', 'actual'), csv(row).toUpperCase(),
    csv('1,1,1'), csv('1,1,1,1,1'), csv('1,1,1,'), csv(',1,1,1'),
    csv('1e2,1,1,1'), csv('1,-0,1,1'), csv('1,1,+8,1'), csv('1,1,1,1.0'),
    csv('1,1, 1,1'), csv('1,1,"1",1'), csv('1,1,0x1,1'), csv('1,1,=1,1'),
    csv('0,1,1,1'), csv('1,0,1,1'), csv('1000,1,1,1'), csv('1,1000,1,1'),
    csv('1,1,100,1'), csv('1,1,1,100'), csv(...Array(65).fill(row)), csv('0'.repeat(16384)),
  ]) assert.throws(() => parseTrace(bad));
});

test('compare displays against the reference independently, including a one-run control', () => {
  const report = compareTraces(wrong, good);
  assert.deepEqual(report.scenario, validateCase(report.scenario));
  assert.deepEqual(report.before.expected, [2, 9, 9, 9, 8]);
  assert.equal(report.before.firstMismatch, 3);
  assert.equal(report.before.firstRecovery, 5, 'repeated input at position 4 is not recovery');
  assert.equal(report.after.passed, true);
  assert.equal(report.after.firstRecovery, null);
  assert.deepEqual(report.delta, { changed: [3], resolved: [3], introduced: [], persistent: [] });
  const control = inspectTrace(good);
  assert.equal(control.before.passed, true);
  assert.equal(control.after, null);
  assert.equal(control.delta, null);
  assert.equal(compareTraces(good, good).before.passed, true);
});

test('report regressions and persistent errors even when both runs disagree with the reference', () => {
  const mixed = good.replace('1,8,3,9', '1,8,3,4').replace('2,2,8,8', '2,2,8,0');
  const { after, delta } = compareTraces(wrong, mixed);
  assert.deepEqual(delta, { changed: [3, 5], resolved: [], introduced: [5], persistent: [3] });
  assert.deepEqual(after.mismatches, [3, 5]);
  assert.equal(after.firstRecovery, null);
  assert.equal(compareTraces(wrong, wrong).after.passed, false);
  assert.deepEqual(inspectTrace(csv('1,1,8,1','1,2,9,9','1,3,6,5','1,4,6,6')).before.recoveries, [2, 4]);
});

test('a comparison requires two complete recordings of exactly the same inputs in order', () => {
  assert.throws(() => compareTraces(null, good), /Before/);
  assert.throws(() => compareTraces(good), /After/);
  assert.throws(() => compareTraces(good, csv('1,7,2,2')), /Incomplete pair/);
  for (const [field, replacement] of [['generation','9,1,9,9'], ['sequence','2,2,9,9'], ['value','2,1,8,9']]) {
    assert.throws(() => compareTraces(good, good.replace('2,1,9,9', replacement)), new RegExp('Event 2.*' + field));
  }
});

test('CLI gates on After and never prints a partial JSON verdict for invalid pairs', t => {
  const dir = mkdtempSync(join(tmpdir(), 'hub-traces-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const script = fileURLToPath(new URL('../scripts/traces.mjs', import.meta.url));
  const run = (...args) => spawnSync(process.execPath, [script, ...args], { cwd: dir, encoding: 'utf8' });
  for (const [path, value] of Object.entries({ good, wrong, short: csv('1,7,2,2'), huge: 'x'.repeat(16385) }))
    writeFileSync(join(dir, path), value);
  const fixed = run('wrong', 'good', '--json');
  assert.equal(fixed.status, 0);
  assert.deepEqual(JSON.parse(fixed.stdout), compareTraces(wrong, good));
  const regression = run('good', 'wrong');
  assert.equal(regression.status, 1);
  assert.match(regression.stdout, /event 3, expected 9, observed 3/);
  assert.match(regression.stdout, /recovery at event 5/);
  assert.equal(run('wrong', 'wrong', '--json').status, 1);
  for (const args of [['good'], ['good', 'short'], ['good', 'huge'], ['missing', 'good'], ['good', 'good', '--json']]) {
    const result = run(...args, '--json');
    assert.equal(result.status, 2);
    assert.equal(result.stdout, '');
    assert.ok(result.stderr);
  }
});

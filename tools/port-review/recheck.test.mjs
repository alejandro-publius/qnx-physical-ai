import assert from 'node:assert/strict';
import test from 'node:test';
import {createReview} from '../review-challenge/engine.mjs';
import {readEvidence} from '../review-challenge/evidence.mjs';
import {recheck} from '../../web/port-recheck.mjs';

const sample = (name, status = 'PASS') => ({name, status});
const names = (report, state) => report.rows.filter(row => row.state === state).map(row => row.name);

test('the recorded repair restores LCD and keeps all three new passes, a rollback loses them', () => {
  const pair = createReview(readEvidence()).compare(35, 61);
  assert.equal(pair.best, 63);
  const [before, candidate, repair] = ['before', 'after', 'best'].map(side =>
    pair.rows.map(row => sample(row.name, row[side] ? 'PASS' : 'FAIL')));
  const fixed = recheck(before, candidate, repair);
  assert.deepEqual([fixed.beforePass, fixed.afterPass, fixed.rerunPass], [4, 6, 7]);
  assert.deepEqual([fixed.before, fixed.after, fixed.rerun], [7, 7, 7]);
  assert.deepEqual([fixed.required, fixed.retained, fixed.restored, fixed.unresolved, fixed.newLosses],
    [7, 7, 1, 0, 0]);
  assert.deepEqual(names(fixed, 'restored'), ['LCD 1602']);
  assert.equal(fixed.allPass, true);
  const rollback = recheck(before, candidate, before);
  assert.deepEqual(names(rollback, 'restored'), ['LCD 1602']);
  assert.deepEqual(names(rollback, 'new-loss'), pair.gained);
  assert.deepEqual([rollback.required, rollback.retained, rollback.newLosses], [7, 4, 3]);
  assert.equal(rollback.allPass, false);
});

test('a rename cannot restore a lost pass or replace a new candidate pass', () => {
  const report = recheck([sample('A::test'), sample('held')], [
    sample('A::test', 'FAIL'), sample('held'), sample('added')
  ], [sample('a::test'), sample('held'), sample('replacement')]);
  assert.deepEqual([report.rerunPass, report.rerun, report.required, report.retained], [3, 3, 3, 1]);
  assert.deepEqual([report.missing, report.added, report.restored], [2, 2, 0]);
  assert.deepEqual(names(report, 'unresolved'), ['A::test']);
  assert.deepEqual(names(report, 'new-loss'), ['added']);
  assert.deepEqual(names(report, 'other'), ['a::test', 'replacement']);
  assert.equal(report.allPass, false);
  assert.doesNotMatch(report.verdict, /all .*pass/i);
});

test('retaining every pass is different from all tests passing', () => {
  const before = [sample('ok'), sample('broken', 'FAIL')];
  const candidate = [sample('ok', 'FAIL'), sample('broken', 'FAIL')];
  for (const rerun of [before, [sample('ok')], [...before, sample('fresh', 'SKIP')]]) {
    const report = recheck(before, candidate, rerun);
    assert.deepEqual([report.required, report.retained, report.restored], [1, 1, 1]);
    assert.equal(report.allPass, false);
    assert.doesNotMatch(report.verdict, /all .*pass/i);
  }
  const none = recheck(candidate, candidate, candidate);
  assert.deepEqual([none.required, none.retained, none.allPass], [0, 0, false]);
  assert.match(none.verdict, /no earlier passes/i);
});

test('every outcome triple, including absence, preserves the original evidence and counts each pass once', () => {
  const states = [null, 'PASS', 'FAIL', 'SKIP', 'ERROR', 'TIMEOUT'];
  const results = status => [sample('anchor'), ...(status ? [sample('X', status)] : [])];
  for (const left of states) for (const right of states) for (const rerun of states) {
    if (!left && !right && !rerun) continue;
    const report = recheck(results(left), results(right), results(rerun));
    const row = report.rows[1];
    assert.deepEqual([row.name, row.left, row.right, row.rerun], ['X', left, right, rerun]);
    const required = left === 'PASS' || right === 'PASS';
    const lost = left === 'PASS' && right !== 'PASS';
    const passed = rerun === 'PASS';
    assert.equal(report.required, 1 + Number(required));
    assert.equal(report.retained, 1 + Number(required && passed));
    assert.equal(report.restored, Number(lost && passed));
    assert.equal(report.unresolved, Number(lost && !passed));
    assert.equal(report.newLosses, Number(right === 'PASS' && !passed));
    assert.equal(report.missing, Number(!rerun));
    assert.equal(report.added, Number(!left && !right));
    assert.equal(report.allPass, passed);
  }
});

test('validation applies to all three reports and returned rows contain only names and results', () => {
  const good = Object.freeze([Object.freeze({...sample('__proto__'), log: 'PRIVATE'})]);
  for (const bad of [[], [sample('x'), sample('x')], [sample('x', 'unknown')], [sample(' ')]]) {
    assert.throws(() => recheck(bad, good, good));
    assert.throws(() => recheck(good, bad, good));
    assert.throws(() => recheck(good, good, bad));
  }
  const report = recheck(good, good, good);
  assert.deepEqual(names(report, 'kept'), ['__proto__']);
  assert.doesNotMatch(JSON.stringify(report), /PRIVATE/);
});

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { describeScenario, validateScenario, validateStudy } from '../web/studio-keypad.mjs';

const { study } = JSON.parse(readFileSync(new URL('../web/studio-keypad.json', import.meta.url)));
const keys = '123A456B789C*0#D';
const single = (cell, failure) => study.runs.find(run =>
  run.cells[0] === cell && run.cells[1] === -1 && run.refuseAt === failure);
const output = run => run.scans.map(scan => scan.key).join('');
const describe = (mode, key = '5', second = 'D') => describeScenario(study, { mode, key, second });

test('a single 245 ms press can produce zero, one or two entries', () => {
  assert.deepEqual(validateStudy(study), {
    cases: 16, observed: 8, label: 'Keys repeated after a release read failed',
  });
  assert.equal(output(study.runs[0]), '');
  for (const [i, key] of [...keys].entries()) {
    assert.equal(output(single(i, 0)), key);
    assert.equal(output(single(i, 1)), '');
    assert.equal(output(single(i, 2)), i < 8 ? key + key : key);
  }
  assert.deepEqual(single(5, 2).scans, [
    { trace: '0H1H2H3H4H5L5E', end: 20, key: '5' },
    { trace: '0H1H2H3H4H5L5L5H', end: 340, key: '5' },
  ]);
  assert.match(describe('release'), /20 ms instead of 320 ms.*240 ms.*5 again/);
  assert.match(describe('release', '8'), /260 ms.*only once/);
  assert.match(describe('press'), /Neither scan returned a key/);
  assert.match(describe('clean', '0'), /returned 0 once/);
  assert.match(describe('idle'), /both scans returned no key/);
});

test('all simultaneous pairs resolve in row and column order regardless of selection order', () => {
  const pairs = study.runs.filter(run => run.cells[1] >= 0);
  assert.equal(pairs.length, 120);
  for (const run of pairs) {
    const [first, second] = run.cells.map(cell => keys[cell]);
    assert.equal(output(run), first);
    for (const [a, b] of [[first, second], [second, first]])
      assert.ok(describe('pair', a, b).includes('only ' + first + ' registered'));
  }
});

test('the keypad oracle rejects changes to stimuli, scan traces, timing and outputs', () => {
  for (const change of [
    s => { s.gapMs++; },
    s => { s.holdMs--; },
    s => { s.runs.pop(); },
    s => { s.runs.reverse(); },
    s => { s.runs[1].cells[1] = 2; },
    s => { s.runs[2].refuseAt = 2; },
    s => { s.runs[2].scans[0].trace = s.runs[0].scans[0].trace; },
    s => { s.runs[3].scans[1].key = ''; },
    s => { s.runs[3].scans[0].end = '10'; },
    s => { s.runs[3].scans[0].unexpected = true; },
    s => { s.runs[4].scans[0].key = '2'; },
    s => { s.runs.at(-1).scans.pop(); },
  ]) {
    const copy = structuredClone(study);
    change(copy);
    assert.throws(() => validateStudy(copy), /keypad/);
  }
});

test('keypad cases require exactly two distinct pad characters and a supported mode', () => {
  const valid = { second: '#', key: '*', mode: 'pair' };
  assert.equal(JSON.stringify(validateScenario(valid)), '{"mode":"pair","key":"*","second":"#"}');
  for (const input of [
    null, [], {}, { mode: 'idle', key: '0' }, { ...valid, key: 0 }, { ...valid, key: '' },
    { ...valid, mode: 'fault' }, { ...valid, mode: ['clean'] }, { ...valid, key: '12' },
    { ...valid, second: '*' }, { ...valid, second: 'E' }, { ...valid, extra: true },
    Object.create(valid),
  ]) assert.throws(() => validateScenario(input), /keypad/);
});

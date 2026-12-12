import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { checkChange } from '../lib/change-keypad.mjs';

const { study: before } = JSON.parse(readFileSync(new URL('../web/studio-keypad.json', import.meta.url)));

// Synthesize a refused call between the initial successful read and the
// first clean release poll. The upstream build check uses real C output.
function retried() {
  const after = structuredClone(before);
  for (const run of after.runs.filter(r => r.refuseAt === 2)) {
    const clean = after.runs.find(r =>
      r.cells[0] === run.cells[0] && r.cells[1] === -1 && r.refuseAt === 0);
    run.scans = structuredClone(clean.scans);
    run.scans[0].trace = run.scans[0].trace.replace(/(.)L/, '$1L$1E');
  }
  return after;
}

test('retrying one failed release poll recovers all keys at their normal return times', () => {
  const result = checkChange(before, retried());
  const { cases, before: old, after, controls } = result;
  assert.deepEqual({ cases, old, after, controls }, { cases: 16, old: 8, after: 0, controls: 153 });
  assert.throws(() => checkChange(before, before), /keypad/);
  assert.throws(() => checkChange(retried(), retried()), /keypad/);
});

test('a missing error, suppressed key, early return or changed control fails verification', () => {
  for (const alter of [
    s => { s.runs[0].scans[0].key = '5'; },
    s => { s.runs[1].scans[1].trace = ''; },
    s => { s.runs[2].scans[0].key = '1'; },
    s => { s.runs[3].scans[0].trace = s.runs[1].scans[0].trace; },
    s => { s.runs[3].scans[0].key = ''; },
    s => { s.runs[4].scans[0].key = '2'; },
    s => { s.runs.at(-1).scans[0].end = 40; },
    s => { s.runs.pop(); },
  ]) {
    const after = retried();
    alter(after);
    assert.throws(() => checkChange(before, after), /keypad/);
  }
});

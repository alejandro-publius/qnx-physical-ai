import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { checkChange } from '../lib/change-light.mjs';

const { study } = JSON.parse(readFileSync(new URL('../web/studio-light.json', import.meta.url)));
const trace = (data, name) => data.runs.find(run => run.case === name);

function candidate() {
  const after = structuredClone(study);
  for (const run of after.runs) {
    if (run.case !== 'open') run.cleanups = 1;
  }
  return after;
}

test('the five failures after opening the bus gain one cleanup call, with six unchanged controls', () => {
  const original = structuredClone(study);
  const proposed = candidate();
  const { cases, before, after, controls } = checkChange(original, proposed);
  assert.deepEqual({ cases, before, after, controls }, { cases: 5, before: 5, after: 0, controls: 6 });
  assert.deepEqual(original, study);
  assert.deepEqual(proposed, candidate());
});

test('reject cleanup after a failed open, missed or duplicate cleanup, and any other change', () => {
  for (const run of study.runs) {
    const broken = candidate();
    trace(broken, run.case).cleanups = run.case === 'open' ? 1 : 0;
    assert.throws(() => checkChange(study, broken), /BH1750/);
  }
  for (const mutate of [
    data => { trace(data, 'later').cleanups = 2; },
    data => { trace(data, 'read').result = 0; },
    data => { trace(data, 'alloc-write').output = []; },
    data => { trace(data, 'swap').words = [256]; },
    data => { trace(data, 'write').reads = 1; },
    data => { data.sweep.changedBySwap--; },
    data => { data.runs.pop(); },
    data => { data.extra = null; },
  ]) {
    const broken = candidate();
    mutate(broken);
    assert.throws(() => checkChange(study, broken), /BH1750/);
  }
});

test('the baseline must still represent the original sensor program', () => {
  const before = structuredClone(study);
  const after = candidate();
  for (const data of [before, after]) trace(data, 'open').cleanups = 1;
  assert.throws(() => checkChange(before, after), /BH1750/);
  assert.throws(() => checkChange(candidate(), candidate()), /BH1750/);
  assert.throws(() => checkChange(study, study), /BH1750/);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { checkChange } from '../lib/change-matrix.mjs';
import { deviceSample } from '../lib/studio.mjs';

const { study } = deviceSample('matrix');

// Build a synthetic candidate from the first rejected transfer in each run.
// Real original and patched samples run separately in the pinned-source check.
function candidate() {
  const after = structuredClone(study);
  for (const run of after.runs) {
    const index = run.writes.findIndex(write => !write.ok);
    if (index < 14) continue;
    run.writes.length = index + 1;
    run.elapsedMs = Math.floor((index - 13) / 2) * 100;
    run.exit = 1;
  }
  return after;
}

test('the chase reports all 16 failures and preserves the other 16 matrix runs', () => {
  const before = structuredClone(study);
  const after = candidate();
  const result = checkChange(before, after);
  assert.equal(result.metric, 'Failed chase writes with exit 0');
  assert.deepEqual([result.cases, result.before, result.after, result.controls], [16, 16, 0, 16]);
  assert.deepEqual(before, study);
  assert.deepEqual(after, candidate());
  const row4 = after.runs.find(run => run.fault === 22);
  assert.deepEqual(row4.writes.at(-1), { ms: 400, reg: 4, byte: 0, ok: false, rows: 8 });
  assert.equal(row4.cleanup, true);
  assert.equal(row4.exit, 1);
});

test('reject changed controls, partial fixes, retries or claims of display recovery', () => {
  for (const invalid of [null, {}, study, { ...candidate(), more: true }])
    assert.throws(() => checkChange(study, invalid), /MAX7219/);
  for (const change of [
    runs => runs.pop(),
    runs => runs.reverse(),
    runs => { runs[0].cleanup = true; },
    runs => { runs[1].exit = 1; },
    runs => { runs[2].configured = false; },
    runs => { runs[15].messages = 1; },
    runs => { runs[16].elapsedMs = 100; },
    runs => { runs[17].cleanup = false; },
    runs => { runs[18].messages = 0; },
    runs => { runs[19].writes[0].reg = 4; },
    runs => runs[20].writes.pop(),
    runs => runs[21].writes.push(runs[21].writes.at(-1)),
    runs => { runs[22].writes.at(-1).ok = true; },
    runs => { runs[23].writes.at(-1).rows = 0; },
    runs => { runs[31].exit = 0; },
  ]) {
    const after = candidate();
    change(after.runs);
    assert.throws(() => checkChange(study, after), /MAX7219/);
  }
});

test('matching corruption in both recordings cannot hide a changed original', () => {
  const before = structuredClone(study);
  const after = candidate();
  for (const recording of [before, after]) recording.runs[28].writes[20].ms = 1;
  assert.throws(() => checkChange(before, after), /Unexpected SPI write/);
});

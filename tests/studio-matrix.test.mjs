import test from 'node:test';
import assert from 'node:assert/strict';
import { deviceSample } from '../lib/studio.mjs';
import { describeScenario, validateScenario, validateStudy } from '../web/studio-matrix.mjs';

const { study } = deviceSample('matrix');
const run = fault => study.runs[fault + 1];

test('MAX7219 control lights just one row at a time for 100 ms', () => {
  assert.deepEqual(validateStudy(study), {
    cases: 30, observed: 16, label: 'Failed writes with exit 0',
  });
  const control = run(0);
  assert.equal(control.writes.length, 30);
  assert.deepEqual(control.writes.slice(14).map(w => w.rows),
    [1, 0, 2, 0, 4, 0, 8, 0, 16, 0, 32, 0, 64, 0, 128, 0]);
  for (let i = 14; i < 30; i += 2)
    assert.equal(control.writes[i + 1].ms - control.writes[i].ms, 100);
  assert.equal(control.elapsedMs, 800);
  assert.equal(control.messages, 0);
});

test('configuration, setup and initial clear failures abort before the chase', () => {
  assert.deepEqual(run(-1), {
    fault: -1, writes: [], configured: false, cleanup: false, messages: 1, elapsedMs: 0, exit: 1,
  });
  for (let fault = 1; fault <= 14; ++fault) {
    const { writes, cleanup, messages, exit } = run(fault);
    assert.deepEqual(writes.slice(0, -1), run(0).writes.slice(0, fault - 1));
    assert.deepEqual(writes.at(-1), { ...run(0).writes[fault - 1], ok: false });
    assert.deepEqual([cleanup, messages, exit], [false, 2, 1]);
  }
});

test('each chase failure still exits successfully, even with a row left on', () => {
  for (let row = 0; row < 8; ++row) {
    const on = run(15 + row * 2);
    const off = run(16 + row * 2);
    const bit = 1 << row;
    for (const attempt of [on, off]) {
      assert.deepEqual([attempt.exit, attempt.cleanup, attempt.messages], [0, true, 1]);
      assert.equal(attempt.writes.length, 30);
    }
    assert.ok(on.writes.every(write => !(write.rows & bit)));
    assert.ok(off.writes.slice(off.fault - 1).every(write => write.rows & bit));
    assert.equal(off.writes.at(-1).rows, bit);
  }
  assert.deepEqual(run(22).writes.slice(20, 24).map(write => write.rows), [8, 8, 24, 8]);
  assert.match(describeScenario(study, { fault: 22, step: 22 }), /row 4 stayed lit .*returned 0/);
  assert.match(describeScenario(study, { fault: 21, step: 30 }), /row 4 never lit/);
  assert.match(describeScenario(study, { fault: -1, step: 0 }), /returned 1 without cleanup/);
});

test('matrix oracle rejects missing evidence, changed writes, timing and false recovery', () => {
  for (const change of [
    s => { s.extra = true; },
    s => s.runs.reverse(),
    s => s.runs.pop(),
    s => { s.runs[0].configured = true; },
    s => { s.runs[1].writes[0].reg = 11; },
    s => { s.runs[1].writes[4].byte = 0; },
    s => { s.runs[3].cleanup = true; },
    s => { s.runs[11].messages = '2'; },
    s => { s.runs[15].writes.pop(); },
    s => { s.runs[16].writes[14].rows = 1; },
    s => { s.runs[17].writes[15].ok = true; },
    s => { s.runs[23].writes[22].ms = 500; },
    s => { s.runs[23].writes[22].rows = 16; },
    s => { s.runs[31].exit = 1; },
    s => { s.runs[31].writes[29].extra = 1; },
  ]) {
    const copy = structuredClone(study);
    change(copy);
    assert.throws(() => validateStudy(copy), /Expected|Unexpected/);
  }
});

test('only reached steps in each recording can be shared', () => {
  for (const { fault, writes } of study.runs) {
    for (let step = 0; step <= writes.length; ++step)
      assert.deepEqual(Object.entries(validateScenario({ step, fault })), [['fault', fault], ['step', step]]);
    assert.throws(() => validateScenario({ fault, step: writes.length + 1 }));
  }
  for (const value of [null, [], {}, { fault: 0 }, { fault: '0', step: 1 },
    { fault: -2, step: 0 }, { fault: 31, step: 0 }, { fault: 1.5, step: 0 },
    { fault: 1, step: -1 }, { fault: 2, step: 1.1 }, { fault: 0, step: true },
    { fault: 0, step: 0, extra: true }, { fault: 0, step: -0 }])
    assert.throws(() => validateScenario(value), /matrix fault/);
});

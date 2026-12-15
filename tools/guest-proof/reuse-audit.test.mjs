import {test} from 'node:test';
import assert from 'node:assert/strict';
import {auditReuse,describeReuse} from './reuse-audit.mjs';
import {repairLibrary} from '../../lib/repairs.mjs';
import {reviewRepair,samplePatch} from '../../web/repair-model.mjs';

test('reuse follows build identity for every direction and every client',async()=>{
  const result=await auditReuse();
  const {totals,callerOnly}=result;
  assert.equal(result.freshHost,null);
  // Three callers use four builds each. The four edited callers each
  // have eight builds. A build occurring n times has n*(n-1) reuse pairs.
  const pairs=n=>n*(n-1);
  const same=3*4*pairs(16)+4*8*pairs(8);
  assert.equal(result.distinctBuilds,3*4+4*8);
  assert.equal(totals.pairs,pairs(64));
  assert.equal(totals.decisions,7*pairs(64));
  assert.equal(totals.reused,same);
  assert.equal(totals.changed,totals.decisions-same);
  // When the library hides an error, toggling a caller check has no
  // visible effect. Hold the library fixed, allow the other callers to vary.
  assert.equal(totals.changedSameOutputs,4*2*2*8*8);
  assert.equal(callerOnly.reused,3*pairs(64)+4*2*pairs(32));
  assert.equal(callerOnly.wrongBuild,callerOnly.reused-same);
  assert.equal(callerOnly.wrongOutcome,callerOnly.wrongBuild);
  assert.match(describeReuse(result),/44 distinct QNX client builds/);
});

test('the LCD check only changes the exit when the library returns the error',async()=>{
  const library=repairLibrary();
  async function display(set){
    const review=await reviewRepair(library,samplePatch(library,set));
    const lcd=review.checks.find(r=>r.id===2);
    const [normal,failed]=lcd.rows;
    assert.equal(normal.exit,0);
    assert.equal(failed.next,73);
    return {source:review.impact.after.source,rows:lcd.rows.map(r=>r.raw),
      library:failed.cleanup,exit:failed.exit};
  }
  const before=await display(32),call=await display(34);
  assert.notEqual(before.source,call.source);
  assert.deepEqual(before.rows,call.rows);
  assert.equal(call.library,0);
  assert.equal(call.exit,0);
  const lib=await display(33),both=await display(35);
  assert.equal(lib.library,-4);
  assert.equal(both.library,-4);
  assert.equal(lib.exit,0);
  assert.equal(both.exit,1);
});

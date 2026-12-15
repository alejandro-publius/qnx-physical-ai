import assert from 'node:assert/strict';
import {test} from 'node:test';
import {recorded} from '../../twins/bench/i2c/selection/verify.mjs';
import {restartEvidence} from '../../twins/bench/i2c/recovery/verify.mjs';
import {compareLibraries,describe,upstream} from './upstream.mjs';

test('four library revisions agree across recorded probes and unchanged callers', () => {
  const report = upstream();
  assert.deepEqual(report.boots.map(b=>b.rows),[48,896,88]);
  assert.deepEqual(report.rows.map(r=>[r.mask,r.cleanup,r.cached,r.lock,r.followUp,r.reporting]),[
    [0,0,1,16,null,[]], [32,0,0,0,73,[]], [1,-4,1,16,null,[1,5,6]], [33,-4,0,0,73,[1,5,6]]
  ]);
  for (const row of report.rows) {
    assert.equal(row.probes.length,3);
    assert.equal(row.callers.length,7);
    for (const c of row.callers) {
      assert.equal(c.clean.split(' ').at(-1),'0');
      assert.equal(c.fault.split(' ').at(-1),row.reporting.includes(c.id)?'1':'0');
    }
  }
  assert.equal(report.rows[3].commit,null);
  assert.match(describe(report),/PR #13 +8461cdf +1 +-4 +yes +busy +skip +3\/7/);
});

test('reject misattribution, missing repeats and incompatible observations', () => {
  const original = restartEvidence(recorded().table);
  function reject(change,reason) {
    const copy = structuredClone(original);
    change(copy);
    assert.throws(()=>compareLibraries(copy),reason);
  }
  reject(r=>{r.table[33]={...r.table[63],mask:33}}, /Unexpected caller or library edit/);
  reject(r=>{r.digests.reverse()}, /Probe library differs/);
  reject(r=>{r.probes=r.probes.filter(p=>p.mode!==3||p.rep!==2)}, /Missing service-exit repeat/);
  reject(r=>{r.probes.find(p=>p.mode===3).lock=16}, /Service-exit repeats differ/);
  reject(r=>{r.table[1].rows[0].next=73}, /Probe and application disagree/);
  reject(r=>{r.table[33].rows[3].failure=1}, /Unexpected sample exit/);
  reject(r=>{r.table[32].rows[1].clean=1}, /Clean control changed/);
});

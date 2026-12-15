import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {sha,pins} from '../twins/bench/i2c/matrix.mjs';
import {file,keys,fingerprint} from '../twins/bench/i2c/selection/plan.mjs';
import {rec,withRevision} from '../twins/bench/i2c/recovery/apps.mjs';
import {checkoutModel} from '../twins/bench/i2c/checkout/suite.mjs';
import {assessImpact} from '../twins/bench/i2c/checkout/impact.mjs';

const model=checkoutModel();
const expand=src=>Object.fromEntries(keys.map(k=>[file(k),src[k]]));
const revision=mask=>withRevision(mask,(_,src)=>expand(src));
const original=revision(0),fixed=revision(63);
const check=(a,b)=>assessImpact(model,a,b,sha);
const browserHash=async s=>Buffer.from(await webcrypto.subtle.digest('SHA-256',new TextEncoder().encode(s))).toString('hex');

test('PR #13 and PR #3 improve different contracts even when the combined pass count stays zero',async()=>{
  const report=revision(1),retry=revision(32),both=revision(33);
  assert.equal(sha(retry[file('upstream.c')]),pins['pr3.c'].sha256);
  assert.equal(sha(report[file('upstream.c')]),'b514e9e4ea4b608fcb079acb599f811752d5fbf4e4377dfcc71f2459157e9a80');
  for(const [tree,expected] of [[original,[0,0,0]],[report,[3,0,0]],[retry,[0,7,0]],[both,[3,7,3]],[fixed,[7,7,7]]]){
    const result=await assessImpact(model,original,tree,browserHash);
    assert.deepEqual(result,await check(original,tree));
    const {after}=result;
    assert.deepEqual([after.report,after.read,after.passed],expected);
    assert.equal(result.affected,tree===original?0:7);
    assert.equal(result.target,'QNX 8.0.0 x86_64');
    assert.equal(result.unknown,0);
  }
  const swap=await check(report,retry);
  assert.deepEqual(swap.changed,[file('upstream.c')]);
  assert.deepEqual(swap.contracts,{report:{gained:0,lost:3},read:{gained:7,lost:0}});
  assert.deepEqual([swap.gained,swap.lost,swap.newFailures],[7,3,0]);
  assert.deepEqual(swap.apps.filter(a=>a.lost.length).map(a=>a.id),[1,5,6]);
});

test('All 64 change sets resolve to exactly the 44 recorded binaries and 896 QNX observations',async()=>{
  const sweep=rec('apps.txt').trimEnd().split('\n').slice(2,-1);
  const builds=new Map(rec('apps-build.sha256').trimEnd().split('\n').map(line=>line.split('  ').reverse()));
  const bins=new Set(),actual=[];
  for(let mask=0;mask<64;mask++){
    const src=withRevision(mask,(_,s)=>s);
    const result=await check(original,expand(src));
    assert.equal(result.after.source,fingerprint(src));
    assert.equal(result.after.known,7);
    for(const app of result.apps){
      const {bin,binary,rows}=app.after;
      assert.equal(binary,builds.get('src/bin/hub-case'+bin));
      bins.add(bin);
      for(const row of rows)actual.push([mask,bin,row.fault,row.raw].join(' '));
    }
  }
  assert.equal(bins.size,44);
  assert.equal(actual.length,896);
  assert.deepEqual(actual,sweep);
});

test('A four-to-four tie loses the LCD while gaining the light sensor',async()=>{
  const r=await check(revision(35),revision(37));
  assert.deepEqual([r.before.passed,r.after.passed,r.affected,r.newFailures,r.lost,r.gained],[4,4,2,1,1,1]);
  const lcd=r.apps.find(a=>a.id===2),light=r.apps.find(a=>a.id===4);
  assert.deepEqual(lcd.lost,['report']);
  assert.deepEqual(light.gained,['report']);
  assert.equal(lcd.newFailure,true);
  assert.deepEqual(lcd.changed,[file('program2.c')]);
  assert.equal(lcd.after.read,true);
  assert.equal(lcd.after.rows[1].calls,7794);
  assert.deepEqual(lcd.after.rows.map(r=>r.exit),[0,0]);
  assert.deepEqual(light.after.rows.map(r=>r.exit),[0,1]);
});

test('Even a comment invalidates exactly its consumers and never becomes an inferred pass or failure',async()=>{
  for(const key of keys){
    const path=file(key);
    const edited={...fixed,[path]:fixed[path]+'\n/* alternate */\n'};
    const result=await check(fixed,edited);
    const expected=['upstream.c','rpi_i2c.h'].includes(key)?7:1;
    assert.deepEqual(result.changed,[path]);
    assert.deepEqual([result.affected,result.unknown,result.after.known,result.after.passed],
      [expected,expected,7-expected,7-expected]);
    assert.deepEqual([result.gained,result.lost,result.newFailures],[0,0,0]);
    for(const app of result.apps){
      assert.equal(app.newlyUnverified,app.changed.length===1);
      if(!app.newlyUnverified){assert.deepEqual(app.after,app.before);continue}
      assert.equal(app.after.known,false);
      assert.deepEqual(app.after.rows,[]);
      for(const field of ['pass','report','read','bin','binary'])assert.equal(app.after[field],null);
      assert.ok(app.after.inputs.includes(sha(edited[path])));
    }
    const restored=await check(edited,fixed);
    assert.deepEqual([restored.before.unknown,restored.after.unknown,restored.gained],[expected,0,0]);
  }
});

test('Reject incomplete source maps, invalid digests, ambiguous builds and reordered observations',async()=>{
  const path=file('program2.c'),missing={...original};
  delete missing[path];
  for(const tree of [missing,{...original,extra:'x'},Object.create(original),{...missing,[path]:'\0'},
    {...missing,[path]:'\uD800'},{...missing,[path]:'é'.repeat(131073)}]){
    await assert.rejects(check(original,tree),/source/);
  }
  await assert.rejects(assessImpact(model,original,original,()=>''),/SHA-256/);
  for(const alter of [m=>m.reference.push(m.reference[0]),m=>m.reference[0].rows.reverse(),
    m=>m.reference[0].rows.pop(),m=>m.reference[0].binary='invalid']){
    const m=structuredClone(model);
    alter(m);
    await assert.rejects(assessImpact(m,original,original,sha));
  }
});

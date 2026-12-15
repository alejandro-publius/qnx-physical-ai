import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {inputs,sha} from '../twins/bench/i2c/matrix.mjs';
import {file,keys} from '../twins/bench/i2c/selection/plan.mjs';
import {diff} from '../twins/bench/i2c/recovery/apps.mjs';
import {applySampleDiff} from '../twins/bench/i2c/checkout/diff.mjs';
import {assessImpact} from '../twins/bench/i2c/checkout/impact.mjs';
import {bindPatchResult} from '../twins/bench/i2c/checkout/return.mjs';
import {inspectCheckout} from '../twins/bench/i2c/checkout/judge.mjs';
import {checkoutModel,host,own,wrap} from '../twins/bench/i2c/checkout/suite.mjs';

const model=checkoutModel(),{sources}=inputs();
const original=Object.fromEntries(keys.map(k=>[file(k),sources[k]]));
const fixed=applySampleDiff(original,diff(63)),library=applySampleDiff(original,diff(33));
const fresh=tree=>host(Object.fromEntries(keys.map(k=>[k,tree[file(k)]])),model);
const saved=name=>JSON.parse(own(name+'.json'));
const review=tree=>assessImpact(model,original,tree,sha);
const bind=(impact,packet)=>bindPatchResult(model,impact,packet,sha);
const browserHash=async s=>Buffer.from(await webcrypto.subtle.digest('SHA-256',new TextEncoder().encode(s))).toString('hex');

test('Original, library-only and complete runs retain their observed host failures and platform',async()=>{
  for(const [tree,packet,passed] of [[original,fresh(original),0],[library,saved('library'),3],[fixed,saved('fixed'),7]]){
    const impact=await review(tree),prior=structuredClone(impact);
    const run=await bindPatchResult(model,impact,packet,browserHash);
    assert.deepEqual(run,await inspectCheckout(packet,model,sha));
    assert.deepEqual([run.guest,run.label,run.source,run.known,run.passed],
      [false,packet.data.platform,impact.after.source,7,passed]);
    assert.deepEqual(impact,prior);
  }
});

test('Fresh LCD runs can pass or fail without modifying the six matching QNX records',async()=>{
  const path=file('program2.c');
  for(const [action,passed] of [['if (status != 0) return 1;',7],['(void)status;',6]]){
    const source=fixed[path].replace('if (smbus_cleanup(BUS)) return 1;','int status = smbus_cleanup(BUS); '+action);
    const tree={...fixed,[path]:source},impact=await review(tree),packet=fresh(tree);
    const prior=structuredClone(impact),run=await bind(impact,packet);
    assert.deepEqual([run.guest,run.known,run.passed,run.apps[3].agreement],[false,6,passed,null]);
    assert.deepEqual(impact,prior);
    assert.equal(impact.after.passed,6);
    assert.equal(impact.apps[3].after.pass,null);
    await assert.rejects(bind(impact,saved('fixed')),/open patch/);
    await assert.rejects(bind(await review(fixed),packet),/open patch/);
    impact.apps[3].after.pass=true;
    await assert.rejects(bind(impact,packet),/Unmeasured/);
  }
});

test('A refreshed checksum cannot reassign a different patch, suite, platform kind or source file',async()=>{
  const impact=await review(fixed),packet=saved('fixed'),{data}=packet;
  await assert.rejects(bind(impact,saved('library')),/open patch/);
  await assert.rejects(bind(impact,{...packet,digest:sha('wrong')}),/checksum/);
  for(const edit of [{basis:sha('different')},{kind:'qnx'},{schema:'other'},{passed:7},
    {files:data.files.slice(1)},{rows:data.rows.slice(1)},{rows:data.rows.toReversed()}]){
    await assert.rejects(bind(impact,wrap({...data,...edit})));
  }
  for(const i of model.paths.keys()){
    const files=data.files.with(i,sha('different bytes'));
    await assert.rejects(bind(impact,wrap({...data,files})),/open patch/);
  }
});

test('Every clean and fault observation must agree with its matching recorded build',async()=>{
  const impact=await review(fixed),{data}=saved('fixed');
  for(const [i,row] of data.rows.entries()){
    const changed=row.split(' ');
    changed[2]=String(Number(changed[2])+1);
    const packet=wrap({...data,rows:data.rows.with(i,changed.join(' '))});
    assert.equal((await inspectCheckout(packet,model,sha)).disagreements,1);
    await assert.rejects(bind(impact,packet),/contradict/);
  }
  // Passing results under the correct source digest must not hide a recorded failure.
  await assert.rejects(bind(await review(library),wrap({...saved('library').data,rows:data.rows})),/contradict/);
});

test('An inconsistent open review cannot bind even with a valid corresponding source digest',async()=>{
  const impact=await review(fixed),packet=saved('fixed');
  for(const edit of [r=>r.basis=sha('another suite'),r=>r.target='other',r=>r.after.source=sha('other'),
    r=>r.apps.pop(),r=>r.apps.reverse(),r=>r.after.passed--,r=>r.unknown++,
    r=>r.apps[0].after.binary=sha('changed build'),r=>r.apps[0].after.bin++,
    r=>r.apps[0].after.rows[0].raw+=' ',r=>r.apps[0].after.rows[1].pass=false]){
    const altered=structuredClone(impact);
    edit(altered);
    await assert.rejects(bind(altered,packet));
  }
  for(const [i,app] of impact.apps.entries())for(const j of app.after.inputs.keys()){
    const altered=structuredClone(impact);
    altered.apps[i].after.inputs[j]=sha('different input');
    await assert.rejects(bind(altered,packet),/inputs/);
  }
});

test('The asynchronous digest checks see a single snapshot of both inputs',async()=>{
  const impact=await review(fixed),packet=saved('fixed');
  const pending=bindPatchResult(model,impact,packet,browserHash);
  packet.data.rows.length=0;
  packet.data.files.length=0;
  impact.apps.length=0;
  const run=await pending;
  assert.deepEqual(run,await inspectCheckout(saved('fixed'),model,sha));
});

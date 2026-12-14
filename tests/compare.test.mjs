import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {selectionData} from '../lib/selection.mjs';
import {diff} from '../twins/bench/i2c/recovery/apps.mjs';
import {recoveryComparison,recoveryPatch,recoveryNote,callerPairs} from '../twins/bench/i2c/recovery/compare.mjs';
import {sha} from '../lcd/source.mjs';
import {clientModel} from '../playground/model.mjs';
import {makeEngine} from '../playground/engine.mjs';
import {program} from '../playground/build.mjs';
import {scan} from '../contribute/scan.mjs';
import {settings,wrap,load} from '../contribute/records.mjs';
import {inspectReceipt} from '../contribute/review.mjs';
import {revisionDiff,lcdNote,lcdJUnit} from '../contribute/delta.mjs';

const samples=selectionData().model,table=samples.recovery.table;
test('every ordered QNX comparison preserves the union and uses the fewest additional groups',()=>{
  // An independent oracle reads the captured serial fields, not the UI or solver.
  const scores=Array(64).fill(0),clean=Array(64).fill(0);
  const ids=samples.samples.map(s=>s.id);
  let n=0;
  for(const raw of samples.field.apps.split('\n')){
    if(!raw.includes(' APP '))continue;
    const [m,,incident,,id,,err,status,ret,cache,lock,byte,read,close,exit]=raw.split(' ').map(Number);
    const j=ids.indexOf(id);
    assert.ok(j>=0);
    n++;
    assert.equal(exit,ret);
    if(!incident){
      assert.deepEqual([err,status,exit,byte,read,close],[0,0,0,73,0,0]);
      clean[m]|=1<<j;
    }else{
      if(err===9&&status===-4&&exit===1)scores[m]|=1<<j;
      if(cache===0&&lock===0&&byte===73&&read===0&&close===0)scores[m]|=1<<(7+j);
    }
  }
  assert.equal(n,896);
  assert.ok(clean.every(r=>r===127));
  let pairs=0,ties=0;
  for(let a=0;a<64;a++){
    assert.equal(recoveryPatch(samples,a),diff(a));
    for(let b=0;b<64;b++){
      const d=recoveryComparison(table,a,b);
      const needed=scores[a]|scores[b];
      const candidates=scores.map((v,i)=>({i,v})).filter(({i,v})=>(i&b)===b&&(needed&v)===needed);
      const cost=i=>((i^b).toString(2).match(/1/g)||[]).length;
      const smallest=Math.min(...candidates.map(x=>cost(x.i)));
      assert.equal(d.best,candidates.find(x=>cost(x.i)===smallest).i);
      assert.equal(d.added.length,smallest);
      assert.equal(d.witnesses.length,smallest);
      for(const w of d.witnesses)assert.ok((needed&~scores[w.reduced])&(129<<w.lost));
      const external=mask=>((scores[mask]&(scores[mask]>>7)).toString(2).match(/1/g)||[]).length;
      assert.deepEqual([d.beforePass,d.afterPass,d.bestPass],[a,b,d.best].map(external));
      if(d.beforePass===d.afterPass&&d.lost&&d.gained)ties++;
      pairs++;
    }
  }
  assert.equal(pairs,4096);
  console.log('Ordered pairs with equal totals and both losses and gains:',ties);
  assert.equal(ties,676);
  const audit=callerPairs(table);
  assert.deepEqual([audit.rows.length,audit.equal,audit.trades],[120,27,27]);
});
test('the LCD and light sensor trade places, and separate library checks also survive',()=>{
  const d=recoveryComparison(table,35,37);
  assert.deepEqual([d.beforePass,d.afterPass,d.lost,d.gained,d.best,d.bestPass],[4,4,1,1,39,5]);
  assert.deepEqual(d.changed[3].lost,['report']);
  assert.deepEqual(d.changed[4].gained,['report']);
  assert.match(recoveryNote(samples,d),/LCD 1602/);
  const partial=recoveryComparison(table,32,1);
  assert.deepEqual([partial.beforePass,partial.afterPass,partial.lost,partial.gained,partial.best],[0,0,7,3,33]);
  assert.equal(recoveryComparison(table,63,63).best,63);
  assert.equal(recoveryComparison(table,0,0).best,0);
  assert.throws(()=>recoveryComparison(table,1,64));
  assert.throws(()=>recoveryComparison(table.slice(0,63),1,2));
  const wrong=structuredClone(table);wrong[0].rows.reverse();
  assert.throws(()=>recoveryComparison(wrong,10,15));
});
const cfg=settings();
const from=packet=>inspectReceipt(packet,cfg,sha);
const archived=name=>from(load('contribute/records/'+name+'.json.gz'));
test('live host C and WebAssembly agree for every dual-outcome case in all three revisions',{timeout:220000},async()=>{
  const engine=makeEngine(clientModel()),all=[];
  for(const name of ['miss','shift','guard']){
    const src=program(name),r=await from(wrap(scan(src)));
    assert.equal(r.source,sha(src));
    for(const {at,end,raw,why} of r.rows){
      const live=engine.run(name,at,end);
      assert.equal(raw,live.raw+' 0 0');
      assert.equal(!!why,!!live.why);
    }
    all.push(r);
  }
  const d=revisionDiff(all[0],all[1]);
  assert.deepEqual(d.counts,{regressed:2598,fixed:2598,failing:0,passing:10394});
  assert.equal(d.groups.regressed[0],2);
  assert.equal(d.groups.fixed[0],8);
  assert.equal(d.positions.regressed,1299);
  assert.equal(d.positions.fixed,1299);
  assert.equal(d.slots[1].regressed,2598);
  assert.equal(d.slots[4].fixed,2598);
  assert.equal(revisionDiff(all[1],all[0]).slots[1].fixed,2598);
  assert.match(lcdNote(d),/First new failure · Write 1/);
  const repaired=revisionDiff(all[1],all[2]);
  assert.equal(repaired.afterPass,15590);
  assert.equal(repaired.counts.regressed,0);
  assert.equal(repaired.counts.fixed,2598);
});
test('remaining failures, no-fault controls, mixed hosts and invalid scans',async()=>{
  const [miss,good,bad]=await Promise.all(['miss','guard','changed'].map(archived));
  const same=revisionDiff(miss,miss);
  assert.equal(same.counts.failing,2598);
  assert.equal(same.counts.regressed,0);
  assert.equal((lcdJUnit(same,true).match(/<failure /g)||[]).length,2598);
  assert.doesNotMatch(lcdJUnit(same),/<failure /);
  const ctl=revisionDiff(good,bad);
  assert.equal(ctl.slots[0].regressed,2);
  assert.equal(ctl.groups.regressed[0],0);
  assert.equal(ctl.positions.regressed,7680);
  assert.ok(revisionDiff(miss,bad).changedFailures.length);
  assert.throws(()=>revisionDiff(good,{...bad,all:false}),/complete/);
  assert.throws(()=>revisionDiff(good,{...bad,host:good.host==='linux arm64'?'darwin arm64':'linux arm64'}),/architecture/);
  assert.throws(()=>revisionDiff(good,{...bad,rows:bad.rows.slice(1)}));
  assert.throws(()=>revisionDiff(good,{...bad,rows:[...bad.rows].reverse()}));
  const packet=load('contribute/records/guard.json.gz');
  packet.data.source=bad.source;await assert.rejects(from(packet),/checksum/);
  packet.data.basis='a'.repeat(64);await assert.rejects(from(wrap(packet.data)),/version/);
});
test('CI gate distinguishes new, outstanding and invalid results without overwriting evidence',t=>{
  const dir=mkdtempSync(join(tmpdir(),'lcd-gate-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const run=(...args)=>spawnSync(process.execPath,['contribute/gate.mjs',...args],{encoding:'utf8',timeout:60000}).status;
  const base='contribute/records/',bad=base+'miss.json.gz',good=base+'guard.json.gz',out=join(dir,'reports');
  assert.equal(run(good,bad,out),1);
  assert.match(readFileSync(join(out,'review.md'),'utf8'),/First new failure · Write 4/);
  assert.match(readFileSync(join(out,'junit.xml'),'utf8'),/failures="2598"/);
  assert.equal(run(bad,good,out),2);
  assert.equal(run(join(out,'after.json'),join(out,'before.json')),0);
  assert.equal(run(bad,bad),0);
  assert.equal(run('--strict',bad,bad),1);
  assert.equal(run('--strict',bad,good),0);
  assert.equal(run(bad,base+'caught.json'),2);
});

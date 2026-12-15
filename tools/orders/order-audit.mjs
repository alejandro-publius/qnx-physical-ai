// Run from the root of the trusted, extracted QNX-Hub source checkout.
// The audit reads only bundled source and recordings. Git applies the edits
// inside disposable directories. Neither a compiler nor a guest is invoked.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const load=part=>import(pathToFileURL(resolve('twins/bench/i2c',part)).href);
const groups=[
  [1,'Return cleanup error'],[32,'Release mutex and clear descriptor'],
  [2,'LCD 1602'],[4,'BH1750'],[8,'SHT3x'],[16,'PCA9685 wrapper']
];
const bits=groups.map(([bit])=>bit);
const fields=['candidates','selected','reusable','matchedRows','callerOnlyRows','staleRows','missedPasses'];
const sum=edges=>Object.fromEntries(fields.map(key=>[key,edges.reduce((n,e)=>n+e[key],0)]));

async function audit(){
  const {sha,samples}=await load('matrix.mjs');
  const {file,keys}=await load('selection/plan.mjs');
  const {withRevision,rec}=await load('recovery/apps.mjs');
  const {identity}=await load('recovery/binding.mjs');
  const {checkoutModel}=await load('checkout/suite.mjs');
  const {inspectRow}=await load('checkout/judge.mjs');
  const {assessImpact}=await load('checkout/impact.mjs');
  const model=checkoutModel(),size=model.apps.length;
  const log=rec('apps.txt'),sweep=log.trimEnd().split('\n').slice(2,-1);
  const limit=2**groups.length,states=[];
  assert.equal(size,7);
  assert.equal(sweep.length,limit*size*2);
  assert.equal(model.reference.length,44);
  assert.deepEqual(keys.map(file),model.paths);

  // Bind each pair from the full guest transcript to its actual inputs and
  // compare it with the corresponding pair from the separate focused boot.
  let checked=0;
  for(let mask=0;mask<limit;mask++){
    const state=withRevision(mask,(_,src,source)=>{
      const tree=Object.fromEntries(keys.map(k=>[file(k),src[k]]));
      const programs=model.apps.map((app,i)=>{
        const inputs=app.deps.map(j=>sha(tree[model.paths[j]]));
        const offset=2*(mask*size+i);
        const bin=Number(sweep[offset].split(' ')[1]);
        const ref=model.reference.find(r=>r.bin===bin);
        assert.equal(ref.id,app.id);
        assert.deepEqual(ref.inputs,inputs);
        const rows=[0,1].map(fault=>{
          const line=sweep[offset+fault],prefix=mask+' '+bin+' '+fault+' ';
          assert.ok(line.startsWith(prefix));
          const observation=inspectRow(line.slice(prefix.length),app,fault);
          assert.equal(observation.raw,ref.rows[fault]);
          checked++;
          return observation;
        });
        const caller=file(samples.find(s=>s.id===app.id).file);
        return {ref,caller,rows:rows.map(r=>r.raw),passed:rows.every(r=>r.pass)};
      });
      return {tree,source,programs};
    });
    states.push(state);
  }
  assert.equal(new Set(states.map(s=>s.source)).size,limit);
  assert.equal(checked,sweep.length);
  const edges=new Map();
  for(const [from,before] of states.entries()){
    const restricted={...model,reference:before.programs.map(p=>p.ref)};
    for(const bit of bits){
      if(from&bit)continue;
      const to=from|bit,after=states[to];
      // No candidate observation can participate in the planner's lookup.
      const plan=await assessImpact(restricted,before.tree,after.tree,sha);
      assert.equal(plan.before.known,size);
      assert.equal(plan.before.source,before.source);
      assert.equal(plan.after.source,after.source);
      const edge={from,to,bit,candidates:size,selected:plan.after.unknown,reusable:plan.after.known,
        matchedRows:0,callerOnlyRows:0,staleRows:0,missedPasses:0};
      for(const [i,app] of plan.apps.entries()){
        const left=before.programs[i],right=after.programs[i];
        assert.equal(app.id,left.ref.id);
        assert.equal(app.before.bin,left.ref.bin);
        assert.equal(app.after.known,left.ref.bin===right.ref.bin);
        if(app.after.known){
          assert.equal(app.after.bin,right.ref.bin);
          for(const fault of [0,1]){
            assert.equal(app.after.rows[fault].raw,left.rows[fault]);
            assert.equal(app.after.rows[fault].raw,right.rows[fault]);
            edge.matchedRows++;
          }
        }
        // Intentionally ignore shared inputs. Use the actual preceding rows
        // anew on each edge to avoid propagating earlier control mistakes.
        if(before.tree[left.caller]===after.tree[right.caller]){
          edge.callerOnlyRows+=2;
          for(const fault of [0,1])if(left.rows[fault]!==right.rows[fault]){
            assert.equal(fault,1,'A clean control changed');
            edge.staleRows++;
          }
          if(!left.passed&&right.passed)edge.missedPasses++;
        }
      }
      assert.equal(edge.matchedRows,edge.reusable*2);
      assert.equal(edge.selected+edge.reusable,size);
      edges.set(from+'+'+bit,edge);
    }
  }
  assert.equal(edges.size,groups.length*limit/2);
  const unique=[...edges.values()];
  const totals=sum(unique);
  assert.ok(totals.matchedRows>0&&totals.staleRows>0&&totals.missedPasses>0);

  // Each order is a path through the same 192 audited edges.
  const orders=[];
  function visit(mask,path){
    if(mask===limit-1){
      assert.equal(path.length,groups.length);
      orders.push({order:path.map(e=>e.bit),...sum(path)});
      return;
    }
    for(const bit of bits)if(!(mask&bit))visit(mask|bit,[...path,edges.get(mask+'+'+bit)]);
  }
  visit(0,[]);
  assert.equal(orders.length,720);
  assert.equal(new Set(orders.map(o=>o.order.join(','))).size,720);
  const ranges=Object.fromEntries(fields.map(key=>{
    const counts=orders.map(o=>o[key]);
    return [key,{min:Math.min(...counts),max:Math.max(...counts)}];
  }));
  const distribution=Array.from(new Set(orders.map(o=>o.missedPasses))).sort((a,b)=>a-b).map(missedPasses=>{
    const matches=orders.filter(o=>o.missedPasses===missedPasses);
    return {missedPasses,orders:matches.length,exampleOrder:matches[0].order};
  });
  return {
    schema:'hub.order-audit/1',
    scope:'Archived QNX replay. Orders share transitions. No new builds, guest runs or timing measurements.',
    pinned:identity.commit,target:model.target,basis:model.basis,fullRecording:sha(log),focusedRecording:sha(rec('focused.txt')),
    groups:Object.fromEntries(groups),variants:states.length,programs:size,distinctBuilds:model.reference.length,
    archivedRowsChecked:checked,uniqueTransitions:edges.size,uniqueTransitionTotals:totals,
    orderCount:orders.length,perOrderRanges:ranges,callerOnlyMissedPasses:distribution,
    byEdit:groups.map(([bit,label])=>({bit,label,...sum(unique.filter(e=>e.bit===bit))})),
    edges:unique
  };
}

const usage='Run from QNX-Hub with node tools/orders/order-audit.mjs [--json | --check]';
async function main(args){
  const [mode]=args;
  if(mode==='--help')return console.log(usage);
  if(args.length&&!(args.length===1&&['--json','--check'].includes(mode)))throw Error(usage);
  const report=await audit();
  if(mode==='--json')return console.log(JSON.stringify(report,null,2));
  if(mode==='--check'){
    assert.deepEqual(report,JSON.parse(readFileSync(new URL('report.json',import.meta.url))));
    console.log('PASS · reproduced report.json');
  }
  const {archivedRowsChecked,variants,uniqueTransitions,uniqueTransitionTotals:t,perOrderRanges:r,orderCount}=report;
  const range=v=>v.min===v.max?v.min:v.min+'–'+v.max;
  console.log(archivedRowsChecked+' archived rows checked · '+variants+' revisions · '+uniqueTransitions+' one-edit transitions');
  console.log('Exact inputs · '+t.matchedRows+'/'+(2*t.reusable)+' proposed row reuses matched the full QNX recording');
  console.log('Caller only · '+t.staleRows+'/'+t.callerOnlyRows+' proposed row reuses were stale');
  console.log(orderCount+' orders · '+range(r.selected)+' of '+range(r.candidates)+' builds selected · '+range(r.reusable)+' reusable per order');
  console.log('Caller only · '+range(r.staleRows)+' stale observations · '+range(r.missedPasses)+' newly passing programs missed per order');
  for(const row of report.callerOnlyMissedPasses)console.log('  '+row.missedPasses+' passes missed in '+row.orders+' orders');
  console.log(report.scope);
}
main(process.argv.slice(2)).catch(error=>{
  console.error(error.code==='ERR_MODULE_NOT_FOUND'?usage:error.message);
  process.exitCode=1;
});

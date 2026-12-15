// Private, local benchmark. Run from a trusted, extracted QNX-Hub checkout.
// The measured operations compile and execute only the bundled samples.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {performance} from 'node:perf_hooks';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {cpus,release} from 'node:os';

const load=part=>import(pathToFileURL(resolve('twins/bench/i2c',part)).href);
const {samples,sha}=await load('matrix.mjs');
const {keys,file}=await load('selection/plan.mjs');
const {withRevision,rec}=await load('recovery/apps.mjs');
const {assessImpact}=await load('checkout/impact.mjs');
const {checkoutModel,host}=await load('checkout/suite.mjs');
const {inspectRow}=await load('checkout/judge.mjs');
const model=checkoutModel(),all=samples.slice(),ids=all.map(x=>x.id);
assert.equal(ids.length,7);
const modes=['full','selective'];
const masks=[0,1,33,35,39,47,63];
const sweep=rec('apps.txt').trimEnd().split('\n').slice(2,-1);
const target=process.platform+' '+process.arch;
const states=[];
for(const mask of masks){
 const src=withRevision(mask,(_,s)=>s);
 const tree=Object.fromEntries(keys.map(k=>[file(k),src[k]]));
 const snapshot=await assessImpact(model,tree,tree,sha);
 const expected=[],reference=[];
 for(const [i,app] of snapshot.apps.entries()){
  assert(app.after.known);
  const ref=model.reference.find(r=>r.bin===app.after.bin);
  assert.equal(ref.id,ids[i]);
  reference.push(ref);
  for(const fault of [0,1]){
   const row=ref.rows[fault];
   assert.equal(sweep[14*mask+2*i+fault],mask+' '+ref.bin+' '+fault+' '+row);
   expected.push(row);
  }
 }
 states.push({mask,src,tree,reference,expected,source:snapshot.after.source});
}

// The checkout runner iterates a module-local array synchronously. Limit it to
// the requested entries for this invocation only. No edits occur on disk. Do
// not export a partial host receipt or treat partial output as guest evidence.
function compile(state,selected){
 assert.deepEqual(samples,all);
 assert(selected.length>0);
 const chosen=all.filter(a=>selected.includes(a.id));
 assert.deepEqual(chosen.map(a=>a.id),selected);
 let result;
 try {
  samples.splice(0,samples.length,...chosen);
  result=host(state.src,model).data;
 } finally {
  samples.splice(0,samples.length,...all);
 }
 assert.equal(result.platform,target);
 assert.equal(result.rows.length,2*chosen.length);
 return result.rows;
}
function validate(state,rows){
 assert.equal(rows.length,14);
 for(const [i,row] of rows.entries())inspectRow(row,model.apps[i>>1],i%2);
 assert.deepEqual(rows,state.expected);
}
const digest=values=>sha(JSON.stringify(values));
const expected=digest(states.slice(1).map(s=>s.expected));

async function measure(mode,baseline){
 const start=performance.now();
 let prior=baseline;
 const stages=[],observations=[];
 for(let i=1;i<states.length;i++){
  const t=performance.now(),previous=states[i-1],state=states[i];
  let selected=ids;
  if(mode==='selective'){
   // Only the preceding revision contributes reference input hashes.
   const plan=await assessImpact({...model,reference:previous.reference},previous.tree,state.tree,sha);
   assert.equal(plan.before.known,7);
   assert.equal(plan.before.source,previous.source);
   assert.equal(plan.after.source,state.source);
   selected=plan.apps.filter(a=>!a.after.known).map(a=>a.id);
  }
  const fresh=compile(state,selected);
  const rows=ids.flatMap((id,index)=>{
   const j=selected.indexOf(id);
   // Carry forward only the last Mac observations, never reference output.
   return j<0?prior.slice(index*2,index*2+2):fresh.slice(j*2,j*2+2);
  });
  stages.push({mask:state.mask,selected,ms:performance.now()-t});
  observations.push(rows);
  prior=rows;
 }
 const ms=performance.now()-start;
 for(const [i,rows] of observations.entries())validate(states[i+1],rows);
 const builds=stages.reduce((n,s)=>n+s.selected.length,0);
 assert.equal(builds,mode==='full'?42:18);
 assert.equal(digest(observations),expected);
 return {ms,builds,stages,digest:digest(observations),observations};
}

function median(a){
 const v=a.slice().sort((x,y)=>x-y);
 return (v[Math.floor((v.length-1)/2)]+v[Math.floor(v.length/2)])/2;
}
function compare(a,b){
 assert.deepEqual(a.observations,b.observations);
 assert.equal(a.observations.flat().length,84);
}
async function pair(i){
 const baseline=compile(states[0],ids);
 validate(states[0],baseline);
 const order=i%2?modes.slice().reverse():modes.slice();
 const runs={};
 for(const mode of order)runs[mode]=await measure(mode,baseline);
 compare(runs.full,runs.selective);
 const {observations,...full}=runs.full;
 const {observations:other,...selective}=runs.selective;
 const reduction=1-selective.ms/full.ms;
 console.error(i===0?'warm-up':'pair '+i,order.join(' then '),Math.round(full.ms),Math.round(selective.ms),'ms, 84/84 match');
 return {order,full,selective,reduction};
}
const checkEnv={
 target,systemRelease:release(),cpu:cpus()[0].model,node:process.version,
 compiler:execFileSync('cc',['--version'],{encoding:'utf8'}).split('\n')[0],
 recipe:sha(readFileSync(import.meta.filename)),fixture:model.basis
};
const warmup=await pair(0);
const pairs=[];
for(let i=1;i<=8;i++)pairs.push(await pair(i));
const summary={
 pairs:pairs.length,edits:6,programs:7,fullBuilds:42,selectiveBuilds:18,
 observationsPerPair:84,comparedObservations:84*pairs.length,
 fullMedianMs:median(pairs.map(p=>p.full.ms)),
 selectiveMedianMs:median(pairs.map(p=>p.selective.ms)),
 medianPairedReduction:median(pairs.map(p=>p.reduction)),
 minPairedReduction:Math.min(...pairs.map(p=>p.reduction)),
 maxPairedReduction:Math.max(...pairs.map(p=>p.reduction))
};
console.log(JSON.stringify({
 schema:'hub.local-paired-timing/1',
 scope:'One Mac, one prepared six-edit sequence. No QNX timing, board, user study or production claim.',
 environment:checkEnv,expected,source:states.map(({mask,source})=>({mask,source})),
 warmup,pairs,summary
},null,2));

// This module runs only bundled code. Incoming reports never contain runnable modules.
import {lcdStream,firstDifference,expectedWrite,parseHost} from '../lcd/stream.mjs';
export const repairs={stock:'stop',cleanup:'stop',deferred:'stop',miss:'guard',changed:'guard'};
export const labels={stock:'Original sample',cleanup:'Cleanup check only',deferred:'Deferred error',
  shift:'Missed high bits',miss:'One missed check',changed:'Wrong character',guard:'Guard each write',stop:'Stop on error'};
const pattern=lcdStream();
const check=(ok,s)=>{if(!ok)throw Error(s)};
const identical=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export function pairFor(k){
  check(typeof k==='string'&&Object.hasOwn(repairs,k),'Choose a bundled client.');
  return [k,repairs[k]];
}
export function scenarios(at){return [[0,0],[at,0],[0,1],[at,1]]}
export function makeEngine(model){
  const engines=new Map();
  function open(name){
    check(typeof name==='string'&&Object.hasOwn(labels,name),'Unknown client.');
    if(!engines.has(name)){
      const bin=Uint8Array.from(atob(model.clients[name].code),c=>c.charCodeAt(0));
      const mod=new WebAssembly.Module(bin);
      check(WebAssembly.Module.imports(mod).length===0,'Unexpected WebAssembly import.');
      const vm=new WebAssembly.Instance(mod).exports;
      engines.set(name,{vm,view:new DataView(vm.memory.buffer),wire:vm.wire()});
    }
    return engines.get(name);
  }
  function run(name,at,end,trace=false){
    check(Number.isInteger(at)&&at>=0&&at<=7794&&[0,1].includes(end),'Invalid test case.');
    const {vm,view,wire}=open(name);
    const ptr=vm.run(at,end);
    const get=i=>view.getInt32(ptr+4*i,true);
    check(get(0)===at&&get(1)===end,'The adapter ran a different case.');
    const row={calls:get(2),rejected:get(3),byte:get(4),accepted:get(5),
      hash:(get(6)>>>0).toString(16).padStart(8,'0'),cleanupCount:get(7),cleanup:get(8),afterCleanup:get(9),exit:get(10)};
    const raw=[at,end,...Object.values(row)].join(' ');
    const actual=new Uint8Array(vm.memory.buffer,wire,row.calls);
    const expected=expectedWrite(pattern,'stop',at,end);
    let why=firstDifference(row,expected),first=0;
    if(trace||row.hash!==pattern.prefix[row.calls]){
      for(let j=0;j<actual.length;j++)if(actual[j]!==pattern.writes[j]){
        first=j+1;why='Unexpected byte at write '+first;break;
      }
    }
    return {name,at,end,row,raw,why,first,bytes:trace?actual.slice():null,later:at?Math.max(0,row.calls-at):0};
  }
  return {run,model,pattern};
}
// Each test group uses both close outcomes and always includes the two no-write-fault controls.
export async function sweep(engine,key,options={}){
  const {observe=()=>{},progress=()=>{},pause=()=>{},current=()=>true}=options;
  const clients=pairFor(key);
  const results=clients.map(name=>({name,passed:0,count:0,failing:0,byStep:Array(6).fill(0),first:[0,0,0,0,0,0],controlFailures:0}));
  let changes=0,regressed=0;
  const total=7795*4;
  for(let at=0;at<=7794;at++){
    const bad=[false,false];
    for(let end=0;end<2;end++){
      for(let i=0;i<2;i++){
        const result=engine.run(clients[i],at,end);
        const bucket=results[i];
        bucket.count++;
        if(!result.why)bucket.passed++;
        else {bad[i]=true;if(!at)bucket.controlFailures++}
        observe(result);
      }
    }
    if(at){
      for(let i=0;i<2;i++)if(bad[i]){
        const k=(at-1)%6;
        results[i].failing++;results[i].byStep[k]++;
        if(!results[i].first[k])results[i].first[k]=at;
      }
      if(bad[0]&&!bad[1])changes++;
      if(!bad[0]&&bad[1])regressed++;
    }
    if(at%128===127||at===7794){
      progress((at+1)*4,total);
      await pause();
      if(!current())return null;
    }
  }
  return {results,changes,regressed,total};
}
export function makeCase(engine,key,at,end,id){
  const pair=pairFor(key),model=engine.model;
  check(Number.isInteger(at)&&at>0&&at<=7794&&[0,1].includes(end),'Pick a write from 1 to 7794.');
  check(typeof id==='string'&&/^[a-f0-9]{32}$/.test(id),'Invalid case identifier.');
  return {schema:'hub.playground.case/1',id,key,at,end,commit:model.commit,adapter:model.inputs,
    patch:model.patches[pair[1]].sha,clients:pair.map(name=>{
      const {source,wasm}=model.clients[name];
      return {name,source,wasm,rows:scenarios(at).map(p=>engine.run(name,...p).raw)};
    })};
}
export function verifyCase(engine,request){
  check(request?.schema==='hub.playground.case/1','Choose an exported Playground case.');
  const tested=makeCase(engine,request.key,request.at,request.end,request.id);
  check(identical(request,tested),'Source, patch, case or measurements differ from this build.');
  return tested;
}
export function verifyReturn(engine,report,pending=null){
  const req=verifyCase(engine,report?.request);
  if(pending)check(identical(req,pending),'Result belongs to a different request.');
  check(typeof report.platform==='string'&&/^(darwin|linux) (x64|arm64|arm|riscv64)$/.test(report.platform),'Unexpected host platform.');
  const expected={schema:'hub.playground.host/1',request:req,platform:report.platform,rows:req.clients.map(c=>c.rows)};
  check(identical(report,expected),'Host measurements disagree with the browser or the record has changed.');
  return req;
}
// Project recorded serial rows to the fields shared by all three harnesses.
export function serviceRow(raw){
  const v=raw.split(' '),idx=v.indexOf('LCD'),[name,at,end]=v;
  check((idx===3||idx===6)&&v.length===idx+14&&v.at(-2)===v.at(-1),'Incomplete service row.');
  const a=v.slice(idx+1);
  const compact=[at,end,...a.slice(0,5),a[6],a[7],0,a[11]].join(' ');
  parseHost(compact);
  return {name,at:Number(at),end:Number(end),compact};
}
export function archiveIndex(text,model){
  const lines=text.trimEnd().split('\n');
  check(lines[0].startsWith('HUB-START '+model.bulk+' ')&&lines[1]==='QNX 8.0.0 x86_64'&&
    lines.at(-1)==='HUB-END '+model.bulk,'Unknown application recording.');
  const app={},service={};
  let i=5;
  for(const name of ['cleanup','deferred','stop']){
    check(lines[i++]==='CLIENT '+name,'Missing client recording.');
    const map=app[name]=new Map();
    for(let j=0;j<7798;j++){
      const raw=lines[i++],v=parseHost(raw);
      const [at,end]=j<2?[0,j]:j<7796?[j-1,0]:[j===7796?44:7794,1];
      check(v.at===at&&v.end===end,'Application rows out of sequence.');
      map.set(at*2+end,{raw,line:i});
    }
  }
  check(i===lines.length-1,'Unexpected application rows.');
  for(const s of model.service){
    const {name,at,end,compact}=serviceRow(s.raw);
    check((name==='candidate'||name===s.key)&&Object.hasOwn(model.clients,s.key),'Unknown service client.');
    const map=service[s.key]??=new Map(),index=2*at+end;
    if(!map.has(index))map.set(index,[]);
    map.get(index).push({...s,compact});
  }
  function lookup(t){
    const n=2*t.at+t.end;
    const saved=app[t.name]?.get(n),device=service[t.name]?.get(n)||[];
    return {saved,device,agreement:(!saved||saved.raw===t.raw)&&device.every(r=>r.compact===t.raw)};
  }
  return {app,service,lookup};
}

import {ensure,encode,hex,names,oracle,validateFrames} from './model.mjs';
import {packet} from './replay.mjs';
import {inspectRequest} from './handoff.mjs';

// Each schedule is a member of the pinned six-attempt guest suite.
// A second pair of errors after recovery exposes a missing counter reset.
export function schedules(faults){
  ensure(typeof faults==='string'&&/^[THWR]{3}$/.test(faults),'Choose a fault for each of the first three readings.');
  const prefix=faults.slice(0,2);
  return [faults+prefix+'.',prefix+'.'+prefix+'.'];
}
export const reviewChoices=['No assessment','Keep this test','Needs changes','Unsure'];
export function comparePair(model,run,capture,faults){
  const frames=validateFrames(capture);
  return schedules(faults).map(pattern=>{
    const input=encode(frames,pattern);
    const record=packet(model,run,input);
    for(const [i,name] of names.entries()){
      ensure(record.clients[i].observed===hex(oracle(input,name)),'Program and reference differ for '+name+'.');
    }
    return {pattern,input,record};
  });
}
export function compareGuest(pair,archive){
  for(const {pattern,record} of pair){
    const row=archive[pattern];
    ensure(row?.input===record.input&&row.outputs?.length===names.length&&
      record.clients.every((c,i)=>row.outputs[i]===c.observed),
      'Recorded QNX input or output differs. Return disabled.');
  }
}
export function pairReport(request,serial,faults,pair,assessment){
  ensure(reviewChoices.includes(assessment),'Unknown reviewer assessment.');
  return {schema:'hub.sht31.comparison/1',request,serial,faults,assessment,
    failure:pair[0].record,recovery:pair[1].record};
}
export function inspectPair(model,run,capture,patch,request,serial,value){
  ensure(request,'Open the request.json from your original kit first.');
  ensure(JSON.stringify(value?.request)===JSON.stringify(request),'Different review ID or case. Open the matching request.json first.');
  inspectRequest(model,run,patch,request);
  const pair=comparePair(model,run,capture,value.faults);
  ensure(JSON.stringify(value)===JSON.stringify(pairReport(request,serial,value.faults,pair,value.assessment)),
    'The comparison, guest recording or recorded outcomes changed.');
  return pair;
}

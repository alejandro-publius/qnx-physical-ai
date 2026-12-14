import {ensure,checkReceipt} from './model.mjs';
import {verifyPacket} from './replay.mjs';

export function requestFor(id,patch,replay){
  ensure(typeof id==='string'&&/^[0-9a-f]{32}$/.test(id),'Expected a private review ID.');
  return {schema:'hub.sht31.request/1',id,patch,replay};
}

export function inspectRequest(model,run,patch,value){
  const input=verifyPacket(model,run,value?.replay);
  ensure(JSON.stringify(value)===JSON.stringify(requestFor(value.id,patch,value.replay)),
    'Request is for another patch or build.');
  return input;
}

export function reviewReturn(request,report){
  return {schema:'hub.sht31.return/1',request,report};
}

export function inspectReturn(model,run,patch,expected,value,inputs,results){
  ensure(expected,'Open the request.json from your original kit first.');
  ensure(JSON.stringify(value?.request)===JSON.stringify(expected),'Different review ID or case. Open the matching request.json first.');
  const input=inspectRequest(model,run,patch,expected);
  const target=checkReceipt(model,value.report,inputs,results);
  ensure(/^(linux|darwin) /.test(target)&&JSON.stringify(reviewReturn(expected,value.report))===JSON.stringify(value),
    'Expected a local host review.');
  return {input,target};
}

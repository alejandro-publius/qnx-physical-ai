import {verifyCase,verifyReturn,serviceRow} from './engine.mjs';
import {inspectReceipt,compareGuests} from '../contribute/review.mjs';
import {jobFor} from '../contribute/protocol.mjs';
// Pin two member IDs to one request and use the same schedule seed for both.
export async function bootJobs(request,settings,hash){
  const seed=(await hash(JSON.stringify(request))).slice(0,8);
  return Promise.all(request.clients.map(async (c,i)=>{
    const suffix=(await hash(JSON.stringify(['playground',request,i]))).slice(0,24);
    return jobFor(settings.basis,c.source,request.at,2,seed+suffix);
  }));
}
export async function verifyReply(engine,reply,settings,hash,pending=null){
  if(reply?.schema==='hub.playground.host/1'){
    const request=verifyReturn(engine,reply,pending);
    return {request,summary:'Host C · '+reply.platform+' · 8/8 observations reproduced',type:'host'};
  }
  if(reply?.schema!=='hub.playground.qnx/1'||Object.keys(reply).sort().join()!=='guest,request,schema'||
    !Array.isArray(reply.guest)||reply.guest.length!==2)throw Error('Choose a browser case, host return or matched QNX return.');
  const req=verifyCase(engine,reply.request);
  if(pending && JSON.stringify(req)!==JSON.stringify(pending))throw Error('Different request.');
  const jobs=await bootJobs(req,settings,hash);
  const records=await Promise.all(reply.guest.map(async (packet,i)=>{
    const c=req.clients[i],r=await inspectReceipt(packet,settings,hash,c.source);
    if(r.kind!=='guest'||JSON.stringify(r.job)!==JSON.stringify(jobs[i]))throw Error('Unexpected boot or source.');
    for(const t of r.rows){
      const run=engine.run(c.name,t.at,t.end,true);
      if(run.raw!==serviceRow(t.raw).compact||t.first!==run.first||t.actual!==(run.first?run.bytes[run.first-1]:0))
        throw Error('Guest and browser disagree at write '+t.at+'.');
    }
    return r;
  }));
  const diffs=compareGuests(...records);
  return {request:req,summary:'QNX 8 guest return · 16/16 client observations reproduced · '+diffs.filter(r=>r.change==='fixed').length+' fixed',type:'qnx'};
}

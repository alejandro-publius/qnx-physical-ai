import {sha} from '../lcd/source.mjs';
import {candidate,newJob} from './prepare.mjs';
import {scan} from './scan.mjs';
import {insist} from './protocol.mjs';
import {wrap,load,save,settings,repeatJob,runGuest,verifyExamples} from './records.mjs';
import {inspectReceipt,caseName,compareGuests,align} from './review.mjs';

const usage='Use test FILE WRITE_OR_all | scan FILE OUT.json | focus FILE WRITE OUT.json | qnx FILE NEW_DIR WRITE_OR_SCAN [2|4] | repeat FILE NEW_DIR BASE.json | review RESULT [FILE] | compare BEFORE AFTER | verify';
const [action,...args]=process.argv.slice(2);
const [file,out,which,cpu]=args;
const check=(packet,source=null)=>inspectReceipt(packet,settings(),sha,source);
function describe(r){
  const name=r.kind==='host'?r.host+' host':('QNX 8 x86_64 · '+r.job.cpu+' vCPU · write '+r.job.at);
  console.log(name+' · '+r.passed+'/'+r.rows.length+' passed · source '+r.source.slice(0,12));
  if(r.all)console.log(r.positions+' failing write positions. Counts by transfer slot: '+r.byStep.join(' / '));
  if(r.first)console.log(caseName(r.first.at,r.first.end)+' · '+r.first.why+' Retest write '+r.focus+'.');
}
async function main(){
  if(action==='verify'&&!args.length){
    const {scans,guests,changes}=await verifyExamples();
    for(const [name,r] of Object.entries({...Object.fromEntries(Object.entries(scans).map(([k,r])=>['scan '+k,r])),...guests})){
      process.stdout.write(name+' · ');describe(r);
    }
    console.log('All '+Object.keys(guests).length+' guest reports agree with the host for the same source and cases.');
    console.log('Matched QNX schedule · '+changes.filter(x=>x.change==='fixed').length+' fixed, '+changes.filter(x=>x.change==='regressed').length+' regressed.');
    return;
  }
  if(action==='compare'&&args.length===2){
    const [before,after]=await Promise.all(args.map(f=>check(load(f))));
    if(before.kind==='host'){
      const changes=align(before,after);
      console.log('Guest cases differing from host · '+(changes.join(', ')||'none'));
      if(changes.length)process.exitCode=1;
    } else {
      for(const r of compareGuests(before,after))console.log(caseName(r.at,r.end)+' · '+r.change);
    }
    describe(after);
    if(after.first)process.exitCode=1;
    return;
  }
  let result;
  if(action==='test'&&args.length===2){
    const program=candidate(file);
    insist(out==='all'||/^[1-9]\d*$/.test(out),'Use a write number or all.');
    result=await check(wrap(scan(program,out==='all'?null:Number(out))),sha(program));
  }else if(action==='review'&&[1,2].includes(args.length)){
    result=await check(load(file),out?sha(candidate(out)):null);
  }else if((action==='scan'&&args.length===2)||(action==='focus'&&args.length===3)){
    const program=candidate(file),packet=wrap(scan(program,action==='scan'?null:Number(out)));
    result=await check(packet,sha(program));
    save(which??out,packet);
  }else if((action==='qnx'&&[3,4].includes(args.length))||(action==='repeat'&&args.length===3)){
    const program=candidate(file);
    let job,prior;
    if(action==='repeat'){
      prior=await check(load(which));
      insist(prior.kind==='guest','Use a prior guest result to repeat its schedule.');
      job=repeatJob(program,prior.job);
    }else{
      let at=Number(which);
      if(!/^\d+$/.test(which)){
        prior=await check(load(which),sha(program));
        insist(prior.kind==='host'&&prior.all&&prior.focus,'Use a full failing scan or specify a write number.');
        at=Math.min(7794,prior.focus);
      }
      job=newJob(program,at,Number(cpu??2));
    }
    console.log('Testing write '+job.at+' on '+job.cpu+' vCPU. Request '+job.id);
    result=await check(await runGuest(program,out,job),sha(program));
    if(prior?.kind==='host')insist(!align(prior,result).length,'Guest differs from host. Inspect result.json.');
    if(action==='repeat')for(const c of compareGuests(prior,result))console.log(caseName(c.at,c.end)+' · '+c.change);
    console.log('Record saved in '+out+'/result.json');
  }else throw Error(usage);
  describe(result);
  if(result.first)process.exitCode=1;
}
main().catch(error=>{console.error(error.message);process.exitCode=2});

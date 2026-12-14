// Run after extracting the Hub pulse kit. Only compile code you have reviewed.
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {inspectReceipt,policies} from './model.mjs';
import {compareCapture,checksums} from './evidence.mjs';
import {createHash} from 'node:crypto';
const read=file=>readFileSync(file,'utf8');
const folder=import.meta.dirname;
function host(){
  const dir=mkdtempSync(join(tmpdir(),'hub-pulse-'));
  try{
    const exe=join(dir,'pulse');
    execFileSync('cc',['-std=c11','-Wall','-Wextra','-Werror','-O2','pulse.c','-o',exe],{cwd:folder,timeout:20000});
    return JSON.parse(execFileSync(exe,[],{encoding:'utf8',timeout:10000}));
  }finally{rmSync(dir,{recursive:true,force:true})}
}
function verify(){
  const pick=JSON.parse(read(join(folder,'selection.json')));
  const args=process.argv.slice(2);
  if(args[0]==='--capture'&&args.length===2){
    const text=read(args[1]);
    const hash=createHash('sha256').update(text).digest('hex');
    const source=Object.keys(checksums).find(k=>checksums[k]===hash);
    const detail=compareCapture(text);
    if(!source)throw Error('Trace matches the model but differs from the pinned source.');
    console.log({source,hash,...detail});return;
  }
  const imported=args[0]==='--receipt';
  if(imported&&!args[1])throw Error('Missing receipt path');
  const policy=args[imported?2:0]??String(pick.policy);
  if(!/^[0-3]$/.test(policy)||args.length>(imported?3:1))throw Error('Use [0-3], --receipt FILE [0-3] or --capture FILE.');
  const data=imported?JSON.parse(read(args[1])):host();
  const {frames,order,model}=inspectReceipt(data);
  if(data.trace!==pick.trace||data.slots!==pick.slots)throw Error('Receipt belongs to another export.');
  console.log('Order',String(order),'of',String(model.total),'·',data.target,'·',policies[policy]);
  let errors=0;
  for(const [index,step] of frames.entries()){
    if(!step.votes)continue;
    const got=step.votes[policy];
    const wrong=got!==step.expected;
    if(wrong)errors++;
    console.log('Step',index+1,'pulse',step.id,'active',step.live,got?'alert':'ignore',wrong?'WRONG':'OK');
  }
  console.log(errors?'FAIL':'PASS',errors,'mismatches in selected order');
  if(errors)process.exitCode=1;
}
try{verify()}catch(error){console.error(error.message);process.exitCode=2}

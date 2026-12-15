// Staging and verification require no SDK. Only the explicit boot command
// launches the existing licensed, isolated QEMU runner. Never distribute a stage.
import {lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {fieldSources} from './field-bench.mjs';
import {inputs,sha} from '../twins/bench/i2c/matrix.mjs';
import {file,keys} from '../twins/bench/i2c/selection/plan.mjs';
import {stage,validateStage,boot,collect} from '../twins/bench/i2c/checkout/native.mjs';
import {checkoutModel,wrap} from '../twins/bench/i2c/checkout/suite.mjs';
import {requireCheck} from '../twins/bench/i2c/checkout/judge.mjs';
import {fieldQnx,fieldInputs,fieldStages,inspectField,inspectOutcomes,summarizeField} from '../twins/bench/field/judge.mjs';

const usage=[
  'node scripts/field-qnx.mjs verify [OUTCOMES.json]',
  'node scripts/field-qnx.mjs stage QNX_Projects NEW_PRIVATE_DIR',
  'node scripts/field-qnx.mjs boot PRIVATE_DIR original|libraryOnly|checked',
  'node scripts/field-qnx.mjs collect PRIVATE_DIR NEW_OUTCOMES.json',
  'Use trusted stages and the preconfigured QNX SDP 8 guest runner. Keep all build directories private.'
].join('\n');
const home=fileURLToPath(new URL('../twins/bench/field/',import.meta.url));
const read=p=>{
  const info=lstatSync(p);
  requireCheck(info.isFile()&&info.size>0&&info.size<=32768,'Expected a small regular file.');
  return JSON.parse(readFileSync(p,'utf8'));
};
const model=checkoutModel(), {sources}=inputs();
const original=Object.fromEntries(keys.map(k=>[file(k),sources[k]]));
const host=read(join(home,'host.json'));

function checkedStage(folder,version){
  requireCheck(fieldStages.includes(version),usage);
  const root=realpathSync(folder),path=join(root,version);
  requireCheck(lstatSync(path).isDirectory()&&realpathSync(path)===path,'Expected a private stage directory.');
  const plan=validateStage(path,model);
  requireCheck(JSON.stringify(plan.data.files)===JSON.stringify(host.data.runs[version].data.files),
    'Different '+version+' inputs.');
  return path;
}
export async function prepareGuest(root,out){
  const variants=await fieldSources(root);
  mkdirSync(out,{mode:0o700});
  for(const version of fieldStages){
    stage(variants[version],join(out,version),model);
    checkedStage(out,version);
  }
}
export async function collectGuest(folder){
  const runs={};
  for(const version of fieldStages){
    runs[version]=await collect(checkedStage(folder,version),model);
  }
  return wrap({...fieldQnx,inputs:fieldInputs,runs});
}
async function main(args){
  const [action,path,option]=args;
  if(action==='--help'&&args.length===1)return console.log(usage);
  requireCheck(args.every(a=>a&&!a.startsWith('-'))&&
    (action==='verify'?args.length<=2:['stage','boot','collect'].includes(action)&&args.length===3),usage);
  await inspectField(host,model,original,sha);
  if(action==='stage'){
    await prepareGuest(path,option);
    console.log('Prepared three private builds. No guest started.');
    return;
  }
  if(action==='boot'){
    const dir=checkedStage(path,option);
    for(const name of ['build.log','build.sha256','qemu.log','console.log']){
      requireCheck(!lstatSync(join(dir,name),{throwIfNoEntry:false}),'Use a new stage. Existing output preserved.');
    }
    boot(dir);
    const run=await collect(dir,model);
    console.log('Recorded',option,run.digest);
    return;
  }
  const linux=read(join(home,'linux.json'));
  const packet=action==='collect'
    ?await summarizeField(host,await collectGuest(path),model,original,sha)
    :read(path||join(home,'qnx.json'));
  const result=await inspectOutcomes(packet,host,linux,model,original,sha);
  const b=packet.data;
  if(action==='collect'){
    writeFileSync(option,JSON.stringify(packet,null,2)+'\n',{flag:'wx',mode:0o600});
    console.log('Validated three local captures. Wrote numeric results and receipt digests.');
  }
  console.log('Outcome summary · '+b.platform+' · QEMU · 2 vCPUs · 3 boots · simulated I²C');
  console.log(b.repo+' @ '+b.commit);
  console.log('Failed close · cleanup / exit · original → library only → library and caller');
  for(const [i,app] of b.outcomes.original.entries()){
    console.log(app.name+' · '+fieldStages.map(k=>{
      const [,cleanup,exit]=b.outcomes[k][i].failed;return cleanup+' / '+exit;
    }).join(' → '));
  }
  console.log(result.mac.cleanPassed+'/9 clean closes succeeded · '+result.matched+'/'+result.mac.observations+
    ' observations match '+result.mac.platform+' and '+result.linux.platform);
  console.log('Outcome SHA-256 '+packet.digest);
  console.log('Pinned callers only. Full QNX logs stay on the runner. Hardware, adoption and operator identity unverified.');
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  main(process.argv.slice(2)).catch(e=>{console.error(e.message.slice(0,480));process.exitCode=2;});
}

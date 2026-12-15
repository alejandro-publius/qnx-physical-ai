// Offline check of a single recorded restart experiment. No compile, boot or device access.
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {sha,read,samples} from '../twins/bench/i2c/matrix.mjs';
import {withRevision} from '../twins/bench/i2c/recovery/apps.mjs';
import {fingerprint} from '../twins/bench/i2c/selection/plan.mjs';
import {readSource,checkoutModel,appFiles} from '../twins/bench/i2c/checkout/suite.mjs';
import {stage,validateStage} from '../twins/bench/i2c/checkout/native.mjs';
import {inspectCheckout,planHeader,observer,requireCheck as check} from '../twins/bench/i2c/checkout/judge.mjs';

const climate=name=>readFileSync(new URL('../climate/'+name,import.meta.url));

// The recording itself is pinned as well as its internal checksums. Re-sealing a
// packet with different, syntactically valid executable hashes must fail.
const expected={
  pins:'886b42c676ba514f1a82e85fdded655fcfb1878aa1506eec99cf0ed7cf18835f',
  patch:'a631439c088890b0945daa312314ae65f80f8df46c0351f8164c793ca6db24cf',
  inputs:'907d375474f7b32a92f719ae3e1b29201f1ce8ce9d2aff24830cb0f9be5a24e6',
  host:'09235d3b74a4d6f54dc353df8a6dc702a02210d96624ec6b76c9311ee809984d',
  qnx:'92a4bfca772fae8d2ac79f4ea912a672fdf17c57b256b045284ee4e82c44f9fb'
};

function patchedSource(patch,bounded){
  check(sha(read('pins.json'))===expected.pins,'Changed sample pins.');
  check(sha(patch)===expected.patch,'Changed all-seven.patch.');
  return withRevision(0,cwd=>{
    execFileSync('git',['apply','--whitespace=error','-'],{cwd,input:patch,timeout:5000,stdio:'pipe',
      env:{PATH:process.env.PATH,GIT_CEILING_DIRECTORIES:dirname(cwd),LC_ALL:'C'}});
    const src=readSource(cwd);
    check(Buffer.from(src['program7.c']).equals(bounded),'Patched SHT3x differs from bounded.c.');
    return src;
  });
}

function rebuild(src,model,token,inputs){
  const temp=mkdtempSync(join(tmpdir(),'hub-combined-')),out=join(temp,'target');
  try{
    // stage normally assigns a fresh ID. Restore the recorded ID and regenerate
    // its observer from the reconstructed checkout, never from serial text.
    const {data}=stage(src,out,model);
    data.token=token;
    const plan=sha(planHeader(model,data.files,token));
    writeFileSync(join(out,'boot-id'),token+'\n');
    writeFileSync(join(out,'checkout.json'),JSON.stringify(data)+'\n');
    writeFileSync(join(out,'src/observe.sh'),observer(token,plan));
    writeFileSync(join(out,'inputs.sha256'),inputs);
    const verified=validateStage(out,model);
    return {plan,files:verified.files};
  }finally{rmSync(temp,{recursive:true,force:true})}
}

// Cross-check the older sweep where it has identical compilation inputs,
// including the broken and fixed LCD controls. SHT3x has a new implementation.
function compareBuilds(model,files,build){
  const hashes=new Map(build.trimEnd().split('\n').map(line=>line.split('  ').reverse()));
  const lcd=samples.find(s=>s.id===2);
  let matches=0;
  for(const [i,sample] of [lcd,lcd,...samples].entries()){
    const parts=Object.keys(appFiles(sample)).map(f=>sha(files['app'+i+'/'+f]));
    const ref=model.reference.find(r=>r.id===sample.id&&r.inputs.every((v,j)=>v===parts[j]));
    if(sample.id===7){
      check(!ref,'Expected a new SHT3x build.');
      continue;
    }
    check(ref&&ref.binary===hashes.get('src/bin/hub-case'+i),'Different archived binary for '+sample.name+'.');
    matches++;
  }
  return matches;
}

export async function verifyCombined({
  host=climate('verified/seven-host.json'),qnx=climate('verified/seven-qnx.json'),
  inputs=climate('verified/seven-inputs.sha256'),patch=climate('all-seven.patch'),bounded=climate('bounded.c')
}={}){
  const model=checkoutModel(),hostPacket=JSON.parse(host),qnxPacket=JSON.parse(qnx);
  const local=await inspectCheckout(hostPacket,model,sha);
  const guest=await inspectCheckout(qnxPacket,model,sha);
  check(!local.guest&&guest.guest,'Expected host and QNX results in that order.');
  check(local.passed===7&&guest.passed===7&&guest.apps.every((app,i)=>
    app.results.every((r,j)=>r.raw===local.apps[i].results[j].raw)),'Expected seven passing, matching application pairs.');
  const src=patchedSource(patch,bounded),source=fingerprint(src);
  check(local.source===source&&guest.source===source,'Both records must match the patched checkout.');
  check(sha(inputs)===expected.inputs,'Changed input manifest.');
  const {build,serial,token}=qnxPacket.data;
  const {plan,files}=rebuild(src,model,token,inputs);
  const matchedBinaries=compareBuilds(model,files,build);
  check(sha(host)===expected.host&&sha(qnx)===expected.qnx,'Different archived checkout recording.');
  return {source,patch:sha(patch),sensor:sha(src['program7.c']),plan,inputs:sha(inputs),
    stagedFiles:Object.keys(files).length,observer:sha(files['observe.sh']),matchedBinaries,
    host:{platform:local.label,passed:local.passed,digest:hostPacket.digest},
    guest:{target:guest.label,passed:guest.passed,digest:qnxPacket.digest,build:sha(build),serial:sha(serial),
      observations:guest.apps.length*2,controls:model.controls.length}};
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{
    const args=process.argv.slice(2);
    check(!args.length||(args.length===1&&args[0]==='--json'),'Use node scripts/verify-combined.mjs [--json]');
    const result=await verifyCombined();
    if(args.length)console.log(JSON.stringify(result,null,2));
    else{
      const {source,host,guest,stagedFiles}=result;
      console.log('Source '+source+' · '+stagedFiles+' staged files match');
      console.log(host.platform+' and '+guest.target+' · '+guest.passed+'/7 passed · '+
        guest.observations+' matching observations · '+guest.controls+' LCD control rows verified');
      console.log('Serial SHA-256 '+guest.serial);
      console.log('Offline check of recorded results on a virtual I²C bus. No hardware or operator authentication.');
    }
  }catch(error){
    console.error(error.code?'Unable to read or reconstruct the archived checkout.':error.message);
    process.exitCode=2;
  }
}

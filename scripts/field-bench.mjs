// Only reviewed, exact file bytes enter the bounded host harness. No downstream
// build scripts run and no compiler searches the provided checkout.
import {execFileSync} from 'node:child_process';
import {closeSync,constants,fstatSync,lstatSync,mkdtempSync,openSync,readSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {inputs,sha} from '../twins/bench/i2c/matrix.mjs';
import {file,keys} from '../twins/bench/i2c/selection/plan.mjs';
import {diff} from '../twins/bench/i2c/recovery/apps.mjs';
import {checkoutModel,host,put,wrap} from '../twins/bench/i2c/checkout/suite.mjs';
import {fieldCallers,planFieldCopies} from '../twins/bench/i2c/checkout/copies.mjs';
import {requireCheck} from '../twins/bench/i2c/checkout/judge.mjs';
import {fieldExperiment,fieldInputs,fieldStages,inspectField} from '../twins/bench/field/judge.mjs';

const usage=[
  'node scripts/field-bench.mjs verify [RECEIPT.json]',
  'node scripts/field-bench.mjs run QNX_Projects [NEW.json]',
  'Use the exact files from '+fieldExperiment.repo+' at '+fieldExperiment.commit+'.',
  'Host only. Simulated I²C, real descriptor and mutex. No project builds or devices.'
].join('\n');
const archive=fileURLToPath(new URL('../twins/bench/field/host.json',import.meta.url));
const {sources}=inputs();
const original=Object.fromEntries(keys.map(key=>[file(key),sources[key]]));
const model=checkoutModel();

function readBounded(path,limit){
  requireCheck(lstatSync(path).isFile(),'Expected a regular file.');
  const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try{
    const info=fstatSync(fd);
    requireCheck(info.isFile()&&info.size>0&&info.size<=limit,'Expected a small regular file.');
    const bytes=Buffer.alloc(info.size+1);
    let used=0;
    while(used<bytes.length){
      const n=readSync(fd,bytes,used,bytes.length-used,null);
      if(!n)break;
      used+=n;
    }
    requireCheck(used===info.size,'The file changed during the read.');
    return bytes.subarray(0,used);
  }finally{closeSync(fd)}
}

function readPinned(root,stage){
  requireCheck(lstatSync(root,{throwIfNoEntry:false})?.isDirectory(),'Choose a readable directory without a link at its root.');
  const base=realpathSync(root),pins={...fieldInputs};
  for(const app of fieldCallers){
    if(stage!=='original')pins[app.library]=fieldExperiment.patchedLibrarySha256;
    if(stage==='checked')pins[app.caller]=app.patchedSha256;
  }
  const files=new Map();
  for(const [name,pin] of Object.entries(pins)){
    const path=join(base,name);
    requireCheck(lstatSync(path,{throwIfNoEntry:false}),'Missing input at '+name+'.');
    requireCheck(realpathSync(path)===path,'Unexpected link at '+name+'.');
    const bytes=readBounded(path,262144);
    requireCheck(sha(bytes)===pin,'Different '+stage+' bytes at '+name+'. Preserve the original line endings.');
    files.set(name,bytes.toString('utf8'));
  }
  return files;
}

// Apply the actual proposal to private copies. Verify every resulting file
// before passing any source to the compiler. The three libraries and all six
// headers have identical bytes within a stage, so the harness can share them.
function applyStage(files,patch,stage){
  const cwd=mkdtempSync(join(tmpdir(),'hub-field-'));
  try{
    for(const [name,body] of files)put(cwd,name,body);
    execFileSync('git',['-c','core.whitespace=cr-at-eol','apply','--whitespace=error','-'],{
      cwd,input:patch,timeout:5000,stdio:'pipe',
      env:{PATH:process.env.PATH,GIT_CEILING_DIRECTORIES:dirname(cwd),LC_ALL:'C'}
    });
    return readPinned(cwd,stage);
  }finally{rmSync(cwd,{recursive:true,force:true})}
}

export async function fieldSources(root){
  const files=readPinned(resolve(root),'original');
  const plan=await planFieldCopies(model,original,diff,files,sha);
  requireCheck(plan.variants.length===3&&sha(plan.patch)===fieldExperiment.patchSha256&&
    plan.libraryPatch&&plan.patch.startsWith(plan.libraryPatch),
    'The generated six-file proposal changed.');
  const stages={original:files,libraryOnly:applyStage(files,plan.libraryPatch,'libraryOnly'),
    checked:applyStage(files,plan.patch,'checked')};
  const variants={};
  for(const stage of fieldStages){
    const src={...sources},tree=stages[stage];
    src['upstream.c']=tree.get(fieldCallers[0].library);
    src['rpi_i2c.h']=tree.get(fieldCallers[0].header);
    for(const pin of fieldCallers){
      const spec=model.apps.find(a=>a.name===pin.name);
      src[keys[spec.deps[0]]]=tree.get(pin.caller);
    }
    variants[stage]=src;
  }
  return variants;
}

export async function runField(root){
  const variants=await fieldSources(root);
  const runs=Object.fromEntries(fieldStages.map(stage=>[stage,host(variants[stage],model)]));
  const packet=wrap({...fieldExperiment,inputs:fieldInputs,runs});
  await inspectField(packet,model,original,sha);
  return packet;
}

async function main(args){
  const [action,path,out]=args;
  if(!args.length||args.length===1&&action==='--help')return console.log(usage);
  const fresh=action==='run';
  requireCheck(args.every(arg=>arg&&!arg.startsWith('-'))&&
    (fresh?args.length>=2&&args.length<=3:action==='verify'&&args.length<=2),usage);
  requireCheck(!out||!lstatSync(out,{throwIfNoEntry:false}),'Choose a new file. Existing outputs are preserved.');
  const packet=fresh?await runField(path):JSON.parse(readBounded(path||archive,32768));
  const result=await inspectField(packet,model,original,sha);
  if(out)writeFileSync(out,JSON.stringify(packet,null,2)+'\n',{flag:'wx',mode:0o600});
  console.log((fresh?'Fresh':'Recorded')+' host observations · '+result.platform+' · simulated I²C');
  console.log(result.repo+' @ '+result.commit);
  console.log('Failed close · cleanup / exit · original → library only → library and caller');
  for(const app of result.apps){
    const rows=fieldStages.map(stage=>app[stage].failed);
    console.log(app.name+' · '+app.calls+' transfers · '+rows.map(r=>r.cleanup+' / '+r.exit).join(' → '));
  }
  console.log(result.cleanPassed+'/'+result.observations/2+' clean controls passed · '+result.observations+' downstream observations');
  console.log('Patch SHA-256 '+result.patchSha256+'\nReceipt SHA-256 '+result.digest);
  console.log('Host fixture only. No downstream project build, QNX guest or hardware test.');
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  main(process.argv.slice(2)).catch(error=>{
    console.error(error.code?'Unable to read a required input, run Git or cc, or write a new file. '+error.code:error.message);
    process.exitCode=2;
  });
}

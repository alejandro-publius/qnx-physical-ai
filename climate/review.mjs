import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync,rmSync,statSync} from 'node:fs';
import {join,dirname,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {here,modules,host,browserBytes,data} from './check.mjs';
import {engine,ensure,describe,hex,OUT,names,suite,compareResult,receipt,checkReceipt} from './model.mjs';
import {inspectRequest,reviewReturn,inspectReturn} from './handoff.mjs';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const read=f=>readFileSync(join(here,f));
const load=file=>{
  ensure(statSync(file).size<=32768,'Unexpected file size.');
  return JSON.parse(readFileSync(file,'utf8'));
};
function review(){
  const args=process.argv.slice(2);
  ensure(!args.length||(args.length===2&&args[0]==='verify'),'Run node review.mjs or node review.mjs verify return.json');
  const model=modules(),run=engine(model.clients),patch=sha(read('complete.patch'));
  const request=load(join(here,'request.json'));
  const input=inspectRequest(model,run,patch,request);
  const change=read('change.patch');
  ensure(sha(change)===patch,'The patch differs from complete.patch.');
  const {rows,bytes}=suite(data()),inputs=sha(bytes),results={};
  const root=mkdtempSync(join(tmpdir(),'sht31-review-'));
  try{
    const source=join(root,'temp-humidity-sht3x/c/src/temp-humidity-sht3x.c');
    mkdirSync(dirname(source),{recursive:true});
    writeFileSync(source,read('original.c'),{flag:'wx'});
    // Only the bundled patch is applied, and only in the disposable sample tree.
    const apply=extra=>execFileSync('git',['apply',...extra,'-'],{cwd:root,input:change,timeout:15000,
      env:{PATH:process.env.PATH,LC_ALL:'C',GIT_CEILING_DIRECTORIES:dirname(root)}});
    console.log('Review '+request.id+' · '+input[0]+' selected readings · simulated I²C');
    for(const [i,name] of names.entries()){
      const amended=name==='bounded';
      if(amended){
        apply(['--check']);apply([]);
        ensure(sha(readFileSync(source))===model.clients.bounded.source,'Applied source differs from the proposed revision.');
        console.log('Applied the patch to a clean copy of the upstream sample.');
      }
      const output=host(name,Buffer.concat([input,bytes]),undefined,amended?source:null);
      const selected=output.subarray(0,OUT),all=output.subarray(OUT);
      ensure(hex(selected)===request.replay.clients[i].observed,'Selected case differs for '+name);
      const m=describe(selected);
      console.log(name+' · printed '+m.printed+' · exit '+m.exit+' · attempts '+m.attempts+' · cleanups '+m.cleanups);
      const stats=compareResult(rows,all,name);
      ensure(!stats.mismatches&&all.equals(browserBytes(rows,run,name)),name+' disagrees with the reference or WebAssembly.');
      results[name]={digest:sha(all),stats};
    }
    const platform=process.platform+' '+(process.arch==='x64'?'x86_64':process.arch);
    ensure(checkReceipt(model,JSON.parse(read('verified/qnx.json')),inputs,results)==='qnx x86_64','Unexpected guest target.');
    console.log('Full suite output hashes match the QNX 8 x86_64 guest. Selected case checked separately.');
    const report=receipt(model,platform,inputs,results);
    const value=args.length?load(resolve(args[1])):reviewReturn(request,report);
    const {target}=inspectReturn(model,run,patch,request,value,inputs,results);
    console.log(rows.length+' cases per client matched on '+platform+'. Review ID, patch and outputs match.');
    if(args.length)console.log('The result reports '+target+'. The operator and platform are self-reported.');
    else{
      writeFileSync('return.json',JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o600});
      console.log('Created return.json locally. No files were sent.');
    }
  }finally{rmSync(root,{recursive:true,force:true})}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{review()}catch(e){console.error(e.message);process.exitCode=2}
}

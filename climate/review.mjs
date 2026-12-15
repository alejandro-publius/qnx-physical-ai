import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync,rmSync,statSync} from 'node:fs';
import {join,dirname,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {here,modules,host,browserBytes,data} from './check.mjs';
import {engine,ensure,describe,hex,OUT,names,suite,compareResult,receipt,checkReceipt} from './model.mjs';
import {inspectRequest,reviewReturn,inspectReturn} from './handoff.mjs';
import {inspectPair,compareGuest} from './pair.mjs';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const read=f=>readFileSync(join(here,f));
const load=file=>{
  ensure(statSync(file).size<=32768,'Unexpected file size.');
  return JSON.parse(readFileSync(file,'utf8'));
};
function review(){
  const args=process.argv.slice(2);
  const paired=args[0]==='test'&&[2,3].includes(args.length);
  ensure(!args.length||(args.length===2&&args[0]==='verify')||paired,
    'Run node review.mjs, node review.mjs verify return.json or node review.mjs test comparison.json [trusted-source.c]');
  const model=modules(),run=engine(model.clients),patch=sha(read('complete.patch'));
  const request=load(join(here,'request.json'));
  const input=inspectRequest(model,run,patch,request);
  const change=read('change.patch');
  ensure(sha(change)===patch,'The patch differs from complete.patch.');
  const capture=data();
  let pair=null;
  if(paired){
    const recorded=JSON.parse(read('verified/pairs.json'));
    pair=inspectPair(model,run,capture,patch,request,recorded.serial,load(resolve(args[1])));
    compareGuest(pair,recorded.archive);
  }
  const {rows,bytes}=pair?{rows:[],bytes:Buffer.concat(pair.map(v=>v.input))}:suite(capture),inputs=sha(bytes),results={};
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
      if(pair){
        ensure(all.equals(browserBytes(pair,run,name)),name+' differs on the returned comparison.');
        continue;
      }
      const stats=compareResult(rows,all,name);
      ensure(!stats.mismatches&&all.equals(browserBytes(rows,run,name)),name+' disagrees with the reference or WebAssembly.');
      results[name]={digest:sha(all),stats};
    }
    if(pair){
      console.log('Both tests match the QNX recording, reference and three freshly compiled C clients. Operator unverified.');
      const candidate=args[2]?host(null,bytes,undefined,resolve(args[2])):null;
      if(candidate)ensure(candidate.length===OUT*pair.length,'Incomplete candidate results.');
      for(const [i,item] of pair.entries()){
        const wanted=run('bounded',item.input);
        const actual=candidate?candidate.subarray(i*OUT,(i+1)*OUT):wanted;
        const ok=Buffer.from(actual).equals(wanted);
        const m=describe(actual);
        console.log((ok?'PASS ':'FAIL ')+(i?'recovery':'failure')+' · '+item.pattern+' · exit '+m.exit+' · printed '+m.printed+' · cleanups '+m.cleanups+
          (ok?'':' · expected exit '+wanted[0]+' and an exact 56-byte match'));
        if(!ok)process.exitCode=1;
      }
      return;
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

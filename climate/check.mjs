import {gzipSync,gunzipSync} from 'node:zlib';
import {scan,inspectScan} from './scan.mjs';
import {verifyPacket,minimize} from './replay.mjs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {statSync,mkdtempSync,readFileSync,writeFileSync,rmSync,mkdirSync,copyFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {names,engine,suite,OUT,ensure,compareResult,receipt,checkReceipt} from './model.mjs';
export const here=fileURLToPath(new URL('.',import.meta.url));
const read=f=>readFileSync(join(here,f));
const sha=b=>createHash('sha256').update(b).digest('hex');
const json=f=>JSON.parse(read(f));
const arch=process.arch==='x64'?'x86_64':process.arch;
const base='4d3db29046f3a732508f976bcb94970326838aba';
const inputFiles=['adapter.c','shim/rpi_i2c.h','model.mjs','frames.json'];
const flags=['-std=c11','-O2','-ffp-contract=off','-Wall','-Werror=return-type','-Ishim'];
const wasmFlags=['--target=wasm32-unknown-unknown','-ffreestanding','-nostdlib','-nostdinc','-fno-builtin','-Wl,--no-entry','-Wl,--strip-all','-Wl,--export=request','-Wl,--export=run','-Wl,--initial-memory=131072','-Wl,--max-memory=131072'];
const adapter=()=>sha(JSON.stringify([flags,wasmFlags,inputFiles.map(k=>sha(read(k)))]));
export const data=()=>json('frames.json');
function common(){
  ensure(sha(read('frames.json'))==='844e2182c7c9870e31d190b3705b797d5925b95e7a214736bb0a384c41932b52','Unexpected data file.');
  ensure(sha(read('original.c'))==='2de23a61882cb8eabbbf74d85781986c9e46ace1747e9dc7960b1ea0cf19e54c','Unexpected original.');
  ensure(sha(read('pr4.c'))==='67cc29945db253a7bd5832df0d8d10aa3feaadf27d3ce9848685a3f57960a565','Unexpected PR input.');
  return {base,adapter:adapter(),clients:{}};
}
function scratch(fn){
  const root=mkdtempSync(join(tmpdir(),'hub-sht-'));
  try{return fn(root)}finally{rmSync(root,{recursive:true,force:true})}
}
export function build(){
  return scratch(root=>{
    const cc=process.env.WASM_CC||'clang',record=common();
    const inc=join(root,'empty');mkdirSync(inc);
    for(const n of ['stdio','stdint','string','unistd','stdbool','signal'])writeFileSync(join(inc,n+'.h'),'');
    record.compiler=execFileSync(cc,['--version'],{encoding:'utf8'}).split('\n')[0];
    for(const name of names){
      const out=join(root,name+'.wasm');
      execFileSync(cc,[...flags,...wasmFlags,'-I'+inc,'-DSAMPLE_FILE="'+name+'.c"','adapter.c','-o',out],{cwd:here,timeout:20000});
      const bytes=readFileSync(out);
      record.clients[name]={source:sha(read(name+'.c')),wasm:sha(bytes),code:bytes.toString('base64')};
    }
    return record;
  });
}
export function modules(){
  const model=json('modules.json'),ref=common();
  ensure(model.base===ref.base&&model.adapter===ref.adapter,'Unexpected harness. Rebuild modules.');
  for(const name of names){
    const x=model.clients[name],bytes=Buffer.from(x.code,'base64'),mod=new WebAssembly.Module(bytes);
    ensure(x.source===sha(read(name+'.c'))&&x.wasm===sha(bytes)&&!WebAssembly.Module.imports(mod).length,'Unexpected client '+name);
  }
  return model;
}
export function host(name,input,target=arch,source=null){
  ensure(['arm64','x86_64'].includes(target)&&(process.platform==='darwin'||target===arch),'Unsupported local architecture.');
  return scratch(root=>{
    const exe=join(root,'trial');
    const args=[...flags];
    if(process.platform==='darwin')args.push('-arch',target);
    if(source)copyFileSync(source,join(root,'candidate.c'));
    execFileSync('cc',[...args,...source?['-I'+root]:[],'-DSAMPLE_FILE="'+(source?'candidate':name)+'.c"','adapter.c','-o',exe],{cwd:here,timeout:20000});
    return execFileSync(exe,[],{cwd:root,input,maxBuffer:2500000,timeout:20000,env:{PATH:process.env.PATH,LC_ALL:'C'}});
  });
}
export function browserBytes(rows,run,name){
  const all=new Uint8Array(rows.length*OUT);
  for(let i=0;i<rows.length;i++)all.set(run(name,rows[i].input),i*OUT);
  return all;
}
export function audit(target=arch,from=null){
  const {rows,bytes}=suite(data()),model=modules(),run=engine(model.clients),results={};
  for(const name of names){
    const raw=from?readFileSync(join(from,name+'.out')):host(name,bytes,target);
    const stats=compareResult(rows,raw,name);
    ensure(!stats.mismatches,name+' disagrees at '+stats.first?.id+' '+JSON.stringify(stats.first));
    ensure(raw.equals(browserBytes(rows,run,name)),name+' differs from WebAssembly');
    results[name]={digest:sha(raw),stats};
  }
  return receipt(model,(from?'qnx':process.platform)+' '+target,sha(bytes),results);
}
const save=(path,buf)=>writeFileSync(path,buf,{flag:'wx',mode:0o600});
async function main(){
  const [mode,...args]=process.argv.slice(2);
  if(mode==='build'&&!args.length){
    const value=JSON.stringify(build(),null,2)+'\n';
    writeFileSync(join(here,'modules.json'),value);modules();return;
  }
  if(mode==='rebuild'&&!args.length){
    ensure(JSON.stringify(build())===JSON.stringify(modules()),'Different WebAssembly build.');
    console.log('All three WebAssembly builds match.');return;
  }
  if(mode==='cmake'&&args.length===3){
    const {rows,bytes}=suite(data()),run=engine(modules().clients);
    for(const [i,k] of names.entries()){
      const raw=execFileSync(args[i],[],{input:bytes,maxBuffer:2500000,timeout:20000});
      ensure(!compareResult(rows,raw,k).mismatches&&raw.equals(browserBytes(rows,run,k)),'Compiler output differs for '+k);
    }
    console.log('All three CMake executables agree with the oracle and bundled C.');return;
  }
  if(mode==='replay'&&[1,2].includes(args.length)){
    const model=modules(),run=engine(model.clients);
    const input=verifyPacket(model,run,JSON.parse(readFileSync(args[0],'utf8')));
    for(const k of names){
      const actual=host(k,input);
      ensure(actual.equals(run(k,input)),'Host differs from browser for '+k);
      console.log(k+' · exit '+actual[0]+' · attempts '+actual[1]+' · cleanups '+actual[3]+' · printed mask '+actual[4]);
    }
    if(args[1]){
      const actual=host(null,input,arch,resolve(args[1]));
      const expected=run('bounded',input);
      const same=actual.equals(expected);
      console.log('candidate · exit '+actual[0]+' · attempts '+actual[1]+' · cleanups '+actual[3]+' · printed mask '+actual[4]+' · '+(same?'matches':'differs from')+' the Hub policy');
      if(!same)process.exitCode=1;
      return;
    }
    const small=minimize(run,input);
    if(small)console.log('Shortest matching window · '+small.input[0]+' readings starting at '+(small.start+1));return;
  }
  if((mode==='candidate'&&[1,2].includes(args.length))||(mode==='recheck'&&args.length===2)){
    const fixture=suite(data()),{rows,bytes}=fixture,model=modules(),file=resolve(args[0]);
    const source=sha(readFileSync(file));
    let saved;
    if(mode==='recheck'){
      ensure(statSync(args[1]).size<=2400000,'Oversized scan.');
      const value=JSON.parse(gunzipSync(readFileSync(args[1]),{maxOutputLength:2400000}));
      saved=await inspectScan(model,value,fixture,sha);
      ensure(saved.source===source,'Different candidate source.');
    }
    const raw=host(null,bytes,arch,file);
    ensure(sha(readFileSync(file))===source,'Source changed during the test.');
    const stats=compareResult(rows,raw,'bounded');
    if(saved){
      ensure(raw.equals(saved.raw),'Candidate outcomes differ from saved scan.');
      console.log('Recompiled source reproduced all '+rows.length+' saved outcomes. Policy mismatches · '+stats.mismatches);
      return;
    }
    if(args[1]){
      const report=scan(model,process.platform+' '+arch,source,sha(bytes),sha(raw),raw.toString('base64'));
      const checked=await inspectScan(model,report,fixture,sha);
      ensure(checked.failures.length===stats.mismatches,'Inconsistent scan.');
      save(args[1],gzipSync(JSON.stringify(report),{level:9}));
    }
    console.log(JSON.stringify(stats,null,2));
    if(stats.mismatches)process.exitCode=1;
    return;
  }
  if(mode==='stage'&&args.length===1){
    const out=args[0];modules();
    mkdirSync(out,{mode:0o700});mkdirSync(join(out,'shim'));
    for(const f of ['adapter.c','shim/rpi_i2c.h','original.c','pr4.c','bounded.c','CMakeLists.txt','build-qnx.sh','run-target.sh'])save(join(out,f),read(f));
    save(join(out,'cases.in'),suite(data()).bytes);
    console.log('Staged portable target check. No device access or SDK files included.');return;
  }
  let result;
  if(mode==='collect'&&args.length===3){
    ensure(['x86_64','aarch64le'].includes(args[0]),'Use the target architecture.');
    const target=readFileSync(join(args[1],'target.txt'),'utf8').trim().split(/\s+/);
    ensure(target[0]==='QNX'&&/^8[.]0([.]|$)/.test(target[1])&&(target[2]===args[0]||(target[2]==='aarch64'&&args[0]==='aarch64le')),'Expected matching QNX 8.0 target metadata.');
    result=audit(args[0],args[1]);save(args[2],JSON.stringify(result,null,2)+'\n');
  }else if(mode==='verify'&&args.length===1){
    const p=JSON.parse(readFileSync(args[0],'utf8')),local=audit();
    const results=Object.fromEntries(local.clients.map(({name,stats,digest})=>[name,{digest,stats}]));
    checkReceipt(modules(),p,local.inputs,results);result=p;
  }else if(mode==='test'&&args.length<=2){
    result=audit(args[1]||arch);if(args.length)save(args[0],JSON.stringify(result,null,2)+'\n');
  }else throw Error('Use test [NEW.json [ARCH]], candidate TRUSTED.c [NEW.json.gz], recheck TRUSTED.c SCAN.json.gz, replay CASE [TRUSTED.c], verify REPORT, build, rebuild, stage NEW_DIR or collect ARCH RESULTS NEW.json.');
  console.log(result.platform+' · simulated sensor · matching outputs across C and WebAssembly');
  for(const {name,stats:s} of result.clients)console.log(name+' · '+s.cases+' scenarios · accepted corrupt inputs '+(s.one+s.two)+' · missed persistent errors '+s.missed+' · spurious stops '+s.transient);
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{await main()}catch(e){console.error(e.message);process.exitCode=2}
}

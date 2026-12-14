// Compile from a fresh, pinned source checkout. Recorded outputs are not read at staging time.
import {execFileSync} from 'node:child_process';
import {writeFileSync,readFileSync,mkdirSync,realpathSync,lstatSync,mkdtempSync,rmSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import {sha,samples,pins} from '../matrix.mjs';
import {keys,file,fingerprint} from '../selection/plan.mjs';
import {prepareApps,rec,diff} from './apps.mjs';
import {focus} from './focused.mjs';
import {checkConsole} from './review.mjs';
import {requireMatch,identity,issueRun,buildList,reviewSession,smallest} from './binding.mjs';

const blank='0'.repeat(32), readPath=f=>readFileSync(f,'utf8'), json=f=>JSON.parse(readPath(f));
const list=files=>Object.keys(files).sort().map(k=>sha(files[k])+'  src/'+k+'\n').join('');
const enc=o=>JSON.stringify(o,null,2)+'\n';
export function workload(cpu,full=prepareApps(blank)){
  requireMatch(cpu===2||cpu===4,'Choose the 2 or 4 CPU test.');
  const plan=focus(full,blank),files=plan.files;
  files['env.c']=rec('env.c');
  files['build.sh']+='qcc -Vgcc_ntox86_64 -D_QNX_SOURCE -std=c11 -O2 -Wall env.c -o bin/hub-case-env\n';
  const lines=files['observe.sh'].trimEnd().split('\n');
  const runner='/system/bin/hub-case-env';
  lines.splice(2,0,'echo "KERNEL $(uname -v)"',runner+' || exit 7');
  if(cpu===4){
    lines.splice(4,0,runner+' load &','pid=$!','n=0',
      'while [ ! -f /tmp/hub-active ]; do n=$((n+1)); if [ "$n" -gt 8 ]; then exit 8; fi; sleep 1; done');
    lines.splice(-1,0,'echo 1 > /tmp/hub-done','wait "$pid" || exit 9');
  }
  lines[0]='echo "HUB-START @TOKEN@ @ID@"';
  lines[lines.length-1]='echo "HUB-END @TOKEN@"';
  const observer=lines.join('\n')+'\n';
  delete files['observe.sh'];
  const sources=list(files);
  const template=(sources+'@OBSERVER@  src/observe.sh\n').trimEnd().split('\n')
    .sort((a,b)=>a.split('  ')[1]<b.split('  ')[1]?-1:1).join('\n')+'\n';
  return {cpu,files,observer,template,fixture:sha(sources+observer),schedule:plan.id,full};
}
export function spec(w,sample,mask){
  requireMatch(samples.some(s=>s.id===sample) && Number.isInteger(mask) && w.full.sets[mask],'Invalid selection.');
  const base={...identity,sample,mask,cpus:w.cpu,load:w.cpu===4?'one FIFO 12 worker, 6 ms work / 2 ms sleep':'none',
    fixture:w.fixture,schedule:w.schedule,source:w.full.sets[mask].digest,patch:sha(diff(mask))};
  return {...base,id:sha(JSON.stringify(base))};
}
export function plans(table){
  const full=prepareApps(blank);
  return [2,4].map(cpu=>{
    const w=workload(cpu,full);
    return {cpu,observer:w.observer,template:w.template,
      choices:samples.map((s,i)=>spec(w,s.id,smallest(table,i)))};
  });
}
export function materialize(request,w=workload(request.cpus)){
  const expect=issueRun(spec(w,request.sample,request.mask),request.token);
  requireMatch(JSON.stringify(request)===JSON.stringify(expect),'Unknown request, kernel, target or compiler.');
  const observer=w.observer.replaceAll('@TOKEN@',request.token).replaceAll('@ID@',request.id);
  const files={...w.files,'observe.sh':observer};
  const manifest=list(files);
  requireMatch(manifest===w.template.replace('@OBSERVER@',sha(observer)),'Source template changed.');
  return {files,observer,manifest};
}
export function fromCheckout(dir,w,request,files,patch){
  const cwd=realpathSync(dir);
  const git=(...args)=>execFileSync('git',['-c','core.hooksPath=/dev/null','-c','core.fsmonitor=false',...args],
    {cwd,encoding:'utf8',timeout:15000});
  requireMatch(realpathSync(git('rev-parse','--show-toplevel').trim())===cwd &&
    git('rev-parse','HEAD').trim()===identity.commit,'Expected checkout at '+identity.commit+'.');
  requireMatch(!git('status','--porcelain','--untracked-files=all'),'Use a clean clone. Hub applies the patch to a temporary copy.');
  const original={};
  for(const k of keys){
    const p=join(cwd,file(k));
    requireMatch(lstatSync(p).isFile() && realpathSync(p)===p,'Expected a regular source file.');
    original[k]=readPath(p);
    requireMatch(sha(original[k])===pins[k].sha256,'Checkout differs at '+file(k));
  }
  requireMatch(fingerprint(original)===w.full.sets[0].digest,'Base tree changed.');
  // Apply to an isolated copy of the actual checkout bytes. Leave the caller's Git tree clean.
  const patched=patchCheckout(original,request,patch);
  for(const [mask,src] of [[0,original],[request.mask,patched]]){
    const i=samples.findIndex(s=>s.id===request.sample),folder='app'+w.full.sets[mask].indices[i]+'/';
    const inputs={'public/rpi_i2c.h':'rpi_i2c.h','rpi_i2c.c':'upstream.c','program.c':samples[i].file};
    if(request.sample===8)Object.assign(inputs,{'pca9685.h':'pca9685.h','pca9685.c':'pca9685.c'});
    for(const [path,k] of Object.entries(inputs)){
      requireMatch(files[folder+path]===src[k],'Staged client differs at '+path);
      files[folder+path]=src[k];
    }
  }
  return {before:fingerprint(original),after:fingerprint(patched),files:keys.length};
}
function patchCheckout(original,request,patch){
  const dir=mkdtempSync(join(tmpdir(),'hub-sample-'));
  try{
    for(const k of keys){
      const path=join(dir,file(k));mkdirSync(dirname(path),{recursive:true});writeFileSync(path,original[k]);
    }
    requireMatch(sha(patch)===request.patch,'Wrong patch.');
    for(const args of [['--check'],[]])execFileSync('git',['apply','--whitespace=error',...args,'-'],
      {cwd:dir,input:patch,timeout:5000,env:{PATH:process.env.PATH,GIT_CEILING_DIRECTORIES:dirname(dir),LC_ALL:'C'}});
    const src=Object.fromEntries(keys.map(k=>[k,readPath(join(dir,file(k)))]));
    requireMatch(fingerprint(src)===request.source,'Patched checkout differs from selected revision.');
    return src;
  }finally{rmSync(dir,{recursive:true,force:true})}
}
export function stage(request,checkout,patchPath,out){
  const w=workload(request.cpus), built=materialize(request,w);
  const patch=readPath(patchPath);
  requireMatch(patch===diff(request.mask),'Patch file differs from request.');
  const source=fromCheckout(checkout,w,request,built.files,patch);
  requireMatch(list(built.files)===built.manifest,'Checkout changed the scheduled inputs.');
  mkdirSync(out,{mode:0o700});
  for(const [name,data] of Object.entries(built.files)){
    const path=join(out,'src',name);mkdirSync(dirname(path),{recursive:true});writeFileSync(path,data);
  }
  for(const [name,data] of Object.entries({'boot-id':request.token+'\n','inputs.sha256':built.manifest,
    'request.json':enc(request),'checkout.json':enc(source),'cpus':request.cpus+'\n'}))writeFileSync(join(out,name),data);
  console.log(source.files+' pinned files matched '+request.commit.slice(0,7)+'. git apply --check and git apply passed.');
  console.log('Staged 44 clients x 2 scenarios. Mask '+request.mask+' / '+request.cpus+' vCPU. Original clone unchanged.');
}
export function seal(out){
  const r=json(join(out,'request.json')),p=materialize(r);
  for(const [name,text] of Object.entries(p.files))
    requireMatch(readPath(join(out,'src',name))===text,'Source mismatch at '+name);
  requireMatch(readPath(join(out,'inputs.sha256'))===p.manifest && readPath(join(out,'boot-id'))===r.token+'\n'
    && readPath(join(out,'cpus'))===r.cpus+'\n','Stage metadata changed.');
  const build=readPath(join(out,'build.sha256'));
  buildList(build,sha(p.observer));
  const result={token:r.token,id:r.id,inputs:sha(p.manifest),build};
  writeFileSync(join(out,'build.json'),enc(result),{flag:'wx'});
  console.log('Recorded 46 executable hashes, the observer and both QEMU images.');
}
export function evaluate(r,seal,text,table){
  const p=materialize(r),session=reviewSession(r,table,checkConsole,rec('executables.sha256'));
  session.bind(seal,sha(p.observer),sha(p.manifest));
  return session.accept(text);
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [mode,a,b,c,d]=process.argv.slice(2);
  try{
    if(mode==='stage'&&d)stage(json(a),b,c,resolve(d));
    else if(mode==='seal'&&a)seal(resolve(a));
    else if((mode==='check'||mode==='receipt')&&a){
      const {recorded}=await import('../selection/verify.mjs');
      const {restartEvidence}=await import('./verify.mjs');
      const {table}=restartEvidence(recorded().table);
      const {request:r,build,serial}=mode==='receipt'?json(a):{request:json(join(a,'request.json')),build:json(join(a,'build.json')),serial:readPath(b||join(a,'console.log'))};
      requireMatch(r.mask===smallest(table,samples.findIndex(s=>s.id===r.sample)),'Wrong minimum.');
      const result=evaluate(r,build,serial,table);
      if(mode==='receipt')console.log('Saved evidence replay. This does not establish freshness.');
      console.log(result.count+'/88 observations agree. Selected sample '+r.sample+' matched all '+result.selected+' rows.');
      console.log(result.rows.filter(x=>x.split(' ')[2]==='1').join('\n'));
      if(result.load)console.log('Worker cycles '+result.load.cycles+' over '+result.load.ms+' ms.');
    }else throw Error('Use stage request.json checkout change.patch NEW_DIR | seal DIR | check DIR [serial.log] | receipt record.json');
  }catch(e){console.error(e.message);process.exitCode=1}
}

import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash,randomBytes} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync,rmSync,lstatSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readCapture} from '../../qnx-guest/receipt.mjs';
import {score,reference,junit,mutations} from './oracle.mjs';

const repo=fileURLToPath(new URL('../../../',import.meta.url));
const inputs=['tools/pulse-guard/mutations/test.c','trace/examples/fifo/src/bridge.c'];
const evidence=['started-utc','finished-utc','run-id','source.sha256','program.sha256','image.sha256','serial.log','verified.sha256'];
const digest=data=>createHash('sha256').update(data).digest('hex');
const bytes=path=>{
  const st=lstatSync(path);
  assert(st.isFile() && st.size>0 && st.size<524288,'Expected a small regular file');
  return readFileSync(path);
};
const put=(dir,name,data)=>writeFileSync(join(dir,name),data,{flag:'wx',mode:0o600});
const text=path=>new TextDecoder('utf-8',{fatal:true}).decode(bytes(path));
const sourceId=()=>digest(inputs.map(p=>digest(bytes(join(repo,p)))+'  '+p+'\n').join(''));
const fresh=dir=>mkdirSync(dir,{mode:0o700});

export function captureHost() {
  const stage=mkdtempSync(join(tmpdir(),'hub-mutations-'));
  try {
    const exe=join(stage,'mutations');
    const run=randomBytes(16).toString('hex'),source=sourceId();
    const opts={cwd:stage,encoding:'utf8',timeout:90000,maxBuffer:512*1024};
    execFileSync(process.env.CC||'cc',['-std=c11','-Wall','-Wextra','-Werror','-pedantic','-O2',
      '-DHUB_SOURCE="'+source+'"',join(repo,inputs[0]),'-o',exe],opts);
    return execFileSync(exe,[run],opts);
  } finally {rmSync(stage,{recursive:true,force:true});}
}

export function inspectBoot(dir,ref=reference()) {
  const boot=readCapture(dir,{inputs,binaries:['bin/mutations']});
  const {run,lines,source,programs}=boot;
  const program=programs['bin/mutations'];
  const marks=['HUB-SERIAL-ONLY-v1','HUB-'+run+'-BEGIN','HUB-MUTATIONS-ELF-'+program,'HUB-'+run+'-END'];
  assert.deepEqual(lines.filter(s=>s.startsWith('HUB-')),marks,'Incomplete or duplicated guest markers');
  const begin=lines.indexOf(marks[1]),end=lines.indexOf(marks[3]);
  assert.deepEqual(lines.slice(begin+1,begin+5),['QNX','8.0.0','x86_64',marks[2]],'Unexpected guest');
  assert(lines.filter(l=>l.startsWith('PULSE-MUTATIONS')).length===1 && !lines.some(l=>l.startsWith('STOP ')),'Unexpected guest failure');
  const t=lines.slice(begin+5,end);
  const cpu=Number(t[0]?.split(' ')[5]);
  assert(cpu===1||cpu===2,'Guest must report one or two vCPUs');
  const result=score(t.join('\n')+'\n',{cpu,source,run},ref);
  return {...result,manifest:boot.fingerprint,serial:digest(bytes(join(dir,'serial.log'))),program,dates:boot.dates};
}

function hostReview(dir,ref){
  const path=join(dir,'host.txt');
  const raw=text(path);
  const run=raw.split('\n',1)[0].split(' ')[7];
  return {...score(raw,{cpu:0,source:sourceId(),run},ref),serial:digest(bytes(path))};
}

function render(dir,target){
  const ref=reference();
  let reports;
  if(target==='host')reports=[hostReview(dir,ref)];
  else {
    assert.equal(target,'qnx','Unknown target');
    reports=[1,2].map(cpu=>inspectBoot(join(dir,'cpu'+cpu),ref));
    assert.deepEqual(reports.map(x=>x.cpu),[1,2],'Need one and two vCPUs in order');
    assert.notEqual(reports[0].run,reports[1].run,'Reused run ID');
    assert.equal(reports[0].program,reports[1].program,'Use the same guest program in both runs');
    assert.equal(reports[0].source,reports[1].source,'Different sources');
  }
  const xml=junit(reports);
  const receipt={schema:'qnx-hub.pulse-mutations/1',target,
    origin:'unverified',mutations:mutations.length,
    oracle:digest(bytes(join(repo,'tools/pulse-guard/mutations/oracle.mjs'))),
    junit:digest(xml),reports};
  const json=JSON.stringify(receipt,null,2)+'\n';
  return {reports,xml,json,hash:digest(json)};
}

export function produce(dir,captures=[]) {
  assert(captures.length===0 || captures.length===2,'Provide both CPU folders');
  const target=captures.length?'qnx':'host';
  // Verify inputs before creating an output folder. The bundle never
  // contains an SDK, virtual disk, toolchain, executable or guest image.
  if(captures.length){
    const ref=reference();
    assert.deepEqual(captures.map(path=>inspectBoot(path,ref).cpu),[1,2],'Expected CPU1 followed by CPU2');
  }
  const host=target==='host'?captureHost():null;
  fresh(dir);
  if(host)put(dir,'host.txt',host);
  for(const [i,src] of captures.entries()){
    const dest=join(dir,'cpu'+(i+1));fresh(dest);
    for(const name of evidence)put(dest,name,bytes(join(src,name)));
  }
  const result=render(dir,target);
  put(dir,'junit.xml',result.xml);
  put(dir,'review.json',result.json);
  put(dir,'review.sha256',result.hash+'  review.json\n');
  return verify(dir,result.hash);
}

export function verify(dir,expected){
  const json=text(join(dir,'review.json'));
  const hash=digest(json);
  if(expected!==undefined)assert.equal(hash,expected,'Review differs from the separately supplied SHA-256');
  assert.equal(text(join(dir,'review.sha256')),hash+'  review.json\n','Review checksum differs');
  const result=render(dir,JSON.parse(json).target);
  assert(result.xml===text(join(dir,'junit.xml')),'JUnit differs from the raw observations');
  assert(result.json===json,'Review differs from the raw observations');
  return result;
}

function print(r) {
  console.log(r.cpu?'QNX 8.0.0 x86_64 · '+r.cpu+' vCPU':'Host · POSIX pipes',
    '· '+r.detected+'/'+mutations.length+' mutations detected · '+r.identityPairs+' event pairs');
  for(const [k,v] of Object.entries(r.results))
    console.log('  '+k.padEnd(16),v.first?.action||'survived','·',v.misses,'of',v.checks,'decisions differed');
  console.log('  Checked overlap with saved QNX runs. New observations belong only to the target above.');
}
if(resolve(process.argv[1]||'')===fileURLToPath(import.meta.url)){
  try{
    const [mode,...args]=process.argv.slice(2);
    let out;
    if(mode==='host' && args.length===1)out=produce(args[0]);
    else if(mode==='qnx' && args.length===3)out=produce(args[2],args.slice(0,2));
    else if(mode==='verify' && [1,2].includes(args.length))out=verify(...args);
    else if(mode==='--capture' && args.length===1)print(inspectBoot(args[0]));
    else throw Error('Use host NEW_DIR | qnx CPU1 CPU2 NEW_DIR | verify DIR [EXPECTED_SHA256] | --capture DIR');
    if(out){
      out.reports.forEach(print);
      console.log('review.json SHA-256',out.hash);
      console.log('Internal consistency checked. Compare this digest through a separate channel. Origin unverified.');
      if(out.reports.some(r=>r.detected!==mutations.length))process.exitCode=1;
    }
  }catch(e){console.error('Incomplete review · '+e.message.slice(0,310));process.exitCode=2;}
}

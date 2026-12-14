import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {sha,samples} from '../matrix.mjs';
import {prepare,names,modes} from './stage.mjs';
import {prepareApps,rec} from './apps.mjs';
import {focus} from './focused.mjs';

const check=(ok,what)=>{if(!ok)throw Error(what)};
function unpack(block,stage,count) {
  const lines=block.replaceAll('\r','').trim().split('\n');
  check(lines.shift()==='HUB-START '+stage.token+' '+stage.id&&lines.pop()==='HUB-END '+stage.token,
    'Wrong boot or inputs.');
  check(lines.shift()==='QNX 8.0.0 x86_64'&&lines.length===count,'Missing or wrong-target QNX results.');
  return lines;
}

export function probeRows(block,stage) {
  const lines=unpack(block,stage,stage.order.length);
  return stage.order.map(({rep,variant,mode},i)=>{
    const missing=mode===1,bad=mode>=2,ready=mode===0||!!(variant&1);
    const first=missing?-1:0,before=missing?0:42,oe=missing?2:0,ce=bad?9:0;
    const cleanup=missing?99:bad&&(variant&2)?-4:0;
    const cached=bad&&!ready?1:0,lock=ready?0:16;
    const [retry,value,last,opens]=ready?[0,73,0,2]:[99,0,99,1];
    const line=lines[i];
    check(line===[rep,variant,mode,'READ',first,before,oe,ce,cleanup,cached,lock,retry,value,last,opens,0].join(' '),
      'Changed service observation at '+[rep,variant,mode].join('/'));
    return {rep,variant,mode,first,before,oe,ce,cleanup,cached,lock,retry,value,last,opens,line};
  });
}

export function compareApps(fullBlock,full,shortBlock,short,original) {
  const compact=unpack(shortBlock,short,short.order.length);
  const results=new Map();
  for(const [i,[mask,bin,mode]] of short.order.entries()){
    const key=bin+' '+mode;
    const line=compact[i];
    check(!results.has(key)&&line.startsWith(mask+' '+key+' APP '),'Wrong reduced schedule.');
    results.set(key,line.slice(line.indexOf(' ')+1));
  }
  check(full.builds===44 && full.sets.length===64 && results.size===88&&
    new Set(full.sets.map(s=>s.digest)).size===64,'Incomplete source matrix.');
  const data=unpack(fullBlock,full,896);
  let requests=0,reads=0;
  const table=full.sets.map(({mask,digest,indices})=>{
    const base=original[mask&31];
    if(mask<32)check(digest===base.digest,'Source differs between studies.');
    const rows=indices.map((bin,j)=>{
      const id=samples[j].id,ref=base.rows[j];
      const pair=[0,1].map(mode=>{
        const line=data.shift();
        check(/^\d+ \d+ [01] APP \d+ [1-9]\d{0,6} [09] (?:-4|0) [01] [01] (?:0|16) (?:0|73) (?:0|99) (?:0|99) [01]$/.test(line),
          'Malformed QNX application observation.');
        const [m,b,f,,client,calls,err,status,ret,cached,lock,value,retry,last,exit]=line.split(' ').map(Number);
        check(m===mask&&b===bin&&f===mode&&id===client&&ref.id===id&&calls===ref.calls&&
          err===(mode?9:0)&&ret===exit&&status===(mode?ref.error:ref.normal)&&exit===(mode?ref.failure:ref.clean),
          'Source, service, or exit mismatch at '+line);
        const ready=!mode||!!(mask&32);
        check(ready?(cached===0&&lock===0&&value===73&&retry===0&&last===0):
          (cached===1&&lock===16&&value===0&&retry===99&&last===99),'Contradictory follow-up read at '+line);
        check(mask+' '+results.get(bin+' '+mode)===line,'Reduced run disagrees at '+line);
        requests+=calls;
        if(value===73)reads++;
        return {line,err,status,exit,cached,lock,value,retry,last};
      });
      const [ok,fail]=pair;
      return {id,bin,calls:ref.calls,normal:ok.status,clean:ok.exit,controlRead:ok.value,error:fail.status,
        failure:fail.exit,lock:fail.lock,cached:fail.cached,next:fail.value,raw:pair.map(t=>t.line)};
    });
    return {mask,digest,rows};
  });
  return {table,requests,reads,unique:results.size,total:full.sets.length*14};
}

function verifyBuild(stage,prefix='') {
  check(stage.manifest===rec(prefix+'inputs.sha256'),'QNX input manifest changed.');
  const rows=rec(prefix+'build.sha256').trim().split('\n');
  const targets=['-bus',...Array.from({length:stage.builds??4},(_,i)=>String(i))].map(n=>'src/bin/hub-case'+n);
  targets.push('src/observe.sh','output/ifs.bin','output/disk-qemu.vmdk');
  const builds=new Map();
  for(const row of rows){
    const [digest,file,...rest]=row.split('  ');
    check(/^[0-9a-f]{64}$/.test(digest)&&targets.includes(file)&&!builds.has(file)&&!rest.length,'Invalid build manifest.');
    builds.set(file,digest);
  }
  check(builds.size===targets.length&&builds.get('src/observe.sh')===sha(stage.files['observe.sh']),'Missing artifact or changed observer.');
  return builds;
}
export function restartEvidence(original) {
  const hashes=JSON.parse(rec('records.json'));
  for(const stem of ['','apps','focused'])for(const name of [
    (stem||'guest')+'.txt',...( ['inputs.sha256','build.sha256'].map(f=>(stem?stem+'-':'')+f))])
    check(hashes[name]===sha(rec(name)),'Recording changed: '+name);
  const probe=rec('guest.txt'),apps=rec('apps.txt'),focused=rec('focused.txt');
  const separate=prepare(probe.split(' ')[1]),full=prepareApps(apps.split(' ')[1]),short=focus(full,focused.split(' ')[1]);
  check(new Set([separate.token,full.token,short.token]).size===3,'Duplicate boot identifier.');
  verifyBuild(separate);
  const a=verifyBuild(full,'apps-'),b=verifyBuild(short,'focused-');
  const matching=[...a.keys()].filter(k=>k.startsWith('src/bin/')&&a.get(k)===b.get(k)).length;
  const plans=[full,short].map(({token,id},i)=>({token,id,compact:!!i}));
  return {...compareApps(apps,full,focused,short,original),plans,matching,names,modes,
    probes:probeRows(probe,separate),digests:separate.digests,hashes};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const {recorded}=await import('../selection/verify.mjs');
  const {table}=recorded();
  const result=restartEvidence(table);
  const args=process.argv.slice(2);
  if(args.length){
    if(args.length!==2||!['--probe','--apps','--focused'].includes(args[0]))
      throw Error('Expected --probe, --apps or --focused and a serial log.');
    const lines=readFileSync(args[1],'utf8').replaceAll('\r','').split('\n');
    const markers=lines.map((s,i)=>/^HUB-(?:START|END) /.test(s)?i:-1).filter(i=>i>=0);
    check(markers.length===2,'Expected a single boot.');
    const block=lines.slice(markers[0],markers[1]+1).join('\n'),token=block.split(' ')[1];
    if(args[0]==='--probe')probeRows(block,prepare(token));
    else {
      const f=args[0]==='--focused',apps=f?rec('apps.txt'):block,focused=f?block:rec('focused.txt');
      const full=prepareApps(apps.split(' ')[1]);
      compareApps(apps,full,focused,focus(full,focused.split(' ')[1]),table);
    }
    console.log('Supplied recording agrees with the reference observations.');
  }
  console.log(result.probes.length+' service checks on QNX 8.0.0 x86_64.');
  console.log(result.total+' app runs, '+result.requests+' sample requests and '+result.reads+' successful follow-up reads.');
  console.log(result.unique+' independent reruns cover '+result.total+' outcomes. '+result.matching+' of 45 binary hashes match across builds.');
}

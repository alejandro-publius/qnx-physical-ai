import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {gunzipSync} from 'node:zlib';
import {read,sha,strategies,demand} from './source.mjs';
import {plan,staged,checkBuild,kernel,compiler} from './guest.mjs';
import {lcdStream,expectedWrite} from './stream.mjs';
import {verifySweep} from './compile.mjs';
const names=['policy','injected position','service exit','type','writes attempted','failed write','failed byte',
  'writes accepted','wire checksum','library status','cleanup count','cleanup status','close error','cached handle',
  'mutex','app return','process exit'];
export function serialBlock(log) {
  demand(typeof log==='string'&&log.length<=1048576,'Use one serial recording under 1 MiB.');
  const lines=log.replaceAll('\r','').split('\n');
  const marks=lines.flatMap((s,i)=>/^HUB-(?:START|END)(?: |$)/.test(s)?[i]:[]);
  demand(marks.length===2 && /^HUB-START /.test(lines[marks[0]]) && /^HUB-END /.test(lines[marks[1]]),'Expected a complete guest.');
  return lines.slice(marks[0],marks[1]+1).join('\n')+'\n';
}
export function verifyGuest(text,p,build){
  const evidence=serialBlock(text),lines=evidence.trimEnd().split('\n');
  demand(lines.shift()==='HUB-START '+p.token+' '+p.digest && lines.pop()==='HUB-END '+p.token,'Wrong plan or boot ID.');
  demand(lines.shift()==='QNX 8.0.0 x86_64' && lines.shift()==='KERNEL '+kernel &&
    lines.shift()==='COMPILER '+compiler && lines.shift()==='GUEST cpus='+p.cpu+' parent=10','Target, kernel or toolchain mismatch.');
  demand(lines.length===p.order.length,'Unexpected row count for this CPU profile.');
  const stream=lcdStream(),hashes=checkBuild(p,build);
  const rows=p.order.map(([policy,at,end],i)=>{
    const expected=expectedWrite(stream,policy,at,end);
    const want=[policy,at,end,'LCD',expected.calls,expected.rejected,expected.byte,expected.accepted,
      expected.hash,at?-3:0,1,expected.cleanup,end?9:0,0,0,expected.exit,expected.exit];
    const got=lines[i].split(' ');
    const pos=want.findIndex((v,j)=>String(v)!==got[j]);
    demand(want.join(' ')===lines[i],'Guest row '+(i+1)+' differs in '+(names[pos]??'row format')+' at write '+at+'.');
    return {policy,at,end,line:i+6,raw:lines[i]};
  });
  return {cpu:p.cpu,token:p.token,plan:p.digest,hashes,record:sha(evidence),rows};
}
export function nativeEvidence(){
  const guests=[2,4].map(n=>{
    const stem='evidence/qnx'+n,txt=read(stem+'.txt');
    const p=plan(txt.split(' ')[1],n);
    demand(p.manifest===read(stem+'-inputs.sha256'),'Input manifest changed.');
    return verifyGuest(txt,p,read(stem+'-build.sha256'));
  });
  const [a,b]=guests;
  demand(a.token!==b.token && a.plan!==b.plan,'Duplicate boot.');
  const executables=Object.keys(a.hashes).filter(f=>f.startsWith('src/bin/'));
  demand(executables.length===5 && executables.every(f=>a.hashes[f]===b.hashes[f]),'Executable drift.');
  const other=new Set(b.rows.map(r=>r.raw));
  demand(a.rows.every(r=>other.has(r.raw)),'Repeated rows differ.');
  return guests;
}
export function getHost(){
  return JSON.parse(gunzipSync(readFileSync(new URL('evidence/host.json.gz',import.meta.url)),{maxOutputLength:2000000}));
}
export function compareHost(guests,data){
  const matrix=verifySweep(data),rows=guests.flatMap(g=>g.rows);
  for(const {raw,at,end,policy} of rows){
    const fields=raw.split(' ');
    const rec=matrix[policy][at===0?end:end?at===44?7796:7797:at+1];
    demand([rec.calls,rec.rejected,rec.byte,rec.accepted,rec.hash,rec.cleanupCount,rec.cleanup,rec.exit]
      .every((v,k)=>String(v)===fields[[4,5,6,7,8,10,11,15][k]]),'Host/QNX disagreement at '+at);
  }
  return rows.length;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  if([4,5].includes(process.argv.length) && process.argv[2]==='--guest'){
    const load=f=>readFileSync(resolve(process.argv[3],f),'utf8');
    const p=staged(process.argv[3]);
    demand(p.manifest===load('inputs.sha256'),'Input mismatch.');
    const guest=verifyGuest(load('console.log'),p,load('build.sha256'));
    if(process.argv[4]){
      const packet={schema:'hub.lcd.native/1',job:JSON.parse(load('case.json')),cpu:p.cpu,
        build:load('build.sha256'),serial:serialBlock(load('console.log'))};
      writeFileSync(process.argv[4],JSON.stringify(packet,null,2)+'\n',{flag:'wx',mode:0o600});
    }
    console.log(guest.rows.length+' serial rows match the reference. '+p.cpu+' vCPU.');
  }else if(process.argv.length===2){
    const guests=nativeEvidence();
    console.log(guests.map(g=>g.rows.length+' rows on '+g.cpu+' vCPU').join(', ')+'. Five identical executables.');
    console.log(compareHost(guests,getHost())+' guest rows match host behavior. '+strategies.length+' implementations, 7,794 single-error positions each.');
  }else throw Error('Use node verify.mjs [--guest NEW_RUN_DIRECTORY]');
}

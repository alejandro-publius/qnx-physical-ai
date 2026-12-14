import {readFileSync,writeFileSync,statSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {sha,read} from '../lcd/source.mjs';
import {fixture,seal,own,newJob,stage,boot} from './prepare.mjs';
import {scanBasis} from './scan.mjs';
import {insist} from './protocol.mjs';
import {inspectReceipt,align,compareGuests} from './review.mjs';

export function settings(){
  const {kernel,compiler,basis}=fixture();
  const pins={stock:'40820bacff829027bdfdd5dd5a615252877a8fc9c486be7d078cca51eeae53d5'};
  for(const line of read('evidence/qnx2-build.sha256').split('\n')){
    const match=/^([a-f0-9]{64})  src\/bin\/hub-case-(bus|env|cleanup|deferred|stop)$/.exec(line);
    if(match)pins[match[2]]=match[1];
  }
  insist(Object.keys(pins).length===6,'Reference build incomplete.');
  return {basis,kernel,compiler,pins,scan:scanBasis()};
}
export function wrap(data){return {data,digest:sha(JSON.stringify(data))}}
export function load(path){
  const info=statSync(path);
  insist(info.isFile()&&info.size>0&&info.size<2400000,'Select a record under 2.4 MB.');
  const raw=readFileSync(path);
  return JSON.parse((path.endsWith('.gz')?gunzipSync(raw,{maxOutputLength:2400000}):raw).toString('utf8'));
}
export function save(path,packet){
  writeFileSync(path,JSON.stringify(packet)+'\n',{flag:'wx',mode:0o600});
}
export async function recordGuest(root){
  const job=seal(root);
  const log=readFileSync(join(root,'console.log'),'utf8').replaceAll('\r','').split('\n');
  const start=log.findIndex(line=>line.startsWith('HUB-START '));
  const stop=log.indexOf('HUB-END '+job.id);
  insist(start>=0 && stop>start && log.filter(s=>/^HUB-(START|END) /.test(s)).length===2,'No complete, unique serial block.');
  const packet=wrap({format:'hub.lcd.guest-review/1',job,build:readFileSync(join(root,'build.sha256'),'utf8'),
    serial:log.slice(start,stop+1).join('\n')});
  await inspectReceipt(packet,settings(),sha,job.source);
  return packet;
}
export function repeatJob(program,previous){
  // The first eight hex digits alone select the extra case. Preserve them and
  // rotate the other 96 bits so the two captures have distinct boot IDs.
  return newJob(program,previous.at,previous.cpu,previous.id.slice(0,8)+randomBytes(12).toString('hex'));
}
export async function runGuest(program,out,job){
  const dir=join(out,'guest');
  mkdirSync(out,{mode:0o700});
  stage(dir,program,job);
  boot(dir);
  const packet=await recordGuest(dir);
  insist(JSON.stringify(job)===JSON.stringify(packet.data.job),'Returned a different request.');
  save(join(out,'result.json'),packet);
  return packet;
}
export const examples=['miss','guard','changed','cleanup'];
export const boots={initial:'miss',caught:'miss',repair:'guard',changed:'changed',cleanup:'cleanup',alternate:'guard'};
export async function verifyExamples(){
  const model=settings(),scans={},guests={};
  for(const key of examples){
    const report=load(join(import.meta.dirname,'records',key+'.json.gz'));
    scans[key]=await inspectReceipt(report,model,sha,sha(own('examples/'+key+'.c')));
    insist(scans[key].all,'Missing full scan.');
  }
  const ids=new Set(),builds=new Map();
  for(const [key,sample] of Object.entries(boots)){
    const check=await inspectReceipt(JSON.parse(own('records/'+key+'.json')),model,sha,scans[sample].source);
    insist(!ids.has(check.job.id),'Duplicate guest boot.');
    ids.add(check.job.id);
    const prev=builds.get(check.source);
    insist(!prev||prev===check.ids.candidate,'Different candidate builds.');
    builds.set(check.source,check.ids.candidate);
    insist(align(scans[sample],check).length===0,'Guest differs from host for '+key+'.');
    guests[key]=check;
  }
  insist(guests.caught.job.at===scans.miss.focus,'The QNX retest missed the first failure.');
  return {scans,guests,changes:compareGuests(guests.caught,guests.repair)};
}

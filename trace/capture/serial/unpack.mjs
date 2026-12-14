import {readFileSync,writeFileSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {sha,source} from '../common.mjs';
import assert from 'node:assert/strict';
const base=process.argv[2],read=(f,enc='utf8')=>readFileSync(join(base,f),enc);
const id=read('run-id').trim();
assert.match(id,/^[0-9a-f]{32}$/);
const manifest=read('program.sha256'),hdr=sha(manifest);
assert.equal(read('image.sha256').split('\n')[0],hdr+'  program.sha256');
for(const [i,f] of ['src/transport.c','src/build.sh','src/post_start.custom','src/send-kev.c','bin/probe'].entries()){
  const hash=sha(read(i===4?'probe.elf':f,null));
  assert.equal(manifest.split('\n')[i],hash+'  '+f,f);
  if(i===0)assert.equal(hash,source);
}
assert(statSync(join(base,'serial.log')).size<=12582912);
const lines=read('serial.log').replace(/\r+\n/g,'\n').split('\n');
const prefix='TRACE-'+id+'-';
assert(!lines.includes(prefix+'FAILED'),'Guest capture failed. Inspect serial.log.');
let last=-1;
const ix=['HUB-SERIAL-ONLY-v1','HUB-PROGRAM-'+hdr,...['BEGIN','ROWS','KEV','END'].map(key=>prefix+key)].map(k=>{
 const i=lines.indexOf(k);
 assert(i>last&&i===lines.lastIndexOf(k),'Missing or repeated '+k);last=i;return i
});
assert.deepEqual(lines.slice(ix[2]+1,ix[2]+4),['QNX','8.0.0','x86_64']);
const text=lines.slice(ix[3]+1,ix[4]).join('\n')+'\n';
assert.equal(HubTransport.header(text).nonce,id);
const hex=lines.slice(ix[4]+1,ix[5]);
const trailer=hex.pop(),chunks=[];
let n=0,check=2166136261;
for(const row of hex){
 const m=/^K([0-9a-f]{8}) ((?:[0-9a-f]{2}){1,96})$/.exec(row);
 assert(m&&parseInt(m[1],16)===n,'Unexpected block at byte '+n);
 const part=Buffer.from(m[2],'hex');
 for(const b of part)check=Math.imul(check^b,16777619)>>>0;
 chunks.push(part);n+=part.length;
}
assert(n>0&&n<=4194304);
assert.equal(trailer,'KEND '+n+' '+check.toString(16).padStart(8,'0'));
for(const [f,body] of [['run.txt',text],['private.kev',Buffer.concat(chunks)]]){
 writeFileSync(join(base,f),body,{flag:'wx',mode:0o600});
}
console.log(n+' kernel trace bytes with matching transfer checksum.');

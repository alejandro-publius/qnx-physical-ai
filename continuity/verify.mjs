import {realpathSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {readFileSync,statSync} from 'node:fs';
import {sha,load,plan} from './stage.mjs';
import {must,readGuest} from './review.mjs';
const recordings=[
  ['native',42,false,'1b0a407f05ff8ede0bee665ae172b89d9da3a0f65455682ac3811197ba6a28d2','8e7e6c98416e4c3c1bc203b6ea3513d9ac1a50ba3e69d3391187ad1c1fd6f52a'],
  ['reverse',137,true,'59f8b742269db74749878ce284d85def73281bd3f54cbd6686f46373866f8e2e','8224cce326a1edd8009e4cac6d26ff1557e0d34965c81536b41bc70085326a7f']
];
export function evidence(){
 const boots=recordings.map(([name,key,reverse,hash,script])=>{
   const raw=load(name+'.txt'),p=plan(key,reverse,raw.split(' ')[1]);
   must(hash===sha(raw)&&script===sha(p.files['observe.sh']),'Recording or staged observer changed');
   const manifest=load(name+'.sha256').trim().split('\n');
   must(manifest.length===2&&manifest[1]===script+'  src/observe.sh'&&/^[0-9a-f]{64}  src\/bin\/hub-case-recovery$/.test(manifest[0]),'Wrong build manifest');
   const result=readGuest(raw,[p]);
   const pids=result.rows.flatMap(row=>row.turns.map(t=>t.pid));
   must(new Set(pids).size===pids.length,'Repeated worker PID in the included run');
   return {...result,hash,binary:manifest[0].split(' ')[0],workers:pids.length};
 });
 const [a,b]=boots;
 must(a.token!==b.token&&a.binary===b.binary,'Unexpected boot or binary');
 const norm=row=>JSON.stringify([row.mode,row.path,row.final,row.turns.map(({pid,...ob})=>ob)]);
 must(a.rows.every((r,i)=>norm(r)===norm(b.rows[b.rows.length-1-i])),'Reverse boot differs');
 return boots;
}
if(process.argv[1]&&realpathSync(process.argv[1])===fileURLToPath(import.meta.url)){
 const boots=evidence();
 console.log('QNX OS 8.0.0 x86_64. Two boots agree on all 255 trials and '+boots[0].workers+' worker exchanges per boot.');
 console.table(boots[0].stats);
 if(process.argv[2]){
   must(statSync(process.argv[2]).size<=120000,'Only a single guest report is accepted.');
   const result=readGuest(readFileSync(process.argv[2],'utf8'),boots);
   console.log(result.rows.length+' cases verified. '+(boots.some(b=>b.token===result.token)?'Included boot ID.':'Different boot ID.'));
 }
}

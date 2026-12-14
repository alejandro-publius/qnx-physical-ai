import {read,check,sha} from '../capture/common.mjs';
import {recordings} from '../scripts/evidence.mjs';
import {strict as assert} from 'node:assert';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {readFileSync} from 'node:fs';
const root=fileURLToPath(new URL('../',import.meta.url));
const fromCLI=s=>execFileSync(process.execPath,[root+'lab/hub-priority.mjs',...s],{encoding:'utf8'});
const cli=read('lab/hub-priority.mjs');
const {matrix}=Function(cli.slice(cli.indexOf('function pulseLab()'),cli.indexOf('function runCLI('))+
 '\nconst e=pulseLab();return testLab(e,pulseReport(e),enumerateFive,explore)')();
const {guests,traces}=await recordings(matrix);
assert.equal(fromCLI(['emit']),read('lab/priority.c'));
for (const [i,g] of guests.entries()){
 const dir='evidence/guest-'+(i+1)+'/';
 for(const rec of read(dir+'verified.sha256').trimEnd().split('\n')){
   const [hash,name]=rec.split('  ');
   assert.match(name,/^(?:src\/)?[A-Za-z0-9._-]+$/);
   assert.equal(sha(readFileSync(root+dir+name)),hash,'Digest mismatch for '+name);
 }
 assert(fromCLI(['verify',root+dir+'qnx-all.txt']).includes('"summaries":96'));
 const rows=g.raw.split('\n');
 const fields=rows.filter(x=>x.startsWith('K 12211 ')).map(s=>s.split(' '));
 for(const rule of ['cycle','receive','check']){
   const at=n=>fields.find(f=>f[2]===rule&&Number(f[3])===n);
   assert.equal(at(15).slice(4).join(' '),rule==='check'?'1 5 1 0 1 0 0':'1 5 1 0 0 0 1');
   assert.equal(at(19).slice(-2).join(' '),'1 1');
 }
 console.log('PASS  QNX 8.0.0 x86_64 guest · '+g.receipt.vcpus+' vCPU · 640,512 cases per policy · 60 decisions · 96 matching summaries.');
}
let rejected=0;
for (const pack of traces){
 const result=await check(pack);
 const lines=pack.events.split('\n');
 assert.equal(lines.length,361);
 const reject=async events=>{await assert.rejects(()=>check({...pack,events,filtered:sha(events)}));rejected++};
 for(let i=0;i<lines.length;i++){
   const clone=lines.slice();
   if(lines[i].includes('USREVENT')){
     assert.match(lines[i],/d5:0x/);
     clone[i]=lines[i].replace(/d0:0x[0-9a-f]{8}/,word=>word.slice(0,-1)+(word.endsWith('0')?'1':'0'));
   }else{
     clone[i]=lines[i].replace(/(SND|REC)_PULSE/,op=>op==='SND_PULSE'?'REC_PULSE':'SND_PULSE');
   }
   assert.notEqual(clone[i],lines[i]);
   await reject(clone.join('\n'));
 }
 for(const row of result.rows){
   const f=row.line.split(' ');if(row.op==='K')f[12]=String(1-row.observed);else f[5]=String(1+row.id%5);
   const raw=pack.raw.replace(row.line,f.join(' '));
   await assert.rejects(()=>check({...pack,raw,stdout:sha(raw)}));
   rejected++;
 }
 const stale=result.rows.find(x=>x.sample===1&&x.policy===0&&x.step===15);
 const fixed=result.rows.find(x=>x.sample===1&&x.policy===2&&x.step===15);
 const genuine=result.rows.find(x=>x.sample===1&&x.policy===2&&x.step===19);
 assert.deepEqual([stale.observed,fixed.observed,genuine.observed],[1,0,1]);
 assert.equal(result.rows.filter(t=>t.sample===1&&t.policy===0&&t.op==='D').map(t=>t.id).join(''),'23145');
 console.log('PASS  QNX 8 trace '+pack.id.slice(0,12)+' · 240 application rows · 241 markers · 60 sends · 60 receives.');
}
assert.equal(rejected,1202);
console.log('PASS  Rejected '+rejected+' changed application rows, kernel operations and marker payloads with recomputed digests.');
console.log('Recorded QEMU runs only. No board, new boot or hardware timing claim.');

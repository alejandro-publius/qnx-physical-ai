import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdtempSync,mkdirSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {recoveryBundle} from '../lib/continuity.mjs';
import {readGuest,checkReport,paths} from '../continuity/review.mjs';
import {load} from '../continuity/stage.mjs';

const {model,kit}=recoveryBundle();
const boots=model.logs.map(r=>readGuest(r,model.pinned));
test('two real queue recordings exhaust all prefix lengths through three exits',()=>{
 const patterns=new Set();
 function visit(s){patterns.add(s+'C');if(s.length<3)for(const c of 'ITQR')visit(s+c)}
 visit('');
 assert.equal(patterns.size,85);assert.deepEqual(new Set(paths),patterns);
 assert.notEqual(boots[0].token,boots[1].token);
 for(const b of boots){
   assert.equal(b.rows.length,255);
   assert.deepEqual(b.stats.map(x=>[x.missing,x.duplicates,x.bad,x.first]),[[42,0,42,'IC'],[0,35,35,'QC'],[0,0,0,null]]);
   for(const row of b.rows){
     assert.equal(row.turns.at(-2).reply,2);
     assert.equal(row.turns.at(-1).reply,0);
     assert.deepEqual(row.final,[1,row.jobs,0,1]);
     if(row.mode===2)assert.equal(row.jobs,1);
   }
   const sel=mode=>b.rows.find(x=>x.mode===mode&&x.path==='TQC');
   assert.deepEqual([0,1,2].map(m=>sel(m).jobs),[0,2,1]);
   for(const m of [0,1,2])assert.deepEqual(sel(m).turns.slice(0,2).map(x=>[x.reply,x.err]),[[-1,3],[-1,3]]);
   assert.equal(sel(2).turns[0].tail,7);
   assert.equal(sel(2).turns[1].tail,0);
 }
});
test('reject a truncated record, false target, invalid controls, swapped plan or impossible reply',()=>{
 const s=model.logs[0],lines=s.trim().split('\n');
 const changed=[s.replace('x86_64','aarch64'),s.replace('qnx-msgsend','host-pipe'),s.replace(/,61,-1,3,0,7,/,',61,-1,3,0,0,'),
  s.replace('1,1,0,1\n','1,1,0,0\n'),s.replace('1,1,0,1\n','1,1,1,1\n'),s.replace('1,1,0,1\n','0,1,0,1\n'),s.replace(',-1,3,',',1,3,'),
  s.replace(model.pinned[0].digest,model.pinned[1].digest),s.replace('HUB-END ','HUB-END x'),s.replace(lines[4],lines[5]),s.slice(0,-90)];
 for(const v of changed){assert.notEqual(s,v);assert.throws(()=>readGuest(v,model.pinned))}
});
test('the exact downloadable kit runs both controls, an edit and the shortest failure',t=>{
 const root=mkdtempSync(join(tmpdir(),'hub-kit-'));
 t.after(()=>rmSync(root,{recursive:true,force:true}));
 writeFileSync(join(root,'kit.zip'),kit);
 execFileSync('unzip',['-q','kit.zip'],{cwd:root});
 const node=(dir,script,...args)=>spawnSync(process.execPath,[join(root,script),...args],{cwd:join(root,dir),encoding:'utf8',timeout:90000});
 const ok=(r,rc=0)=>assert.equal(r.status,rc,r.stderr+' '+r.stdout);
 ok(node('.','verify.mjs'));
 ok(node('.','stage.mjs','staged','42'));
 const observe=readFileSync(join(root,'staged/src/observe.sh'),'utf8');
 assert.match(observe,new RegExp(model.pinned[0].digest));
 ok(node('.','check.mjs','--id','752'));
 ok(node('.','check.mjs','--verify','recovery.json'));
 ok(node('.','check.mjs'),2);
 const data=JSON.parse(readFileSync(join(root,'recovery.json'),'utf8'));
 assert.equal(checkReport(data,model.pins).stats[2].bad,0);
 for(const edit of [r=>r.raw=r.raw.slice(0,-200),r=>r.extra=true,r=>r.contract='0'.repeat(64),r=>r.platform='qnx',r=>r.only='Z',r=>r.key=99]){
   const v=structuredClone(data);edit(v);assert.throws(()=>checkReport(v,model.pins));
 }
 for(const [header,count,first] of [['early.h',42,'IC'],['late.h',35,'QC']]){
  const dir=join(root,header+'.run');mkdirSync(dir);mkdirSync(join(dir,'short'));
  const args=['--candidate',join(root,header)];
  ok(node(dir.slice(root.length+1),'check.mjs',...args),1);
  const report=JSON.parse(readFileSync(join(dir,'recovery.json'),'utf8'));
  const review=checkReport(report,model.pins);
  assert.equal(review.custom,true);assert.equal(review.stats[2].first,first);
  assert.equal(review.stats[2].bad,count);
  assert.match(readFileSync(join(dir,'recovery.xml'),'utf8'),new RegExp('tests="85" failures="'+count+'"'));
  ok(node(header+'.run/short','check.mjs',...args,'--case',first),1);
  ok(node(header+'.run/short','check.mjs','--verify','recovery.json'),1);
  assert.equal(checkReport(JSON.parse(readFileSync(join(dir,'short/recovery.json'),'utf8')),model.pins).stats[2].bad,1);
 }
 assert.equal(readFileSync(join(root,'candidate.h'),'utf8'),load('candidate.h'));
});

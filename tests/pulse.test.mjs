import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {mkdtempSync,writeFileSync,rmSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {solve,replay,inspectReceipt} from '../web/pulse/model.mjs';
import {pulseKit,selection} from '../lib/pulse.mjs';
import {compareCapture} from '../web/pulse/evidence.mjs';
function workspace(t,pick){
  const cwd=mkdtempSync(join(tmpdir(),'pulse-kit-'));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  writeFileSync(join(cwd,'kit.zip'),pulseKit(pick));
  execFileSync('unzip',['-q','kit.zip'],{cwd});
  execFileSync('cc',['-std=c11','-Wall','-Wextra','-Werror','-O2','pulse.c','-o','pulse'],{cwd});
  return cwd;
}
test('independent C sweep checks all pool sizes through six requests',t=>{
  const cwd=workspace(t);
  for(let n=2;n<=6;n++)for(let s=1;s<=n;s++){
    const model=solve(n,s);
    const input=execFileSync('./pulse',['--sweep',String(n),String(s)],{cwd,timeout:8000});
    assert.deepEqual(JSON.parse(input),{orders:Number(model.total),failures:model.fails.map(Number)});
    assert.equal(model.fails[3],0n);
    assert.equal(model.fails[2]===0n,s===n);
  }
});
test('exact order indexing, witness selection and large integer precision',()=>{
  assert.deepEqual(solve(2,2).pass,[13n,4n,22n,22n]);
  assert.deepEqual(solve(3,2).pass,[69n,24n,186n,211n]);
  for(let n=2;n<=4;n++){
    const m=solve(n,2), fail=[0n,0n,0n,0n];
    for(let i=1n;i<=m.total;i++){
      const trace=m.select(i);
      assert.equal(m.rank(trace),i);
      const {frames}=replay(trace,2);
      for(let p=0;p<4;p++)if(frames.some(f=>f.votes&&f.votes[p]!==f.expected)){
        assert.equal(m.select(++fail[p],p),trace);
      }
    }
    assert.deepEqual(fail,m.fails);
  }
  const large=solve(16,2);
  assert.equal(large.total,91383942213277530n);
  for(const i of [1n,large.total-1n,large.total])assert.equal(large.rank(large.select(i)),i);
  assert.equal(large.fails[3],0n);
  assert.throws(()=>large.select(1n,3));
  assert.throws(()=>large.rank('R'.repeat(64)));
  assert.throws(()=>solve(17,2));
});
test('two indistinguishable slot states require opposite decisions',()=>{
  const stale=replay(selection.trace,2).frames[6], current=replay('PRRPPPRRPPRR',2).frames[2];
  assert.deepEqual(stale.votes.slice(0,3),current.votes.slice(0,3));
  assert.equal(stale.votes[3],false);
  assert.equal(current.votes[3],true);
  assert.equal(stale.expected,false);
  assert.equal(current.expected,true);
});
test('exported workspace detects the wrong check, verifies the fix and rejects tampered receipts',t=>{
  const cwd=workspace(t);
  const run=(args)=>spawnSync(process.execPath,['verify.mjs',...args],{cwd,encoding:'utf8',timeout:10000});
  const original=run([]);
  assert.equal(original.status,1,original.stderr);
  assert.match(original.stdout,/Step 7 pulse 1 active 3 alert WRONG/);
  assert.equal(run(['3']).status,0);
  const receipt=JSON.parse(execFileSync('./pulse',[],{cwd}));
  assert.equal(inspectReceipt(receipt).order,3n);
  writeFileSync(join(cwd,'result.json'),JSON.stringify(receipt));
  assert.equal(run(['--receipt','result.json','3']).status,0);
  receipt.checks[0][6]=1;
  assert.throws(()=>inspectReceipt(receipt),/check 1/);
  writeFileSync(join(cwd,'result.json'),JSON.stringify(receipt));
  assert.equal(run(['--receipt','result.json','3']).status,2);
  assert.equal(spawnSync('./pulse',['RRRRPPPP','2'],{cwd}).status,2);
  assert.match(readFileSync(join(cwd,'.vscode/launch.json'),'utf8'),/inspect.mjs/);
  assert.throws(()=>compareCapture('RACE1 HOST 0 0 0 0\nRESULT 22 0'));
});
test('host C replay agrees at each of the 44 checks in the shared two-request problem',t=>{
  const cwd=workspace(t), m=solve(2,2);
  for(let i=1n;i<=m.total;i++){
    const data=JSON.parse(execFileSync('./pulse',[m.select(i),'2'],{cwd}));
    assert.equal(inspectReceipt(data).order,i);
  }
});

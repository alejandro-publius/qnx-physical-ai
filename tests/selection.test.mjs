import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {writeFileSync,readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {recorded,compare} from '../twins/bench/i2c/selection/verify.mjs';
import {prepare} from '../twins/bench/i2c/selection/stage.mjs';
import {local,withTree,patchFor} from '../twins/bench/i2c/selection/plan.mjs';
import {choose,covered,population,summarizeRun} from '../twins/bench/i2c/selection/solve.mjs';
import {selectionData} from '../lib/selection.mjs';
import {appendSelection} from '../web/append.mjs';
import {contract} from '../twins/bench/i2c/keep.mjs';
import {reviewReturn} from '../twins/bench/i2c/review-return.mjs';

const result=recorded(),table=result.table;
const host=JSON.parse(local('host.json'));
test('the device and client agree on all 448 guest runs and both independent host modes',()=>{
  assert.equal(result.builds,22);
  assert.equal(result.transfers,500544);
  assert.equal(new Set(table.map(s=>s.digest)).size,32);
  assert.equal(table.reduce((n,t)=>n+t.rows.length*2,0),448);
  assert.deepEqual([0,1,31].map(i=>covered(table[i].rows)),[0,7,127]);
  for(const rev of table) for(const r of rev.rows) {
    assert.equal(r.clean,0);assert.equal(r.normal,0);
    assert.equal(r.error,rev.mask&1?-4:0);
  }
});
test('every app selection has a unique minimum, and removing an edit breaks at least one selected app',()=>{
  const seen=new Set();
  for(let n=1;n<=127;n++){
    const {best,ties,losses}=choose(table,n);
    const expected=1|((n&120)>>2);
    assert.equal(best.mask,expected);assert.equal(ties,1);
    assert.equal(losses.length,population(best.mask));
    for(const row of table){
      // Independent oracle. Smaller candidates must leave a selected exit at zero.
      if(population(row.mask)<population(best.mask))assert.ok(row.rows.some((r,i)=>(n&(1<<i))&&r.failure===0));
    }
    for(const {bit,mask,lost} of losses){
      assert.equal(mask,best.mask^bit);
      assert.equal(lost,bit===1?n:bit<<2);
    }
    seen.add(best.mask);
  }
  assert.equal(seen.size,16);
  for(const bad of [0,1.5,128,-1,null,'7'])assert.throws(()=>choose(table,bad));
  const changed=structuredClone(table);
  changed[1].rows[0].clean=1;
  assert.notEqual(choose(changed,1).best.mask,1);
  for(const t of changed)t.rows[0].failure=0;
  assert.throws(()=>choose(changed,1),/No tested/);
});
test('reject missing, reordered and contradictory native observations and mismatched sources',()=>{
  const log=local('guest.txt'),token=result.token;
  const stage={token,...prepare(token)};
  const lines=log.trim().split('\n');
  for(const modified of [log.replace(lines[2],''),log.replace(lines[2],lines[3]),
    log.replace('ROW 2 7794 7794','ROW 2 7794 7793'),log.replace('QNX 8.0.0','QNX 7.1.0'),
    log.replace(lines.at(-1),'HUB-END bad'),log.replace('ROW 1 1 1 1 -4 1 1','ROW 1 1 1 1 -4 1 0')]){
    assert.throws(()=>compare(modified,host,stage));
  }
  const wrong=structuredClone(host);wrong.runs[13].source=wrong.runs[12].source;
  assert.throws(()=>compare(log,wrong,stage),/source/);
});
test('a later checkout can fail, pass, or remain unmeasured on QNX without inheriting an earlier result',()=>{
  const c=contract(),p={format:'hub-i2c/1',kind:'checkout',target:host.host,contract:c,runs:[structuredClone(host.runs[1])]};
  const evaluate=n=>summarizeRun(p,c,reviewReturn,table,n);
  assert.equal(evaluate(7).pass,true);assert.equal(evaluate(71).missed,2);
  p.runs[0].source='0'.repeat(64);
  assert.equal(evaluate(7).mask,null);assert.equal(evaluate(7).different,null);
  p.runs[0].observations[0][7]=1;
  assert.equal(evaluate(7).dirty,1);assert.equal(evaluate(7).pass,false);
  p.runs[0].observations.pop();assert.throws(()=>evaluate(7));
});
test('a selective ZIP runs independently and catches an unchanged caller on the unpatched base',{timeout:120000},async t=>{
  const cwd=mkdtempSync(join(tmpdir(),'hub-choice-'));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  const {kit,model}=selectionData();
  const best=choose(model.table,71).best;
  const req={format:'hub-selection/1',mask:best.mask,digest:best.digest,wanted:71,apps:[1,5,6,8]};
  const body=appendSelection(kit,req,patchFor(req.mask));
  writeFileSync(join(cwd,'test.zip'),new Uint8Array(await body.arrayBuffer()));
  execFileSync('unzip',['-q','test.zip'],{cwd});
  const run=(args=[])=>spawnSync(process.execPath,['selection/check.mjs',...args],{cwd,timeout:45000,encoding:'utf8'});
  const first=run();assert.equal(first.status,0,first.stderr);
  assert.match(first.stdout,/16 host observations/);
  assert.equal(run(['--verify','review.json']).status,0);
  const path=join(cwd,'review.json'),old=readFileSync(path);
  assert.equal(run().status,2);assert.deepEqual(readFileSync(path),old);
  rmSync(path);
  const miss=withTree(0,dir=>run(['--check',dir]));
  assert.equal(miss.status,1,miss.stderr);assert.match(miss.stdout,/8 missed/);
  writeFileSync(join(cwd,'change.patch'),patchFor(1));
  assert.equal(run(['--verify','review.json']).status,2);
});

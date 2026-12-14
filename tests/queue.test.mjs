import test from 'node:test';
import assert from 'node:assert/strict';
import {tmpdir} from 'node:os';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {execFileSync,spawnSync} from 'node:child_process';
import {queueBundle} from '../lib/queue.mjs';
import {makePlan} from '../twins/bench/i2c/queue/stage.mjs';
import {schedules,queueStats,checkQueueLog,validateQueueReturn} from '../twins/bench/i2c/queue/judge.mjs';
import {reviewGate} from '../twins/bench/i2c/queue/gate-model.mjs';

const {model:{boots,source,gate},kit}=queueBundle();
test('queue fixture exhausts the binary stop points for three attempts',()=>{
  function tree(prefix=''){
    if(prefix.length===3)return [prefix];
    return [prefix.padEnd(3,'C'),...tree(prefix+'A'),...tree(prefix+'B')];
  }
  assert.deepEqual([...tree()].sort(),[...schedules].sort());
  assert.notEqual(boots[0].token,boots[1].token);
  assert.notEqual(boots[0].id,boots[1].id);
  assert.deepEqual(boots[0].builds,boots[1].builds);
  assert.deepEqual(boots[0].plan.order,[...boots[1].plan.order].reverse());
  for(const boot of boots){
    assert.equal(boot.rows.length,75);
    assert.equal(new Set(boot.rows.map(x=>x.policy+x.path)).size,75);
    assert.deepEqual([0,1,2,3,4].map(p=>queueStats(boot.rows,p).dupes),[0,8,8,0,8]);
    assert.deepEqual(queueStats(boot.rows,3),{confirmed:7,dupes:0,missed:1,unsure:8});
    assert.ok(boot.rows.every(r=>r.counts[4]===r.queued+1));
  }
});
test('indistinguishable write failures, different jobs and no success inferred from silence',()=>{
  for(const {rows} of boots){
    const row=(policy,path)=>rows.find(r=>r.path===path&&r.policy===policy);
    for(const p of [0,1,2,3,4]){
      assert.deepEqual(row(p,'BCC').attempts[0],row(p,'ACC').attempts[0]);
      assert.deepEqual(row(p,'BCC').attempts[0].slice(1),[3,-3,-4]);
    }
    assert.deepEqual([0,1,2,3,4].map(p=>[row(p,'BCC').queued,row(p,'ACC').queued]),[[0,1],[1,2],[1,2],[1,1],[1,2]]);
    assert.deepEqual(row(3,'BBB').attempts,row(3,'AAA').attempts);
    assert.deepEqual([row(3,'BBB').queued,row(3,'AAA').queued],[0,1]);
    assert.ok(!row(3,'AAA').ack);
    assert.equal(row(1,'AAA').queued,3);
    assert.equal(row(3,'AAA').ignored,2);
  }
});
test('boot records bind source and schedule, target, control and every observed row',()=>{
  const [{raw,plan}]=boots;
  assert.equal(checkQueueLog(raw.replaceAll(plan.token,'9'.repeat(32)),plan).known,false);
  assert.equal(checkQueueLog(raw.replaceAll('\n','\r\n'),plan).rows.length,75);
  for(const bad of [raw+raw,raw.replace('x86_64','aarch64'),raw.replace('3,-3,-4','3,0,-4'),
    raw.replace('1 1 0 0 2','1 1 0 0 1'),raw.replace(/JOB [^\n]*\n/,''),raw.replace(plan.id,'0'.repeat(64)),
    raw.replace('HUB-END','CUT'),boots[1].raw,'0'.repeat(140000)])assert.throws(()=>checkQueueLog(bad,plan));
  assert.throws(()=>makePlan(plan.token,255));
});
test('offline export builds two versions and stages exact QNX inputs from a clean directory',{timeout:90000},t=>{
  const dir=mkdtempSync(join(tmpdir(),'hub-ticket-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  writeFileSync(join(dir,'kit.zip'),kit);execFileSync('unzip',['-q','kit.zip'],{cwd:dir});
  const node=(cwd,name,...args)=>spawnSync(process.execPath,[join(dir,name),...args],{cwd,encoding:'utf8',timeout:30000});
  const get=path=>readFileSync(join(dir,path),'utf8');
  const ok=r=>assert.equal(r.status,0,r.stderr+r.stdout);
  ok(node(dir,'prepare.mjs','build'));
  const expected=makePlan(get('build/boot-id').trim(),42);
  assert.equal(expected.manifest,get('build/inputs.sha256'));
  for(const [k,v] of Object.entries(expected.files))assert.equal(get('build/src/'+k),v);
  ok(node(dir,'check.mjs','--id','137'));
  ok(node(dir,'check.mjs','--verify','review.json'));
  const report=JSON.parse(get('review.json'));
  assert.equal(validateQueueReturn(report,source).key,137);
  for(const alter of [x=>x.results.reverse(),x=>x.results[0].samples.pop(),x=>x.source='f'.repeat(64),
    x=>x.results[1].samples[2][5]++,x=>x.platform='qnx',x=>x.extra=1]){
    const tmp=structuredClone(report);alter(tmp);assert.throws(()=>validateQueueReturn(tmp,source));
  }
  const good=join(dir,'good'),bad=join(dir,'bad');
  mkdirSync(good);mkdirSync(bad);
  ok(node(good,'gate.mjs'));
  const returned=JSON.parse(get('good/review-gate.json'));
  assert.equal(reviewGate(returned,gate,schedules).failing,0);
  assert.throws(()=>reviewGate({...returned,observed:returned.observed.slice(7)},gate,schedules));
  assert.throws(()=>reviewGate({...returned,contract:'x'},gate,schedules));
  assert.throws(()=>reviewGate({...returned,observed:'0'.repeat(25200)},gate,schedules));
  writeFileSync(join(bad,'candidate.h'),get('policy.h').replace('policy == REKEY ?','(policy == REKEY || policy == KEEP) ?'));
  const r=node(bad,'gate.mjs','candidate.h');
  assert.equal(r.status,1,r.stderr);
  const fail=reviewGate(JSON.parse(get('bad/review-gate.json')),gate,schedules);
  assert.equal(fail.known,false);assert.equal(fail.failing,1920);
  assert.deepEqual([fail.first.path,fail.first.key,fail.first.queued],['ACC',1,2]);
  assert.equal(node(good,'gate.mjs','--verify',join(bad,'review-gate.json')).status,1);
  assert.equal(node(good,'gate.mjs').status,2);
});

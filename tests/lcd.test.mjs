import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {evidence} from '../lcd/evidence.mjs';
import {source,read,sha} from '../lcd/source.mjs';
import {plan,requestedPlan,cases} from '../lcd/guest.mjs';
import {runGate,contract} from '../lcd/run.mjs';
import {lcdStream} from '../lcd/stream.mjs';
import {lcdJob,inspectGate,readNative} from '../lcd/check.mjs';
import {verifyGuest} from '../lcd/verify.mjs';
import {fullSweep} from '../lcd/compile.mjs';
const all=evidence(),stream=lcdStream(),key=contract(),job=lcdJob(key,44,'a'.repeat(32));
const one=read('evidence/qnx2.txt'),build=read('evidence/qnx2-build.sha256');
const base=plan(all.guests[0].token,2);

test('every native log agrees with a distinct build input and the application-level sweep',()=>{
  assert.equal(sha(read('evidence.sha256')),'46ce8e9294eaa83f24425167edf1bc4783c6e2022686d7d3baf2c03c7959d23e');
  assert.equal(all.count,23394);assert.equal(all.services,168);
  assert.deepEqual(all.guests.map(g=>g.rows.length),[72,96]);
  assert.equal(new Set(all.guests.flatMap(g=>g.rows.filter(t=>t.at&&!t.end).map(t=>t.at))).size,28);
  assert.equal(new Set([...all.guests.map(g=>g.token),all.bulk]).size,3);
  assert.equal(read('evidence/arm.sha256').trimEnd().split('\n').length,3);
  assert.equal(read('sources/lcd-1602.c'),readFileSync(new URL('../twins/bench/i2c/sources/program2.c',import.meta.url),'utf8'));
});
test('the independent decoder maps the failure to the enable strobe of H and the exclamation point',()=>{
  assert.equal(stream.writes.length,7794);
  assert.equal(stream.frames.length,1299);
  assert.deepEqual(stream.writes.slice(42,48),[0x49,0x4D,0x49,0x89,0x8D,0x89]);
  assert.equal(stream.frames[7].code,72);assert.equal(stream.frames[32].code,33);
  assert.equal(stream.writes[193],0x2d);
  assert.equal(stream.prefix[44],'bc27cf8b');assert.equal(stream.prefix.at(-1),'cc475495');
});
test('fresh C build reproduces 23,394 rows byte for byte',()=>{
  assert.deepEqual(fullSweep(),all.host);
});
test('one modified field in any of 72 two-CPU service rows is rejected',()=>{
  const rows=one.trimEnd().split('\n');
  for(let i=5;i<77;i++){
    const line=rows[i],words=line.split(' ');
    words[4]=String(Number(words[4])+1);rows[i]=words.join(' ');
    assert.throws(()=>verifyGuest(rows.join('\n'),base,build),/writes attempted/);
    rows[i]=line;
  }
  assert.throws(()=>verifyGuest(one.replace('12.2.0','11.0.0'),base,build),/toolchain/);
  assert.throws(()=>verifyGuest(one+one,base,build),/complete guest/);
  assert.throws(()=>verifyGuest(one,base,build.replace('src/bin/hub-case-env','other')),/artifact/);
});
test('at write 44 the two reporting fixes agree on exit but only one is acceptable',()=>{
  const fixed=runGate(job,source('stop').program),late=runGate(job,source('deferred').program);
  const good=inspectGate(fixed,key,job),bad=inspectGate(late,key,job);
  assert.equal(good.passed,4);assert.equal(bad.passed,2);
  assert.deepEqual(good.rows.map(r=>r.actual.exit),bad.rows.map(r=>r.actual.exit));
  assert.equal(bad.rows[1].actual.calls-good.rows[1].actual.calls,7750);
  assert.match(bad.first,/attempt count/);
  const final=lcdJob(key,7794,'e'.repeat(32));
  assert.equal(inspectGate(runGate(final,source('deferred').program),key).passed,4);
  assert.throws(()=>inspectGate(fixed,key,final),/another request/);
  assert.throws(()=>inspectGate({...fixed,passed:4},key),/four-case/);
  assert.throws(()=>inspectGate({...fixed,rows:fixed.rows.toReversed()},key),/scenario/);
  assert.throws(()=>inspectGate({...fixed,rows:fixed.rows.map(x=>x.replace('44 0 44 44','44 0 44 42'))},key),/counters/);
});
test('fresh custom faults reject premature success, skipped cleanup and different data',()=>{
  const good=source('stop').program;
  for(const [bad,reason] of [
    [good.replace('return render_status != 0 || cleanup_status != 0;', 'return 1;'),/application return/],
    [good.replace('int cleanup_status = smbus_cleanup(BUS);','int cleanup_status = 0;'),/cleanup count/],
    [good.replace('Hello, world!','Hallo, world!'),/write stream/],
  ]){
    assert.notEqual(bad,good);
    const r=inspectGate(runGate(job,bad),key);
    assert.match(r.first,reason);
  }
});
test('an unrecorded position gets a new schedule and plan and requires matching proof',async()=>{
  assert(!cases(4).some(x=>x[1]===194));
  const recorded=JSON.parse(read('examples/write194.json'));
  const request=recorded.job;
  const p=requestedPlan(request,2);
  assert.notEqual(p.digest,base.digest);
  assert.equal(p.order.length,12);
  assert.equal(p.order.filter(x=>x[1]===194).length,6);
  assert.match(p.files['observe.sh'],/take stop 194 1/);
  assert.throws(()=>requestedPlan({...request,at:7795},2),/position/);
  assert.throws(()=>requestedPlan({...request,contract:'wrong'},2),/matching/);
  const model={kernel:'2026/10/30-09:10:05EDT',compiler:'qcc -Vgcc_ntox86_64 GCC 12.2.0',contract:key,guests:[{...all.guests[0],observer:base.files['observe.sh']}]};
  const confirmed=await readNative(recorded,model,request,sha);
  assert.equal(confirmed.rows.length,12);
  assert.equal(confirmed.at,194);
  assert.match(confirmed.rows[5].raw,/stop 194 0 LCD 194 194 45 193/);
  const old={...recorded,build};
  await assert.rejects(async()=>readNative({...recorded,serial:recorded.serial.replace('stop 194 0 LCD 194','stop 194 0 LCD 195')},model,request,sha),/Row 6 differs in attempt count/);
  await assert.rejects(async()=>readNative(recorded,model,job,sha),/another request/);
  await assert.rejects(async()=>readNative(old,model,request,sha),/Observer/);
  await assert.rejects(async()=>readNative({...old,build:build.replace(/^[0-9a-f]{64}/,'0'.repeat(64))},model,request,sha),/executable/);
});
test('the local server can still serve the self-contained reviewer within its original limit',()=>{
  assert(readFileSync(new URL('../QNX-Hub-Review.html',import.meta.url)).length<3*1024*1024);
});

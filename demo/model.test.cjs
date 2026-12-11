'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const M=require('./model.js');
const pairs=events=>M.run(events).slice(1).map(s=>[s.baseline,s.checked]);
test('an explicit missing tick holds without inventing clearance',()=>{
 const s=M.run(M.SCENE);
 assert.deepEqual(s.slice(1,6).map(x=>x.checked),[false,true,true,false,false]);
 assert.deepEqual(s.slice(4,7).map(x=>x.baseline),[false,true,false]);
 assert.equal(s[4].bSteps,s[3].bSteps);
 assert.equal(s[4].aSteps,s[3].aSteps);
 assert.equal(s[5].aSteps,s[4].aSteps+1);
 assert.equal(s[5].bSteps,s[4].bSteps);
});
test('a restart rejects the retired epoch, waits for exactly two fresh samples',()=>{
 const states=M.run(M.SCENE);
 assert.deepEqual(states.slice(6,10).map(s=>s.reason),['restart','oldEpoch','one','ready']);
 assert.deepEqual(states.slice(6,10).map(s=>s.checked),[false,false,false,true]);
});
test('a close observation breaks a ready streak and the recovery is live',()=>{
 assert.deepEqual(M.run(M.SCENE).slice(10,13).map(s=>[s.checked,s.streak]),
  [[false,0],[false,1],[true,2]]);
});
test('duplicate and stale observations cannot count twice',()=>{
 const e=(t,s,v=300)=>M.sample(t,1,s,v);
 assert.deepEqual(pairs([e(1,1),e(2,1),e(3,2),e(4,3),e(4,4),e(5,4),e(6,5)]).map(p=>p[1]),
  [false,false,false,true,false,false,true]);
});
test('a forward sequence skip consumes the watermark and requires two more fresh readings',()=>{
 const events=[1,2,7,8,9].map((seq,i)=>M.sample(i+1,1,seq,300));
 assert.deepEqual(M.run(events).slice(1).map(s=>s.reason),['one','ready','jump','one','ready']);
});
test('restart must advance epoch by exactly one; malformed fields never advance identity',()=>{
 const events=[M.sample(1,1,1,405),M.sample(2,1,2,405),M.marker(3,4,1,'restart'),M.sample(4,1,3,-1),M.sample(5,1,3,400),M.sample(6,1,4,400)];
 const states=M.run(events).slice(1);
 assert.deepEqual(states.map(s=>s.checked),[false,true,false,false,false,true]);
 assert.deepEqual(states.slice(2,4).map(s=>[s.epoch,s.seq]),[[1,2],[1,2]]);
});
test('replay does not mutate authored events and CSV preserves their order',()=>{
 const before=M.csv(M.SCENE),a=M.run(M.SCENE),b=M.run(M.SCENE);
 assert.deepEqual(a,b);assert.equal(M.csv(M.SCENE),before);
 assert.match(before,/^tick,epoch,seq,kind,value\n1,1,1,sample,426\n/);
 assert.equal(before.trim().split('\n').length,13);
});

test('trace and actual host receipt pair by row; all twelve agree with browser policy',()=>{
 const fs=require('node:fs'),path=require('node:path');
 const src=fs.readFileSync(path.join(__dirname,'tabletop.csv'),'utf8');
 const inputs=M.observations(src),r=M.receipts(fs.readFileSync(path.join(__dirname,'host-verdicts.csv'),'utf8'));
 assert.deepEqual(inputs,M.SCENE);assert.equal(M.sameIds(inputs,r),true);
 assert.deepEqual(r.map(x=>x.verdict),M.run(inputs).slice(1).map(s=>s.checked?'CONTINUE':'HOLD'));
 assert.equal(M.sameIds(inputs,r.slice().reverse()),false);
});
test('receipt parsing refuses invalid headers, unexpected verdicts, malformed IDs, oversized or unprintable input',()=>{
 const h='tick,epoch,seq,verdict,reason\n';
 for(const text of ['',h,h+'1,1,0,HOLD,x',h+'2,1,1,YES,near',h+'1,1,1,HOLD,<b>x</b>',h+'1,1,1,HOLD,'+'x'.repeat(66000)]) assert.throws(()=>M.receipts(text));
 assert.throws(()=>M.observations('tick,epoch,seq,kind,value\n1,1,1,gap,24'));
});
test('a first seq beyond 1 and a restarted seq gap both commit a watermark and hold',()=>{
 const vals=[M.sample(1,1,4,420),M.sample(2,1,5,420),M.sample(3,1,6,420),M.marker(4,2,1,'restart'),M.marker(5,2,4,'gap')];
 assert.deepEqual(M.run(vals).slice(1).map(s=>s.reason),['jump','one','ready','restart','jump']);
});

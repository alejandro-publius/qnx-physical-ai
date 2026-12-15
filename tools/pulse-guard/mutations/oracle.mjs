// Independent scoring uses request order, a two-element live set and an
// inclusive nanosecond limit. C never emits a verdict. Keep every observation
// so a reviewer can recalculate both the first miss and the total.
import assert from 'node:assert/strict';
import {archive as sweeps} from '../target/verify.mjs';
import {archive as bridges} from '../../../trace/examples/fifo/native/verify.mjs';

const identity=['slot-only','ticket-only','low-byte','nine-bit','ten-bit','silent'];
const owners=['early-reuse','assume-release','ignore-release'];
const deadlines=['strict-limit','rounded-time'];
export const mutations=[...identity,...owners,...deadlines];
const last=2050;
const steps=[2,512,1026,last];
const limit=1_000_000;
const cases=['immediate','held-3ms','below','equal','over','last-ns','next-us'];
const boundaries=[limit-1,limit,limit+1,limit+999,limit+1000];

function trials() {
  return Object.fromEntries(mutations.map(name=>[name,{checks:0,misses:0,first:null}]));
}
function compare(test,action,expected,actual) {
  test.checks++;
  if(expected===actual)return;
  test.misses++;
  test.first??={action,expected,actual};
}

// Only the recorded subset may be compared to guest data. Never credit the
// other rules, the new gap range, or new acknowledgement cases to old boots.
export function reference() {
  const boots=sweeps(),pairs=bridges().filter(b=>b.name==='bridge');
  return {boots,pairs};
}
function crossCheck(rows,{boots,pairs}) {
  for(const boot of boots)for(const r of boot.rows){
    const seen=rows[r.gap-1];
    assert.deepEqual([seen.slot,seen.generation,seen.ticket],[r.slot,r.gen,r.ticket]);
    for(const [key,col] of [['lease',0],['8',3],['9',4]]){
      const old=r.decisions[key];
      assert.equal(seen.stale[col],Number(old.stale));
      assert.equal(seen.current[col],Number(old.valid));
    }
  }
  for(const boot of pairs)for(const r of boot.rows){
    const seen=rows[r.gap-1];
    assert.deepEqual([seen.slot,seen.generation,seen.ticket,seen.stale[0],seen.current[0],seen.stale[1],seen.stale[3],seen.stale[4]],
      [r.slot,r.gen,r.ticket,r.stale,r.valid,r.mask%2,(r.mask>>8)&1,(r.mask>>9)&1]);
  }
  return {
    sweep:boots.map(b=>({cpu:b.cpu,manifest:b.pin,pairs:b.rows.length})),
    bridge:pairs.map(b=>({cpu:b.cpu,manifest:b.pin,pairs:b.rows.length}))
  };
}

export function score(raw,meta,ref=reference()) {
  const {cpu,source,run}=meta;
  assert([0,1,2].includes(cpu) && /^[a-f0-9]{64}$/.test(source) && /^[a-f0-9]{32}$/.test(run),'Bad mutation run metadata');
  assert(typeof raw==='string' && raw.length<=120000,'Unexpected transcript size');
  const lines=raw.replaceAll('\r\n','\n').split('\n');
  let pos=0;
  const head=lines[pos++].split(' ');
  assert.deepEqual(head.slice(0,8),['PULSE-MUTATIONS','1',...(cpu?['QNX','8.0.0','x86_64']:['HOST','-','-']),String(cpu),source,run],'Wrong target, source or run');
  assert(head.length===10 && head.slice(8).every(v=>/^[1-9]\d{0,9}$/.test(v)) && head[8]!==head[9],'Two process IDs required');
  assert.equal(lines[pos++],'HELD 0 1 0','Missing initial R41');
  const results=trials(),rows=[],prefixes=[];
  for(let gap=1;gap<=last;gap++){
    const serial=41+gap;
    const slot=gap%2,generation=1+Math.floor(gap/2),ticket=1-slot;
    const row=(lines[pos++]||'').split(' ');
    assert.deepEqual(row.slice(0,5),['I',serial,slot,generation,ticket].map(String),'Missing or invalid R'+serial);
    assert(row.length===7 && row.slice(5).every(x=>/^[01]{7}$/.test(x)),'Expected seven pairs at R'+serial);
    const stale=[...row[5]].map(Number),current=[...row[6]].map(Number);
    rows.push({slot,generation,ticket,stale,current});
    assert(stale[0]===0 && current[0]===1,'Clean ticket control failed at R'+serial);
    // Score all rules against the serial-number oracle, then check that each
    // column actually implements the named mutation using the reuse period.
    for(const [i,rule] of identity.entries()){
      compare(results[rule],'R'+serial+'.stale',0,stale[i+1]);
      compare(results[rule],'R'+serial+'.current',1,current[i+1]);
    }
    const cycle=distance=>Number(gap%distance===0);
    assert.deepEqual(stale,[0,cycle(2),slot,cycle(512),cycle(1024),cycle(2048),0],'Wrong mutation trace at R'+serial);
    assert.deepEqual(current,[1,1,1,1,1,1,0],'Wrong current trace at R'+serial);
    if(steps.includes(gap))prefixes.push({through:'R'+serial,detected:identity.filter(k=>results[k].misses)});
  }
  const ownership=[];
  for(let mode=0;mode<=owners.length;mode++)for(let lost=0;lost<2;lost++){
    const fields=(lines[pos++]||'').split(' ');
    assert(fields.length===8 && fields.slice(0,3).join(' ')==='O '+mode+' '+lost &&
      fields.slice(3).every(x=>/^(?:-1|0|1)$/.test(x)),'Missing ownership observation');
    const [first,second,stale,available,retry]=fields.slice(3).map(Number);
    const test=results[owners[mode-1]];
    const name=lost?'withheld':'released';
    const expected={first:0,second:1,stale:0,available:lost?-1:1,retry:0};
    const got={first,second,stale,available,retry};
    if(!mode)assert.deepEqual(got,expected,'Clean ticket ownership control failed');
    else for(const field of Object.keys(expected))compare(test,name+'.'+field,expected[field],got[field]);
    // Independent model of the sender's outstanding leases after each reply.
    const held=new Set(mode===1?[]:[0]);
    const next=()=>[0,1].find(ticket=>!held.has(ticket))??-1;
    const active=next();
    held.add(active);
    if(mode===2 || (!lost && mode!==3))held.delete(active);
    assert.deepEqual(got,{first:0,second:active,stale:+(active===0),available:next(),retry:0},'Wrong release trace');
    ownership.push({rule:owners[mode-1]??'control',release:name,...got});
  }
  const timing=[];
  for(const [i,label] of cases.entries()){
    const line=(lines[pos++]||'').split(' ');
    assert(line.length===6 && line[0]==='T' && line[1]===label && /^(0|[1-9]\d{0,11})$/.test(line[2]),'Missing timing case '+label);
    const ns=Number(line[2]);
    if(i===1)assert(ns>=3_000_000,'3 ms delay missing');
    if(i>=2)assert.equal(ns,boundaries[i-2],'Incorrect boundary');
    const within=Number(ns<=limit);
    assert.deepEqual(line.slice(3),[within,Number(ns<limit),Number(ns<limit+1000)].map(String),'Incorrect timing decisions');
    for(const [j,name] of deadlines.entries())compare(results[name],label+'.'+ns+'ns',within,Number(line[4+j]));
    timing.push({label,ns,input:i<2?'monotonic':'boundary',within});
  }
  assert.deepEqual(lines.slice(pos),['END',''],'Truncated or repeated transcript');
  const recorded=crossCheck(rows,ref);
  return {cpu,source,run,observer:+head[8],sender:+head[9],recorded,identityPairs:rows.length,
    prefixes,ownership,timing,results,detected:mutations.filter(k=>results[k].misses).length};
}

export function junit(reviews) {
  const entries=[];
  let failures=0;
  for(const r of reviews) {
    const suite='hub.mutation.'+(r.cpu?'qnx.x86_64.cpu'+r.cpu:'host');
    const test=(name,ok)=>{
      if(!ok)failures++;
      entries.push(`  <testcase classname="${suite}" name="${name}">${ok?'':'<failure message="Mutation survived"/>'}</testcase>`);
    };
    for(const name of ['identity-control','release-control','deadline-control','recorded-overlap'])test(name,true);
    for(const name of mutations)test(name,r.results[name].misses>0);
  }
  return ['<?xml version="1.0" encoding="UTF-8"?>',
    `<testsuite name="Pulse mutation detection" tests="${entries.length}" failures="${failures}">`,...entries,'</testsuite>',''].join('\n');
}

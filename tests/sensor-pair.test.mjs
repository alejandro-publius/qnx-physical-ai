import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync,execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {sensorBundle} from '../lib/climate.mjs';
import {comparePair,compareGuest,inspectPair,pairReport,schedules} from '../climate/pair.mjs';
import {requestFor} from '../climate/handoff.mjs';
import {engine,names,describe,OUT} from '../climate/model.mjs';
import {host} from '../climate/check.mjs';
import {reviewTemplate} from '../scripts/build-sensor-review.mjs';
import {appendSelection} from '../web/append.mjs';

const bundle=sensorBundle();
const {model,capture,patch,patchHash,kit,archive,native}=bundle,run=engine(model.clients);
const request=requestFor('1'.repeat(32),patchHash,JSON.parse(readFileSync('climate/example.json')));
const pair=comparePair(model,run,capture,'TRH');
const receipt=pairReport(request,native.serial,'TRH',pair,'No assessment');
const check=(value,expected=request)=>inspectPair(model,run,capture,patchHash,expected,native.serial,value);
const text=reviewTemplate(bundle).replace('@@REQUEST@@',btoa(JSON.stringify(request)));

test('All 64 contrasting sensor pairs and all 240 distinct guest records agree with fresh C, Wasm and the model',()=>{
  const seen=new Set();
  for(const a of 'THWR')for(const b of 'THWR')for(const c of 'THWR'){
    const cases=comparePair(model,run,capture,a+b+c);
    compareGuest(cases,archive);
    const [bad,good]=cases.map(item=>{
      seen.add(item.pattern);
      return describe(run('bounded',item.input));
    });
    assert.deepEqual([bad.exit,bad.attempts,bad.cleanups,bad.mask,bad.ended],[1,3,1,0,0]);
    assert.deepEqual([good.exit,good.attempts,good.cleanups,good.mask,good.ended],[0,6,1,36,1]);
    assert.equal(cases[0].pattern.slice(0,2),cases[1].pattern.slice(0,2));
    assert.equal(cases[0].pattern.slice(3),cases[1].pattern.slice(3));
    assert.equal(cases[1].pattern[2],'.');
  }
  assert.equal(seen.size,80);
  const records=[...seen].map(p=>archive[p]);
  const bytes=Buffer.concat(records.map(r=>Buffer.from(r.input,'hex')));
  for(const [i,n] of names.entries()){
    const observed=host(n,bytes);
    assert.equal(observed.length,80*OUT);
    assert.equal(observed.toString('hex'),records.map(r=>r.outputs[i]).join(''));
  }
});
test('Sensor comparisons bind the original request, serial, controlled input and every observation',()=>{
  assert.deepEqual(check(receipt),pair);
  for(const code of ['..T','RR','HTT.','HHTT','HwT',null,{},['H','R','T']])assert.throws(()=>schedules(code));
  assert.throws(()=>check(receipt,null),/request.json/);
  assert.throws(()=>check(receipt,{...request,id:'a'.repeat(32)}),/Different review ID/);
  for(const edit of [
    v=>v.request.patch='0'.repeat(64),v=>v.serial='0'.repeat(64),v=>v.faults='HRW',
    v=>v.recovery.input=v.failure.input,v=>v.assessment='Third-party approval',
    v=>v.failure.clients[1].source=v.failure.clients[2].source,
    v=>v.failure.clients[2].observed=v.recovery.clients[2].observed,
    v=>v.operator='independent',v=>v.schema='hub.sht31.return/1'
  ]){
    const altered=structuredClone(receipt);edit(altered);
    assert.throws(()=>check(altered));
  }
  const changed=structuredClone(archive);
  changed[pair[0].pattern].outputs[0]='00';
  assert.throws(()=>compareGuest(pair,changed),/Recorded QNX/);
});
test('The single-file tester is request-specific, has hashed code and styles and includes only sensor material',()=>{
  for(const tag of ['script','style']){
    const data=text.split('<'+tag+'>')[1].split('</'+tag+'>')[0];
    const hash=createHash('sha256').update(data).digest('base64');
    assert.ok(text.includes("'sha256-"+hash+"'"));
  }
  assert.ok(text.includes("default-src 'none'"));
  assert.ok(text.includes(btoa(JSON.stringify(request))));
  assert.doesNotMatch(text,/@@[A-Z]+@@|\/Users\/|\/home\/|fetch\(|XMLHttpRequest|localStorage|navigator\.|<script src=/);
  assert.ok(Buffer.byteLength(text)<150000);
  assert.ok(!kit.includes('comparison.json\0'));
});
test('Retained pair catches both silent failure and a missing reset in compiled C, with a distinct status for invalid evidence',async t=>{
  const cwd=mkdtempSync(join(tmpdir(),'hub-pair-'));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  const write=(file,data)=>writeFileSync(join(cwd,file),data);
  const read=file=>readFileSync(join(cwd,file),'utf8');
  const archive=appendSelection(kit,request,patch,text,receipt);
  write('kit.zip',new Uint8Array(await archive.arrayBuffer()));
  execFileSync('unzip',['-q','kit.zip'],{cwd});
  assert.equal(read('Start-Here.html'),text);
  const mit=readFileSync(new URL('../LICENSE',import.meta.url));
  assert.deepEqual(readFileSync(join(cwd,'LICENSE-Hub.txt')),mit);
  for(const name of ['LICENSE','NOTICE.md'])
    assert.deepEqual(readFileSync(join(cwd,name)),readFileSync(new URL('../climate/'+name,import.meta.url)));
  const digest=createHash('sha256').update(mit).digest('hex');
  assert.ok(read('SHA256SUMS').split('\n').includes(digest+'  LICENSE-Hub.txt'));
  const cli=(...args)=>spawnSync(process.execPath,['review.mjs','test','comparison.json',...args],{cwd,encoding:'utf8',timeout:45000});
  const verified=cli();assert.equal(verified.status,0,verified.stderr);assert.match(verified.stdout,/PASS recovery/);
  const fixed=cli('bounded.c');assert.equal(fixed.status,0,fixed.stderr);
  const older=cli('pr4.c');assert.equal(older.status,1,older.stderr);assert.match(older.stdout,/FAIL failure/);assert.match(older.stdout,/PASS recovery/);
  const noReset=read('bounded.c').replace('            consecutive_failures = 0;','            /* missing reset */');
  assert.notEqual(noReset,read('bounded.c'));write('broken.c',noReset);
  const changed=cli('broken.c');assert.equal(changed.status,1,changed.stderr);
  assert.match(changed.stdout,/PASS failure/);assert.match(changed.stdout,/FAIL recovery/);
  write('comparison.json',JSON.stringify({...receipt,serial:'0'.repeat(64)}));
  const invalid=cli('bounded.c');assert.equal(invalid.status,2);assert.match(invalid.stderr,/changed/);
});

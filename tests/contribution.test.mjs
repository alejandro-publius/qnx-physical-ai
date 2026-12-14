import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {sha} from '../lcd/source.mjs';
import {align,compareGuests,inspectReceipt,explainPosition} from '../contribute/review.mjs';
import {load,wrap,verifyExamples,settings,boots,examples} from '../contribute/records.mjs';
import {contributionKit} from '../lib/contribution.mjs';

const report=name=>load(join(import.meta.dirname,'../contribute/records',name));
const model=settings();
const check=p=>inspectReceipt(p,model,sha);

test('a passing spot check misses all fourth transfers and a matched retest verifies the repair',async()=>{
  const {guests:g,scans:s,changes}=await verifyExamples();
  assert.equal(g.initial.passed,8);
  assert.equal(g.initial.job.at,194);
  assert.equal(g.initial.source,g.caught.source);
  assert.equal(g.caught.passed,5);
  assert.equal(g.repair.passed,8);
  assert.equal(s.miss.focus,4);
  assert.equal(s.miss.passed,12992);
  assert.deepEqual(s.miss.byStep,[0,0,0,1299,0,0]);
  assert.equal(explainPosition(s.miss.focus).part,'low');
  assert.equal(s.guard.passed,15590);
  assert.equal(s.changed.first.first,115);
  assert.equal(s.cleanup.positions,7794);
  assert.equal(changes.filter(r=>r.change==='fixed').length,3);
  assert.equal(changes.filter(r=>r.change==='regressed').length,0);
  assert.equal(compareGuests(g.repair,g.caught).filter(r=>r.change==='regressed').length,3);
  assert.throws(()=>compareGuests(g.initial,g.repair),/schedule/);
  assert.throws(()=>compareGuests(g.caught,g.caught),/boots/);
  assert.throws(()=>align(s.miss,g.repair),/same source/);
});

test('new checksums cannot hide damaged boot controls, schedules, builds or missing rows',async()=>{
  const {data}=report('caught.json');
  for(const damage of [
    d=>d.serial=d.serial.replace('stock 0 0','stock 0 1'),
    d=>d.serial=d.serial.replace('candidate 0 0 FIRST','candidate 0 0 LAST'),
    d=>d.serial=d.serial.split('\n').filter((_,n)=>n!==10).join('\n'),
    d=>d.build+=d.build,
    d=>d.job.cpu=4,
    d=>d.job.source='f'.repeat(64),
    d=>d.passed=8,
  ]){
    const copy=structuredClone(data);
    damage(copy);
    await assert.rejects(check(wrap(copy)));
  }
  const packet=report('caught.json');
  packet.data.serial+='\n';
  await assert.rejects(check(packet),/checksum/);
});

test('host rows are bound to the scan order, source hash and measured stream',async()=>{
  const p=report('guard.json.gz');
  await assert.rejects(inspectReceipt(p,model,sha,'1'.repeat(64)),/different source/);
  const rows=p.data.log.trimEnd().split('\n');
  for(const revised of [rows.slice(1),[rows[1],rows[0],...rows.slice(2)],
    [rows[0].replace('cc475495','cc475490'),...rows.slice(1)]]){
    await assert.rejects(check(wrap({...p.data,log:revised.join('\n')+'\n'})));
  }
});

test('the offline reviewer reads the same exact bytes as the downloadable kit',()=>{
  const {kit,model}=contributionKit();
  const names=[...examples.map(n=>n+'.json.gz'),...Object.keys(boots).map(n=>n+'.json')].sort();
  assert.deepEqual(Object.keys(model.reports).sort(),names);
  for(const name of names){
    const [first,last]=model.reports[name];
    assert.ok(first>0&&first<last&&last<=kit.length);
    const bytes=kit.subarray(first,last);
    assert.equal(sha(bytes),sha(readFileSync(join(import.meta.dirname,'../contribute/records',name))));
  }
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {repairStore,repairLibrary} from '../lib/repairs.mjs';
import {diff} from '../twins/bench/i2c/recovery/apps.mjs';
import {
  advance,emptyHead,digest,samplePatch,reviewRepair,propose,verifyRepair,
  proposalFor,repairKit,openRepair,
} from '../web/repair-model.mjs';
import {selectionData} from '../lib/selection.mjs';

const library=repairLibrary();
const folder=t=>{
  const root=mkdtempSync(join(tmpdir(),'hub-repair-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const options={registry:join(root,'registry')};
  return {dir:join(root,'sample-releases'),root,store:repairStore(options),options};
};

test('the project uses the same patches as the native review for all 64 combinations',async()=>{
  let passing=0;
  for(let i=0;i<64;i++) {
    const patch=samplePatch(library,i);
    assert.equal(patch,diff(i));
    const result=await reviewRepair(library,patch);
    assert.equal(result.known,7);
    if(result.ready)passing++;
    if([33,35,59,61,63].includes(i)){
      assert.equal(result.passed,({33:3,35:4,59:6,61:6,63:7})[i]);
      const [ok,fail]=result.checks.find(a=>a.id===2).rows;
      assert.deepEqual([ok.cleanup,ok.exit,fail.cleanup,fail.exit,fail.next],[0,0,-4,i&2?1:0,73]);
    }
  }
  assert.equal(passing,1);
});

test('a host pass and an unverified source cannot be accepted',async()=>{
  const head=emptyHead(),patch=library.sensor;
  for (const record of [null,library.host,library.qnx]){
    const result=await reviewRepair(library,patch,record);
    assert.equal(result.impact.after.known,6);
    assert.equal(result.ready,record===library.qnx);
    if(record)assert.equal(result.result.passed,7);
    assert.equal(result.checks.find(a=>a.id===7).passed,record===library.qnx?true:null);
  }
  await assert.rejects(propose(library,head,patch),/Missing QNX/);
  await assert.rejects(propose(library,head,patch,library.host),/host run/);
  await assert.rejects(propose(library,head,diff(63),library.qnx),/do not match/);
  await assert.rejects(propose(library,head,diff(59)),/seven programs/);
  await assert.rejects(propose(library,head,diff(61)),/seven programs/);
  await assert.rejects(propose(library,head,diff(63).replace('+    if (smbus_cleanup(BUS))','+    if (smbus_cleanup(BUS) != 0)')),/Missing QNX/);
});

test('changing observations, target, ancestry or inputs cannot earn a release even after rehashing',async()=>{
  const head=emptyHead(),proposal=await proposalFor(library,head,'callers');
  for(const mutate of [
    x=>x.revision++,x=>x.parent='0'.repeat(64),x=>x.project='other',x=>x.upstream='HEAD',
    x=>x.basis='a'.repeat(64),x=>x.target='QNX 8.0.0 aarch64',x=>x.kernel='different',x=>x.compiler='other',
    x=>x.source='b'.repeat(64),x=>x.observations[1].inputs.reverse(),
    x=>x.observations[3].rows.reverse(),x=>x.observations.pop(),x=>x.extra=true,
    x=>x.patch=diff(33),x=>x.observations[4].archiveBinary='0'.repeat(64)
  ]) {
    const p=structuredClone(proposal);
    mutate(p.data);
    p.digest=await digest(JSON.stringify(p.data));
    await assert.rejects(verifyRepair(library,head,p));
  }
  const guest=await proposalFor(library,head,'sensor');
  await assert.rejects(proposalFor(library,advance(head,guest),'callers'),/remove a later edit/);
  const forged=structuredClone(guest);
  forged.data.record.data.serial+='x';
  forged.digest=await digest(JSON.stringify(forged.data));
  await assert.rejects(verifyRepair(library,head,forged),/trusted/);
  const withoutPinnedRun={...library,qnx:{digest:'other'}};
  await assert.rejects(verifyRepair(withoutPinnedRun,head,guest),/trusted/);
  assert.deepEqual(await verifyRepair(withoutPinnedRun,head,guest,library.qnx),guest);
});

test('a maintainer can inspect a kit without writing, accept once and keep both versions across restarts',async t=>{
  const {store,options,dir}=folder(t);
  const first=await proposalFor(library,emptyHead(),'callers');
  const stale=await proposalFor(library,emptyHead(),'sensor');
  assert.deepEqual(await store.inspect(first),first);
  assert.equal(existsSync(dir),false);
  await assert.rejects(store.acceptKnown({kind:'callers',digest:first.digest,body:'text'}),/name and digest/);
  await assert.rejects(store.acceptKnown({kind:'sensor',digest:first.digest}),/changed/);
  const attempts=await Promise.allSettled([store.inspect(first,null,true),store.inspect(first,null,true)]);
  assert.equal(attempts.filter(x=>x.status==='fulfilled').length,1);
  assert.equal(readdirSync(dir).length,1);
  const version=join(dir,'raspberry-pi-0001.json');
  const saved=readFileSync(version,'utf8');
  const head=advance(emptyHead(),first);
  assert.deepEqual(await repairStore(options).read(),{head,releases:[first]});
  await assert.rejects(store.inspect(first,null,true),/history/);
  await assert.rejects(store.inspect(stale,null,true),/history/);
  await assert.rejects(proposalFor(library,head,'callers'),/already/);
  const second=await proposalFor(library,head,'sensor');
  assert.equal(second.data.parent,first.digest);
  assert.deepEqual(await store.acceptKnown({kind:'sensor',digest:second.digest}),second);
  assert.equal(readFileSync(version,'utf8'),saved);
  assert.deepEqual((await repairStore(options).read()).releases,[first,second]);
  writeFileSync(version,saved.replace('x86_64','other'));
  await assert.rejects(store.read(),/target/);
});

test('local storage rejects incomplete series and linked release directories',async t=>{
  const {store,dir,root}=folder(t);
  const alternate=join(root,'elsewhere');
  mkdirSync(alternate);
  symlinkSync(alternate,dir,'dir');
  await assert.rejects(store.read(),/directory/);
  assert.deepEqual(readdirSync(alternate),[]);
  const second=folder(t);
  mkdirSync(second.dir);
  writeFileSync(join(second.dir,'raspberry-pi-0002.json'),'{}');
  await assert.rejects(second.store.read(),/missing revision/);
});

test('only the exact public kit can be opened as a ZIP. Nothing from a kit is executed',async()=>{
  const base=selectionData().kit,load=()=>base;
  let head=emptyHead();
  for(const kind of ['callers','sensor']){
    const proposal=await proposalFor(library,head,kind);
    const blob=repairKit(base,proposal);
    assert.deepEqual(await openRepair(library,head,blob,load),{kind,proposal});
    const manifest=new Blob([JSON.stringify(proposal)]);
    assert.deepEqual(await openRepair(library,head,manifest,load),{kind,proposal});
    const changed=new Uint8Array(await blob.arrayBuffer());
    changed[105]^=1;
    await assert.rejects(openRepair(library,head,new Blob([changed]),load),/kit differs/);
    head=advance(head,proposal);
    await assert.rejects(openRepair(library,head,blob,load),/kit differs/);
    await assert.rejects(openRepair(library,head,manifest,load),/history/);
  }
  await assert.rejects(openRepair(library,emptyHead(),new Blob(['{}']),load),/repair.json/);
  await assert.rejects(openRepair(library,emptyHead(),new Blob([]),load),/non-empty/);
});

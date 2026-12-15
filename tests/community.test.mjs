import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, symlinkSync } from 'node:fs';
import { createHub, ROOT } from '../lib/hub.mjs';
import { exchange } from '../lib/changes.mjs';
import { campaign } from '../lib/campaign.mjs';

function checkout(t) {
  const dir = mkdtempSync(join(tmpdir(), 'hub-review-'));
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  const hub = createHub({registry:join(dir,'registry'), data:join(dir,'state')});
  const base = hub.publish(createHub().recipe('posix-baseline@1.0.0'));
  const candidate = {...base, samples: 1000, version:'1.0.1'};
  const request = {base,candidate,contributor:'Local test',summary:'Double the sample count.'};
  return {dir,hub,request,review:exchange(hub)};
}

test('two recordings cover all nine exact releases and reject a changed but plausible measurement', async () => {
  const hub = createHub();
  const {entries,replay} = await campaign(hub);
  assert.deepEqual(replay,{total:255,failing:96,masked:84});
  assert.equal(entries.length,18);
  assert.equal(new Set(entries.map(x=>x.report.recipeId)).size,9);
  assert.ok(entries.every(x=>x.report.passed && x.report.target==='x86_64'));
  const rows = JSON.parse(readFileSync(join(ROOT,'runtime/replay/workflows.json')));
  rows[0][0].results[0].max_ns++;
  await assert.rejects(campaign(hub,rows), /Serial measurements/);
  rows[0].shift();
  await assert.rejects(campaign(hub,rows), /Incomplete/);
});

test('only Clock check 1.1.0 gets the two archived 251 ns observations', async t => {
  const {hub} = checkout(t);
  const catalog = createHub();
  const clocks = async () => (await campaign(hub)).entries.filter(e => e.report.recipeId === 'clock-check');
  hub.publish(catalog.recipe('clock-check@1.0.0'));
  assert.deepEqual(await clocks(), []);
  const recipe = hub.publish(catalog.recipe('clock-check@1.1.0'));
  const entries = await clocks();
  assert.deepEqual(entries.map(e => e.boot), [1, 2]);
  assert.notEqual(entries[0].capture, entries[1].capture);
  for (const {report} of entries) {
    assert.equal(report.version, recipe.version);
    assert.equal(report.target, 'x86_64');
    assert.equal(report.system, 'QNX');
  }
  assert.deepEqual(await hub.compare(...entries), [
    {id: 'clock', beforeNs: 251, afterNs: 251, deltaNs: 0, regressed: false},
  ]);
  assert.deepEqual(hub.history(), []);
});

test('comparison rechecks both reports and preserves private history on rejection', async t => {
  const {hub} = checkout(t);
  const recipe = hub.publish(createHub().recipe('clock-check@1.1.0'));
  const {entries} = await campaign(hub);
  const saved = await hub.ingest(entries.find(e => e.report.recipeId === 'posix-baseline').report);
  const pair = entries.filter(e => e.report.recipeId === recipe.id).map(({report}) => ({recipe, report}));
  for (const [index, {report}] of pair.entries()) {
    const compare = patch => hub.compare(...pair.with(index, {recipe, report: {...report, ...patch}}));
    await assert.rejects(compare({samples: report.samples + 1}), /Recipe samples mismatch/);
    await assert.rejects(compare({digest: '0'.repeat(64)}), /Bundle digest mismatch/);
  }
  await assert.rejects(hub.compare(pair[0], saved), /different recipeId/);
  assert.deepEqual(hub.history(), [saved]);
});

test('a tested change travels through separate contributor, reviewer and consumer checkouts',async t=>{
  const a=checkout(t), b=checkout(t), c=checkout(t);
  const change=await a.review.prepare(a.request);
  const {key}=await b.review.inspect(change);
  assert.equal(b.hub.history().length,0);
  const incoming=join(b.dir,'proposals');
  mkdirSync(incoming);
  writeFileSync(join(incoming,key+'.json'),JSON.stringify(change));
  assert.equal((await b.review.list()).pending[0].key,key);
  const receipt=await b.review.accept(change);
  assert.ok(receipt.repeat.passed);
  assert.equal((await b.review.list()).pending.length,0);
  assert.deepEqual((await b.review.list()).changes,[receipt]);
  assert.equal(a.hub.recipe('posix-baseline').version,'1.0.0');
  assert.deepEqual(b.hub.recipe('posix-baseline@1.0.0'),change.base);
  await assert.rejects(b.review.accept(change), /out of date/);
  c.hub.publish(b.hub.recipe('posix-baseline'));
  mkdirSync(join(c.dir,'changes'));
  const file=join(c.dir,'changes','posix-baseline@1.0.1.json');
  writeFileSync(file,JSON.stringify(receipt));
  assert.deepEqual((await c.review.list()).changes,[receipt]);
  const latest=c.hub.recipe('posix-baseline');
  assert.equal(latest.samples,1000);
  assert.ok((await c.hub.run(latest)).report.passed);
  writeFileSync(file,JSON.stringify({...receipt, repeat:null}));
  await assert.rejects(c.review.list(),/maintainer/);
});

test('bad ancestry, unrelated changes and malformed/failing reports cannot be accepted',async t=>{
  const {review,request,hub}=checkout(t);
  const valid=await review.prepare(request);
  const candidate=valid.candidate;
  for (const patch of [
    {candidate:{...candidate,author:'Someone else'}},
    {candidate:{...candidate,version:'1.0.0'}},
    {candidate:{...candidate,samples:500}},
    {candidate:{...candidate,samples:499}},
    {candidate:{...candidate,id:'different'}},
    {base:{...valid.base,description:'altered'}},
    {report:undefined},{extra:1},{summary:' '},
    {report:{...valid.report,digest:'0'.repeat(64)}},
    {report:{...valid.report,arch:'aarch64le',target:'aarch64le',system:'QNX'}}
  ]) await assert.rejects(review.accept({...valid,...patch}));
  assert.equal(hub.history().length,1);
  const failing=await review.prepare({...request,candidate:{...candidate,budgetNs:{pipe:1}}});
  assert.equal(failing.report.passed,false);
  await assert.rejects(review.accept(failing),/failing/);
  assert.deepEqual(hub.recipe('posix-baseline'),valid.base);
});

test('no write through a symlink and no double acceptance in a race',async t=>{
  const a=checkout(t), b=checkout(t);
  const change=await a.review.prepare(a.request);
  symlinkSync(b.dir,join(a.dir,'changes'),'dir');
  await assert.rejects(a.review.accept(change),/real folder/);
  const results=await Promise.allSettled([b.review.accept(change),b.review.accept(change)]);
  assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
  assert.equal((await b.review.list()).changes.length,1);
});

test('the source study matches both QNX boots and the generated C test',async t=>{
  const {reviewAddress}=await import('../runtime/address/study.mjs');
  const {execFileSync,spawnSync}=await import('node:child_process');
  const result=await reviewAddress();
  assert.deepEqual(result.counts,[1224,1224]);
  assert.deepEqual(result.scores,[273,306,408]);
  assert.deepEqual([result.repaired,result.lost],[127,94]);
  assert.deepEqual(result.values.map(v=>v[321]),[65,53,65]);
  const {dir:cwd}=checkout(t);
  writeFileSync(join(cwd,'check.c'),result.check);
  for(const [flag,status] of [['-DHUB_EXAMPLE_BASE0',1],['-O2',0]]) {
    execFileSync('cc',['-std=c11',flag,'check.c','-o','check'],{cwd});
    const run=spawnSync('./check',['--full'],{cwd,encoding:'utf8'});
    assert.equal(run.status,status);
    assert.equal(JSON.parse(run.stdout).length,408);
  }
});

test('the three-message guard is an exact reduction of the original recording',async()=>{
  const guard=await import('../runtime/replay/guard.mjs');
  const {recordings}=await import('../runtime/replay/record.mjs');
  const {study}=await import('../web/release/model.mjs');
  const {shortest}=study(recordings()[0].events);
  assert.deepEqual(guard.messages,shortest.rows);
  assert.equal(guard.verdict(shortest.legacy.join('\n')+'\n').message,5);
  assert.equal(guard.verdict(shortest.fixed.join('\n')+'\n').passed,true);
  assert.throws(()=>guard.verdict('12\n12\n13\n14\n'));
});

test('a subset catalog displays only exact, matching recordings', async t=>{
  const {hub}=checkout(t);
  const {entries}=await campaign(hub);
  assert.equal(entries.length,2);
  assert.ok(entries.every(x=>x.report.recipeId==='posix-baseline' && x.report.version==='1.0.0'));
  const rows=JSON.parse(readFileSync(join(ROOT,'runtime/replay/workflows.json')));
  rows[0].find(r=>r.recipeId==='posix-baseline').digest='0'.repeat(64);
  await assert.rejects(campaign(hub,rows),/digest/);
});

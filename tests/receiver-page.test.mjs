import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { Script } from 'node:vm';
import { receiverPage } from '../lib/receiver.mjs';
import { hubServer } from '../lib/server.mjs';
import { station } from '../runtime/receiver/platform.mjs';
import { makeSuite, sample, receiverKit } from '../runtime/receiver/suite.mjs';
import { evaluate, reduce } from '../web/receiver-model.mjs';

test('five-message regression catches the original station failure as well as the mutations',()=>{
  const {suite,stationResults,results,plan} = sample(makeSuite());
  const [original,fixed]=stationResults.map(result=>evaluate(suite,result));
  assert.deepEqual([original.original,original.extra,original.hidden],[96,1103,225]);
  assert.equal(fixed.failures.length,0);
  const seeded=results.slice(1).map(result=>evaluate(suite,result));
  assert.deepEqual(reduce(suite,[...seeded,original]),plan);
  // The old five-message test for the injected faults alone missed the station failure.
  const prior=[274,1567];
  assert.ok(seeded.every(run=>run.failures.some(f=>prior.includes(f.index))));
  const {replies:[before,after]}=station(suite,[...prior,...plan.ids]);
  assert.deepEqual(before.slice(0,2),after.slice(0,2));
  assert.notDeepEqual(before.slice(2),after.slice(2));
  assert.deepEqual(after.slice(2),plan.ids.map(i=>suite.cases[i].map(r=>r[3])));
});

test('standalone review embeds the exact kit and authorizes only the bundled code',()=>{
  const {html,policy,kit}=receiverPage();
  assert.doesNotMatch(html,/<(?:script|link|img) [^>]*(?:href|src)=/);
  assert.ok(html.includes(policy.split('; frame-ancestors')[0]));
  const data=JSON.parse(html.match(/id="record">(.+?)<\/script>/)[1]);
  assert.deepEqual(kit,receiverKit());
  assert.deepEqual(Buffer.from(data.archive,'base64'),kit);
  assert.deepEqual(data.plan,sample(makeSuite()).plan);
  for (const tag of ['style','script']) {
    const body=html.match(new RegExp('<'+tag+'>([\\s\\S]*?)</'+tag+'>'))[1];
    assert.ok(policy.includes("'sha256-"+createHash('sha256').update(body).digest('base64')+"'"));
    if (tag==='script') new Script(body);
  }
});

test('Hub serves the same evidence on the local route and rejects cross-origin requests',async t=>{
  const server=hubServer();
  server.listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  const url='http://127.0.0.1:'+server.address().port+'/receiver.html';
  const res=await fetch(url);
  const {html,policy}=receiverPage(true);
  assert.equal(res.status,200);
  assert.equal(res.headers.get('content-security-policy'),policy);
  assert.ok((await res.text())===html);
  assert.match(html,/data-hub-nav="receiver"/);
  assert.equal((await fetch(url,{headers:{Origin:'https://example.invalid'}})).status,403);
});

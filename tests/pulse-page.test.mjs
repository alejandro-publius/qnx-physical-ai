import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {Script} from 'node:vm';
import {hubServer} from '../lib/server.mjs';
import {pulsePage,pulseKit,sources,selection} from '../lib/pulse.mjs';
import {pack} from '../web/pulse/archive.mjs';
import {filesFor} from '../web/pulse/kit.mjs';
import {solve} from '../web/pulse/model.mjs';

test('portable and browser pulse exports agree byte for byte at small and large order numbers',async()=>{
  for(const pick of [selection,{trace:solve(16,2).select(9007199254740994n),slots:2,step:64,policy:3}]){
    const bytes=await pack(filesFor(sources(),pick)).arrayBuffer();
    assert.ok(Buffer.from(bytes).equals(pulseKit(pick)));
  }
});

test('portable pulse review has a self-contained renderer, a valid script policy and exact kit sources',()=>{
  const {html,policy}=pulsePage();
  assert.ok(!html.includes('data-hub-nav')&&!html.includes('src="/icons.mjs"'));
  assert.ok(html.includes(policy.split('; frame-ancestors')[0]));
  const source=JSON.parse(html.match(/id="source">(.+?)<\/script>/)[1]);
  assert.deepEqual(source,sources());
  for(const tag of ['style','script']){
    const body=html.match(new RegExp('<'+tag+'>([\\s\\S]*?)</'+tag+'>'))[1];
    assert.ok(policy.includes("'sha256-"+createHash('sha256').update(body).digest('base64')+"'"));
    if(tag==='script')new Script(body);
  }
});
test('pulse review honors local server origin checks',async t=>{
  const server=hubServer();
  server.listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  const url='http://127.0.0.1:'+server.address().port+'/pulse.html';
  const {html,policy}=pulsePage(true);
  const ok=await fetch(url);
  assert.equal(ok.status,200);
  assert.equal(ok.headers.get('content-security-policy'),policy);
  assert.ok((await ok.text())===html);
  assert.equal((await fetch(url,{headers:{Origin:'https://example.invalid'}})).status,403);
});

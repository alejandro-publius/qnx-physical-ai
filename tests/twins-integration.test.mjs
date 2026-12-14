import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {hubServer} from '../lib/server.mjs';
import {readFileSync} from 'node:fs';

test('the local Genome Lab serves its complete offline viewer with only explicit assets',async t=>{
  const server=hubServer();
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  const base='http://127.0.0.1:'+server.address().port;
  const lab=await (await fetch(base+'/genome.mjs')).text();
  assert.match(lab,/href="\/twins.html"/);
  for(const [asset,type] of [['twins.html','text/html'],['twins.css','text/css'],['twins.js','text/javascript']]){
    const res=await fetch(base+'/'+asset);
    assert.equal(res.status,200);
    assert.ok(res.headers.get('content-type').startsWith(type));
    assert.ok(res.headers.get('content-security-policy').includes("default-src 'none'"));
    assert.equal(await res.text(),readFileSync(new URL('../web/'+asset,import.meta.url),'utf8'));
  }
  const unlisted=await fetch(base+'/twins/engine.mjs');
  assert.ok([403,404].includes(unlisted.status));
});

test('viewer controls and four offline model previews stay bundled',()=>{
  const get=path=>readFileSync(new URL('../web/'+path,import.meta.url),'utf8');
  const html=get('twins.html'), js=get('twins.js');
  const ids=[...html.matchAll(/\sid="([^"]+)"/g)].map(x=>x[1]);
  assert.equal(ids.length,new Set(ids).size);
  for(const id of ['events','chart','scene','seek','scenario','play','parts','file','export','jump','overview'])assert.ok(ids.includes(id));
  const previews=JSON.parse(get('twins/previews.json'));
  assert.deepEqual(Object.keys(previews).sort(),['monitor','robot','scanner','sequencer']);
  for(const {src} of Object.values(previews)){
    assert.match(src,/^data:image\/(png|webp);base64,/);
    assert.ok(js.includes(src));
  }
  assert.doesNotMatch(js,/<\/script>/i);
  assert.ok(js.includes('qnx-hub/twins-v1'));
});
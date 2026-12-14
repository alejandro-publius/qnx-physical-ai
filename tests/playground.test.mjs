import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {gunzipSync} from 'node:zlib';
import {playgroundData} from '../lib/playground.mjs';
import {writeLab} from '../lib/lcd.mjs';
import {contributionKit} from '../lib/contribution.mjs';
import {sha,read} from '../lcd/source.mjs';
import {compiled} from '../lcd/compile.mjs';
import {program} from '../playground/build.mjs';
import {makeEngine,archiveIndex,makeCase,verifyCase,verifyReturn,sweep,repairs} from '../playground/engine.mjs';
import {hostReturn,validateFiles,guestReturn} from '../playground/recheck.mjs';
import {bootJobs,verifyReply} from '../playground/return.mjs';

const lab=writeLab(),kit=contributionKit();
const {model,compressed}=playgroundData(lab.model,kit.model);
const engine=makeEngine(model);
const text=gunzipSync(Buffer.from(compressed,'base64')).toString('utf8');
const archive=archiveIndex(text,model);
const temp=t=>{
  const path=mkdtempSync(join(tmpdir(),'hub-play-'));
  t.after(()=>rmSync(path,{recursive:true,force:true}));
  return path;
};

test('browser C reproduces the full QNX application archive and 264 device observations',()=>{
  assert.equal(sha(text),model.record);
  let app=0,service=0;
  for(const [name,rows] of Object.entries(archive.app))for(const [j,r] of rows){
    const live=engine.run(name,j>>1,j%2);
    assert.equal(live.raw,r.raw);app++;
  }
  for(const [name,rows] of Object.entries(archive.service))for(const [j,list] of rows){
    const t=engine.run(name,j>>1,j%2,true);
    for(const r of list){assert.equal(r.compact,t.raw);service++}
  }
  assert.deepEqual([app,service],[23394,264]);
  assert.equal(archive.lookup(engine.run('guard',3000,0)).saved,undefined);
  assert.deepEqual(archive.lookup(engine.run('cleanup',44,0)).device.map(r=>r.path),
    ['qnx2.txt','qnx4.txt','cleanup.json · serial']);
  assert.equal(archive.lookup(engine.run('stop',3000,0)).device.length,0);
  assert.equal(archive.lookup(engine.run('cleanup',3000,1)).saved,undefined);
  assert.throws(()=>archiveIndex(text.replace('CLIENT stop','CLIENT stock'),model));
});

test('each compiled module matches a new host C build for the full single-fault sweep',{timeout:90000},()=>{
  let count=0;
  for(const [name,entry] of Object.entries(model.clients)){
    const src=program(name);
    assert.equal(sha(src),entry.source);
    const rows=compiled(src,name==='deferred',run=>run(['sweep']).split('\n'));
    assert.equal(rows.length,7798);
    for(const raw of rows){
      const [at,end]=raw.split(' ',2).map(Number);
      assert.equal(engine.run(name,at,end).raw,raw);
      count++;
    }
  }
  assert.equal(count,62384);
});

test('two cleanup outcomes expose the fourth transfer and the altered byte. Scans can be cancelled',async()=>{
  for(const [key,failing] of Object.entries({stock:7794,cleanup:7794,deferred:7793,miss:1299,changed:7680})){
    let n=0,last=0;
    const result=await sweep(engine,key,{observe:t=>{n++;assert.ok(archive.lookup(t).agreement)},progress:i=>{assert.ok(i>last);last=i}});
    const [a,b]=result.results;
    assert.equal(n,31180);assert.equal(last,n);assert.equal(result.changes,failing);assert.equal(result.regressed,0);
    assert.equal(a.failing,failing);assert.equal(b.passed,15590);assert.equal(b.controlFailures,0);
    if(key==='miss')assert.deepEqual(a.byStep,[0,0,0,1299,0,0]);
    if(key==='changed')assert.equal(a.controlFailures,2);
  }
  assert.equal(await sweep(engine,'miss',{current:()=>false}),null);
});

test('the byte trace is measured, isolates trials and distinguishes error reporting from stopping',()=>{
  const t=engine.run('deferred',44,0,true);
  assert.equal(t.later,7750);assert.equal(t.row.exit,1);
  const repaired=engine.run('stop',44,0,true);
  assert.equal(repaired.bytes.length,44);assert.equal(repaired.row.exit,1);
  assert.deepEqual(Array.from(t.bytes.slice(42,48)),[73,77,73,137,141,137]);
  const wrong=engine.run('changed',194,0,true);
  assert.equal(wrong.first,115);assert.equal(wrong.bytes[114],57);
  assert.equal(engine.run('deferred',0,0,true).row.exit,0);
  assert.equal(t.bytes[43],77);
  for(const args of [['toString',0,0],['stop',7795,1],['cleanup',12,4],['miss',-1,0]])
    assert.throws(()=>engine.run(...args));
});

test('a Git patch applies to the pinned source and a host return replays all eight trials',async t=>{
  const dir=temp(t);
  for(const key of Object.keys(repairs)){
    const packet=makeCase(engine,key,115,1,'d'.repeat(32));
    writeFileSync(join(dir,'request.json'),JSON.stringify(packet));
    writeFileSync(join(dir,'change.patch'),model.patches[repairs[key]].text);
    const req=validateFiles(engine,dir);
    const response=hostReturn(req);
    assert.deepEqual(verifyReturn(engine,response),req);
    assert.equal((await verifyReply(engine,response,kit.model,sha,req)).type,'host');
    response.rows[0][1]+=' 0';
    assert.throws(()=>verifyReturn(engine,response),/measurements/);
    writeFileSync(join(dir,'change.patch'),'incorrect');
    assert.throws(()=>validateFiles(engine,dir),/patch/);
  }
});

test('a changed program, result, incompatible target or prior request is rejected before acceptance',async()=>{
  const packet=makeCase(engine,'cleanup',44,0,'a'.repeat(32));
  for(const edit of [c=>c.commit='bad',c=>c.adapter='bad',c=>c.patch='bad',c=>c.at=22,c=>c.key='constructor',
    c=>c.clients[0].source='bad',c=>c.clients[0].wasm='bad',c=>c.clients.pop(),c=>c.clients.reverse(),
    c=>c.clients[1].rows[0]+=' 1',c=>c.clients[1].rows.pop(),c=>c.path='bad',c=>c.id='short']){
    const p=structuredClone(packet);edit(p);assert.throws(()=>verifyCase(engine,p));
  }
  const answer=hostReturn(packet);
  assert.throws(()=>verifyReturn(engine,{...answer,platform:'QNX 8.0'}));
  assert.throws(()=>verifyReturn(engine,answer,{...packet,id:'b'.repeat(32)}));
  const guest=name=>JSON.parse(readFileSync(new URL('../contribute/records/'+name+'.json',import.meta.url)));
  const swapped={schema:'hub.playground.qnx/1',request:makeCase(engine,'miss',4,0,'1'.repeat(32)),guest:[guest('caught'),guest('repair')]};
  await assert.rejects(verifyReply(engine,swapped,kit.model,sha),/boot/);
});

test('two prepared guest jobs use different IDs, one schedule and the correct trusted sources',async t=>{
  const req=makeCase(engine,'miss',4,0,'a'.repeat(32));
  const jobs=await bootJobs(req,kit.model,sha);
  const dir=join(temp(t),'stage');
  await guestReturn(req,dir,true);
  assert.equal(jobs[0].id.slice(0,8),jobs[1].id.slice(0,8));
  assert.notEqual(jobs[0].id,jobs[1].id);
  for(let i=0;i<2;i++){
    const p=join(dir,i?'after':'before');
    assert.deepEqual(JSON.parse(readFileSync(join(p,'request.json'))),jobs[i]);
    assert.equal(sha(readFileSync(join(p,'src/candidate/submitted.c'))),req.clients[i].source);
  }
  assert.equal(sha(read('sources/lcd-1602.c')),model.clients.stock.source);
});
test('Hub serves its offline playground with exact script hashes and local routes',async()=>{
  const {createHash}=await import('node:crypto');
  const {hubServer}=await import('../lib/server.mjs');
  const server=hubServer();
  const get=(url,origin='http://127.0.0.1:5555')=>new Promise(resolve=>{
    const req={url,method:'GET',socket:{localPort:5555},headers:{host:'127.0.0.1:5555',origin}};
    const headers={};let status;
    server.emit('request',req,{
      setHeader(k,v){headers[k]=v},
      writeHead(s,h){status=s;Object.assign(headers,h)},
      end(body){resolve({headers,status,body})}
    });
  });
  const page=await get('/select.html');
  assert.equal(page.status,200);
  assert.equal(page.body,readFileSync(new URL('../QNX-Hub-Review.html',import.meta.url),'utf8'));
  const policy=page.headers['Content-Security-Policy'];
  const script=page.body.split('<script type="module">')[1].split('</script>')[0];
  assert.ok(policy.includes("'sha256-"+createHash('sha256').update(script).digest('base64')+"'"));
  assert.ok(policy.includes("'wasm-unsafe-eval'"));
  assert.ok(!policy.includes("'unsafe-eval'"));
  assert.ok(Buffer.byteLength(page.body)<3*1024*1024);
  const app=await get('/app.mjs');
  assert.match(app.body,/\/select.html#play/);
  assert.equal((await get('/select.html','https://other.invalid')).status,403);
  assert.equal((await get('/playground/modules.json')).status,403);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { hubServer } from '../lib/server.mjs';
import { patchKit, patchReport } from '../lib/patch.mjs';
import { home, inputs, read, verify, samples, variants } from '../twins/bench/i2c/matrix.mjs';
import { editCaller } from '../twins/bench/i2c/policy.mjs';

const log = read('host.txt');
test('the seventh program crosses a void wrapper and defeats the frozen direct edit', () => {
  const {sources} = inputs();
  for (const name of ['pca9685.c','servo.c']) assert.equal(editCaller(sources[name]), sources[name]);
  const { host,refs } = patchReport();
  for (const {file,line,id} of samples) {
    assert.match(sources[file].split('\n')[line-1],id===8?/destroy\(/:/smbus_cleanup\(/);
    assert.match(refs[file],/github.com\/qnx\/.*\/blob\/[a-f0-9]{40}\//);
  }
  assert.equal(host.rows.length,168);
  assert.equal(host.rows.filter(r=>r.result==='clean').length,84);
  for (const mode of ['mock','os']) {
    const failures=host.rows.filter(r=>r.mode===mode && r.close==='failed');
    assert.deepEqual(variants.map(v=>failures.filter(r=>r.variant===v && r.result==='reported').length),
      [0,0,3,0,6,7]);
    assert.deepEqual(failures.filter(r=>r.id===8).map(r=>[r.cleanup,r.exit]),
      [[0,0],[0,0],[-4,0],[0,0],[-4,0],[-4,1]]);
  }
});

test('truncated, reordered, failed-control and contradictory records are rejected', () => {
  const lines=log.trim().split('\n');
  for (const invalid of [
    log.replace(inputs().digest, '0'.repeat(64)), log.replace('HUB-END local',''),
    log.replace(lines[3],lines[2]),log+lines[2],log.replace('1 1 0 0 0 0','1 1 0 0 1 1'),
    log.replace('1 1 1 0 0 0','1 1 0 0 0 0'), log.replace('-4 1 1','-4 1 0'),
    log.replace('checked 8 os failed OBS 9 1 1 -4 1 1','checked 8 os failed OBS 9 1 1 -4 0 0'),
  ]) assert.throws(()=>verify(invalid));
});

test('guest parser checks target, digest, boundaries and per-boot nonce using synthetic text', () => {
  const token='b'.repeat(32);
  assert.throws(()=>verify(log,'qnx',token));
  const mock=log.replaceAll(' local',' '+token);
  assert.throws(()=>verify(mock,'qnx',token));
  const fixture='test fixture only\r\n'+mock.replace('Darwin 24.1.0 arm64','QNX 8.0.0 x86_64').replaceAll('\n','\r\n');
  assert.equal(verify(fixture,'qnx',token).rows.length,168);
  assert.throws(()=>verify(fixture,'qnx','a'.repeat(32)));
  assert.throws(()=>verify(fixture,'host'));
  assert.throws(()=>verify(fixture+fixture,'qnx',token));
});

test('guest staging is self-contained and the staged shell records actual process exits', () => {
  const t=mkdtempSync(join(tmpdir(),'hub-stage-'));
  try {
    const src=join(t,'build');
    const id=execFileSync(process.execPath,[join(home,'run.mjs'),'--stage',src],{encoding:'utf8'}).trim();
    assert.match(id,/^[a-f0-9]{32}$/);
    for(const f of ['build.sh','observe.sh']) execFileSync('/bin/sh',['-n',join(src,f)]);
    const build=readFileSync(join(src,'build.sh'),'utf8');
    assert.match(build,/qcc -Vgcc_ntox86_64/);
    const script=readFileSync(join(src,'observe.sh'),'utf8');
    assert.equal((script.match(/^observe /gm)||[]).length,168);
    assert.match(script,/code=\$\?/);
    assert.ok(script.includes('HUB-I2C '+id+' '+inputs().digest) && script.includes('HUB-END '+id));
  } finally { rmSync(t,{recursive:true,force:true}); }
});

test('served review checks its session, replays compiled samples and exports a reproducible kit', {timeout:150000}, async t=>{
  const server=hubServer();
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  const base='http://127.0.0.1:'+server.address().port;
  const page=await (await fetch(base+'/patch.html')).text();
  const key=page.match(/name="hub-session" content="([^"]+)"/)[1];
  assert.notEqual(key,'__SESSION_KEY__');
  for(const asset of ['patch.css','patch.mjs']) assert.equal((await fetch(base+'/'+asset)).status,200);
  const endpoint=base+'/api/patch';
  const headers={'x-qnx-hub':key,'content-type':'application/json'};
  const post=(body,url='/run')=>fetch(endpoint+url,{headers,method:'POST',body:JSON.stringify(body)});
  assert.equal((await fetch(endpoint)).status,403);
  assert.equal((await fetch(endpoint+'/kit')).status,403);
  assert.equal((await post({path:'untrusted'})).status,400);
  assert.equal((await post({},'/run?extra')).status,400);
  const data=await (await fetch(endpoint,{headers})).json();
  assert.equal(data.host.rows.length,168);
  const kit=Buffer.from(await (await fetch(endpoint+'/kit',{headers})).arrayBuffer());
  assert.ok(kit.equals(patchKit()));
  const folder=mkdtempSync(join(tmpdir(),'hub-archive-'));
  t.after(()=>rmSync(folder,{recursive:true,force:true}));
  const archive=join(folder,'kit.zip');
  writeFileSync(archive,kit);
  const names=execFileSync('unzip',['-Z1',archive],{encoding:'utf8'}).trim().split('\n');
  for(const f of ['SHA256SUMS','sources/servo.c','sources/pca9685.h','wrapper.patch','host.txt'])
    assert.ok(names.includes(f));
  assert.ok(!names.some(n=>n.includes('latest.json')||n.includes('.hub-local')));
  execFileSync('unzip',['-q',archive,'-d',folder]);
  execFileSync(process.execPath,['run.mjs','--verify','host.txt'],{cwd:folder});
  const result=await post({});
  assert.equal(result.status,200);
  const fresh=await result.json();
  assert.equal(fresh.host.digest,data.host.digest);
  assert.deepEqual(fresh.host.rows,data.host.rows);
});

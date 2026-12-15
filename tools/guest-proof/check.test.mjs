import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {gunzipSync} from 'node:zlib';
import {consoleRecord,verify,describe} from './check.mjs';

const bytes=gunzipSync(readFileSync(new URL('seven.serial.gz',import.meta.url)));
const packet=JSON.parse(readFileSync(new URL('../../climate/verified/seven-qnx.json',import.meta.url)));
const block=packet.data.serial;

test('preserve raw startup bytes as well as the compact result',()=>{
  const boot=consoleRecord('seven',block,bytes);
  assert.equal(boot.bytes,1554);
  assert.equal(boot.rows,18);
  assert.equal(boot.token,packet.data.token);
  assert.equal(boot.serial,'07b4b833496e29e27db6bd0fca080ec02bf68c5b7de222d63c83f522a4eb15a1');
  const changed=Buffer.from(bytes);
  changed[2]^=1;
  assert.throws(()=>consoleRecord('seven',block,changed),/Changed seven console bytes/);
  assert.throws(()=>consoleRecord('seven',block,bytes.subarray(0,-1)),/Changed seven console bytes/);
  assert.throws(()=>consoleRecord('seven',block,Buffer.concat([bytes,bytes])),/Changed seven console bytes/);
});

test('reject a different measurement even when the complete original console is intact',()=>{
  for(const bad of [block.replace('QNX 8.0.0','QNX 8.0.1'),block.replace('9 -4 0','9 -4 1'),block+'\n'])
    assert.throws(()=>consoleRecord('seven',bad,bytes),/differs from the published record/);
});

test('reconstruct four recorded boots and execute strict positive and negative controls',async()=>{
  const report=await verify();
  assert.deepEqual(report.boots.map(b=>b.rows),[48,896,88,18]);
  assert.equal(report.rows,1050);
  assert.equal(report.matchingBinaries,45);
  assert.equal(report.service.binary,'79f1d33bbdddf63ec2ebbd992db52197a41b4f487695d961a84850b9029c6c73');
  assert.equal(report.boots[3].inputs,report.combined.inputs);
  assert.equal(report.boots[3].build,report.combined.guest.build);
  assert.deepEqual(report.history.map(r=>[r.cleanup,r.exit,r.next]),
    [[0,0,null],[-4,0,73],[-4,1,73],[-4,1,73]]);
  assert.equal(report.history[2].raw,report.history[3].raw);
  assert.notEqual(report.history[2].source,report.history[3].source);
  assert.notEqual(report.history[2].binary,report.history[3].binary);
  assert.deepEqual(report.lcd.map(r=>[r.cleanup,r.exit,r.next]),[[-4,0,73],[-4,1,73]]);
  const g=report.gate;
  assert.deepEqual([g.host,g.guest,g.edited,g.stale,g.altered,g.resealed].map(r=>r.status),[1,0,1,2,2,2]);
  assert.notEqual(g.edited.source,g.guest.source);
  assert.equal(g.guest.result.checksum,packet.digest);
  const text=describe(report);
  assert.match(text,/^Recorded QNX 8\.0\.0 x86_64/);
  assert.match(text,/^BLOCK .*\nPASS .*\nREJECT /m);
  assert.ok(text.split('\n').every(s=>s.length<=70));
});

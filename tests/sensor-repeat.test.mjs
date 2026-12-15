import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
import {verifyRepeat} from '../scripts/verify-repeat.mjs';
import {serialBlock} from '../lcd/verify.mjs';

const read=file=>readFileSync(new URL('../climate/verified/'+file,import.meta.url));

test('Two sensor-only guest captures agree on the inputs, four executables and 89,259 decoded results',()=>{
  const r=verifyRepeat(),original=JSON.parse(read('qnx.json'));
  assert.deepEqual([r.cases,r.outcomes,r.bytes,r.executables],[29753,89259,4998504,4]);
  assert.deepEqual(r.clients,original.clients);
  assert.equal(r.inputs,original.inputs);
  assert.equal(r.base,original.base);
  assert.equal(r.boots.length,2);
  for(const key of ['token','serial','build'])assert.notEqual(r.boots[0][key],r.boots[1][key]);
  const text=gunzipSync(read('repeat/qnx-serial.txt.gz')).toString('ascii');
  assert.equal(text,serialBlock(text));
  assert.ok(text.startsWith('HUB-START '+r.boots[1].token+' '+r.plan+'\n'));
  assert.ok(text.endsWith('HUB-END '+r.boots[1].token+'\n'));
  const bounded=r.clients.find(c=>c.name==='bounded');
  assert.equal(bounded.source,createHash('sha256').update(readFileSync(new URL('../climate/bounded.c',import.meta.url))).digest('hex'));
  assert.deepEqual([bounded.stats.sequence,bounded.stats.stopped,bounded.stats.missed,
    bounded.stats.transient,bounded.stats.stale],[15625,12800,0,0,1]);
});

test('A duplicated boot, changed encoded output, extra text and substituted build digests do not qualify',()=>{
  const capture=read('repeat/qnx-serial.txt.gz');
  const text=gunzipSync(capture).toString('ascii');
  const changed=text.replace(/(ROWS \d+ \d+\n)([0-9a-f]{2})/,(_,line,byte)=>line+(byte==='00'?'01':'00'));
  assert.notEqual(changed,text);
  for(const data of [read('qnx-serial.txt.gz'),capture.subarray(0,-1),gzipSync(changed),gzipSync('prefix\n'+text)])
    assert.throws(()=>verifyRepeat({capture:data}),/Changed second sensor capture/);
  const manifest=read('repeat/qnx-build.sha256');
  manifest[0]=manifest[0]===48?49:48;
  for(const data of [read('qnx-build.sha256'),manifest])
    assert.throws(()=>verifyRepeat({manifest:data}),/Changed second build manifest/);
});

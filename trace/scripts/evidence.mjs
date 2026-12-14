// Check the four recordings at build time. Keep full kernel captures out of exports.
import {read,sha,check,report} from '../capture/common.mjs';
import {verifyDirectory} from '../capture/sweep/verify.mjs';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
export async function recordings(matrix){
  const guests=[],traces=[];
  const linux=await check(JSON.parse(read('evidence/linux-queue.json')));
  const compare=r=>[r.serial,r.sample,r.policy,r.step,r.op,r.id,r.tag,r.issued,r.pending,r.active,r.expected,r.observed];
  const reference=linux.rows.map(compare);
  for(let cpu of [1,2]){
    const d='evidence/guest-'+cpu+'/';
    const dir=fileURLToPath(new URL('../'+d,import.meta.url));
    const result=verifyDirectory(dir);
    assert.equal(result.receipt.vcpus,cpu);
    assert.equal(result.receipt.physicalBoard,false);
    assert.equal(result.receipt.sha256.source,sha(read('lab/priority.c')));
    assert.equal(read(d+'qnx-all.txt'),result.full);
    assert.equal(read(d+'quick.txt'),result.quick);
    assert.deepEqual(JSON.parse(read(d+'receipt.json')),result.receipt);
    assert.deepEqual(report.verify(result.full,matrix),{mode:'ALL',reported:'QNX 8.0.0 x86_64',checks:60,summaries:96});
    assert.equal(result.full.split('\n').slice(1).join('\n'),read('evidence/linux-all.txt').split('\n').slice(1).join('\n'));
    guests.push({receipt:result.receipt,raw:result.full});
    const pack=JSON.parse(read('evidence/qnx-trace-'+cpu+'.json'));
    const tr=await check(pack);
    assert.equal(tr.header.os,'QNX');assert.equal(tr.header.release,'8.0.0');
    assert.equal(tr.header.cpu,'x86_64');
    assert.deepEqual(tr.rows.map(compare),reference);
    assert.equal(tr.rows.filter(t=>t.comm&&t.op==='O').length,60);
    assert.equal(tr.rows.filter(t=>t.comm&&t.op==='D').length,60);
    assert.equal(tr.rows.filter(t=>t.op==='K').length,60);
    assert.equal(tr.rows.filter(t=>!!t.before&&!!t.after).length,240);
    traces.push(pack);
  }
  assert.equal(new Set([...guests.map(r=>r.receipt.run),...traces.map(t=>t.id)]).size,4);
  assert.equal(guests[0].raw,guests[1].raw);
  assert.notEqual(guests[0].receipt.sha256.serial,guests[1].receipt.sha256.serial);
  assert.notEqual(traces[0].kev,traces[1].kev);
  assert.equal(traces[0].binary,traces[1].binary);
  return {guests,traces};
}

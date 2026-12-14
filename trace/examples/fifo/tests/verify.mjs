/* Parser fixtures stay in memory. They provide no evidence of native execution. */
import '../src/model.js';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
const hash=createHash('sha256').update(read('src/replay.c')).digest('hex');
const {two,three,verify}=Hub;
const raw=read('evidence/host.txt');
assert.equal(verify(raw,hash,'HOST').decisions,677);
for(const group of [two,three]){
  const words=new Set(group.orders.map(o=>o.word));
  assert.equal(words.size,group.orders.length);
  for(const o of group.orders){
    assert.equal(o.word.replace(/[DK]/g,''),'OC'.repeat(o.checks.length));
    assert.equal(o.word.replace(/[OC]/g,''),'DK'.repeat(o.checks.length));
    const positions=e=>Array.from(o.word.matchAll(new RegExp(e,'g')),m=>m.index);
    const open=positions('O'),close=positions('C'),receive=positions('D'),check=positions('K');
    for(const [i,s] of o.checks.entries()){
      assert(open[i]<receive[i] && receive[i]<check[i]);
      assert.equal(s.check.expected,+(open[i]<check[i] && check[i]<close[i]));
      assert.equal(s.check.fix,s.check.expected);
    }
  }
}
for(const [arch,machine] of [['x86_64','x86pc'],['aarch64','aarch64le']]){
 const id='ab'.repeat(16);
 const sample=raw.replace(/^HUB2 HOST [^\n]*/,'HUB2 QNX '+arch+' 8.0.0 '+machine+' '+hash+' '+id);
 assert.equal(verify(sample,hash,'QNX',id,arch).cpu,arch);
 assert.throws(()=>verify(sample,hash,'QNX','12'.repeat(16),arch));
 assert.throws(()=>verify(sample,hash,'QNX',id,arch==='x86_64'?'aarch64':'x86_64'));
 for(const damaged of [sample.replace('8.0.0','7.1.0'),sample.replace(id,'manual'),sample.replace(hash,'f'.repeat(64)),
                       sample.replace('K 7 41 43 1 0 1 0 2 0 1 0','K 7 41 43 1 0 1 0 2 0 1 1'),
                       sample.slice(0,-8),sample+'EXTRA\n',sample.replace('ORDER 3 3 ','ORDER 3 2 '),raw])
   assert.throws(()=>verify(damaged,hash));
}
console.log('PASS order invariants, interval oracle and parser fixtures. No native execution.');

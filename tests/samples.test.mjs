import test from 'node:test';
import assert from 'node:assert/strict';
import {sha,samples} from '../twins/bench/i2c/matrix.mjs';
import {recorded} from '../twins/bench/i2c/selection/verify.mjs';
import {rec,prepareApps,diff} from '../twins/bench/i2c/recovery/apps.mjs';
import {focus} from '../twins/bench/i2c/recovery/focused.mjs';
import {compareApps} from '../twins/bench/i2c/recovery/verify.mjs';
import {checkConsole} from '../twins/bench/i2c/recovery/review.mjs';
import {workload,spec,materialize} from '../twins/bench/i2c/recovery/challenge.mjs';
import {reviewSession,smallest,passesClient,issueRun} from '../twins/bench/i2c/recovery/binding.mjs';

const all=rec('apps.txt'),archive=rec('focused.txt');
const original=recorded().table,full=prepareApps(all.split(' ')[1]),short=focus(full,archive.split(' ')[1]);
const {table}=compareApps(all,full,archive,short,original);
const two=JSON.parse(rec('evidence/two.json')),four=JSON.parse(rec('evidence/four.json'));
const reference=rec('executables.sha256');
const context=data=>{
  const w=workload(data.request.cpus,full);
  const plan=materialize(data.request,w);
  const session=reviewSession(data.request,table,checkConsole,reference);
  return {session,bind:(seal=data.build)=>session.bind(seal,sha(plan.observer),sha(plan.manifest))};
};
test('three historical boot files remain byte-identical',()=>{
  assert.equal(sha(all),'8dca62efa8cf401d403ebb5e2590ee2b3f134e8a379c4ef71734c1bc66bcffd7');
  assert.equal(sha(archive),'25878d3edc823d8a45c328ada69c8fb645e09d3ee8a0d8f9099b459ed24d648a');
  assert.equal(sha(rec('guest.txt')),'308cdabe9ec0333e44396c588532a70e616e9e6e45dedac7970c1696df1c7fbf');
});
test('all seven displayed sets are unique minima, each edit has a counterexample',()=>{
  assert.deepEqual(samples.map(s=>s.id),[1,5,6,2,4,7,8]);
  assert.deepEqual(samples.map((_,i)=>smallest(table,i)),[33,33,33,35,37,41,49]);
  assert.deepEqual([0,32,33,63].map(m=>table[m].rows.filter(r=>r.failure===1).length),[0,0,3,7]);
  for(const [i] of samples.entries()){
    const min=smallest(table,i);
    for(const entry of table){
      assert.equal(passesClient(entry.rows[i]),(entry.mask&min)===min);
      assert.equal(entry.rows[i].raw[1],all.split('\n')[3+entry.mask*14+i*2]);
    }
    for(const bit of [32,1,2,4,8,16].filter(b=>min&b)){
      const r=table[min^bit].rows[i];
      assert.equal(r.clean,0);
      if(bit===32)assert.deepEqual([r.lock,r.next],[16,0]);
      else assert.deepEqual([r.failure,r.next],[0,73]);
    }
  }
});
test('changing the return field in any of the 448 fault observations breaks the sweep',()=>{
  const lines=all.trimEnd().split('\n');
  let n=0;
  for(let i=3;i<898;i+=2){
    const before=lines[i],parts=before.split(' ');
    assert.equal(parts[2],'1');
    parts[8]=String(1-Number(parts[8]));lines[i]=parts.join(' ');
    assert.throws(()=>compareApps(lines.join('\n'),full,archive,short,original),/exit mismatch/);
    lines[i]=before;n++;
  }
  assert.equal(n,448);
});
test('both profiles bind the source, build, kernel, compiler, target and selected patch',()=>{
  for(const cpu of [2,4]){
    const w=workload(cpu,full);
    for(const [i,s] of samples.entries()){
      const m=smallest(table,i),r=issueRun(spec(w,s.id,m),'a'.repeat(32));
      assert.equal(r.patch,sha(diff(m)));
      assert.equal(r.source,table[m].digest);
      const p=materialize(r,w);assert.equal(p.observer.match(/^take /gm).length,88);
      for(const k of ['kernel','compiler','fixture','source','patch','commit','id','target','schedule','load']){
        assert.throws(()=>materialize({...r,[k]:'changed'},w),/Unknown request/);
      }
    }
  }
  assert.throws(()=>issueRun({},'oops'),/128-bit/);
});
test('the reference records from two boots match all 88 rows and use the same 46 executables',()=>{
  assert.equal(sha(reference),'a17e1a54a10708354a00768f60bef0dadfad5e56867632034ba11070227eeea0');
  assert.equal(sha(rec('evidence/two.json')),'a79958574cef5a503a6bd9d128d5bf256f4e9c864abe9bd910219dca2dad6023');
  assert.equal(sha(rec('evidence/four.json')),'ab2ff01e21c4ded770682f645484f27f288da0512453769e34feca14060cbe58');
  assert.notEqual(two.request.token,four.request.token);
  for(const data of [two,four]){
    const {session,bind}=context(data);bind();
    const r=session.accept(data.serial);
    assert.deepEqual([r.count,r.selected],[88,16]);
    assert.deepEqual(r.load,data===four?{cycles:2004,ms:18464}:null);
    assert.throws(()=>session.accept(data.serial),/already used/);
    assert.throws(()=>bind(),/already has/);
  }
});
test('unissued and mismatched runs do not consume a request',()=>{
  const {session,bind}=context(two);
  assert.throws(()=>session.accept(two.serial),/build.json/);bind();
  assert.throws(()=>session.accept(archive),/Unissued token/);
  assert.throws(()=>session.accept(four.serial),/Unissued token/);
  for(const [a,b,pattern] of [
    [two.request.id,'a'.repeat(64),/digest/],
    ['12.2.0','12.3.0',/Toolchain/],
    ['2026/10','2026/11',/Kernel/],
    ['x86_64','aarch64le',/target/],
    ['cpus=2','cpus=1',/CPU/],
    ['35 37 1 APP 2 7794 9 -4 1','35 37 1 APP 2 7794 9 -4 0',/Row 76 differs in app return/],
    ['HUB-END','INCOMPLETE',/complete boot/],
  ])assert.throws(()=>session.accept(two.serial.replace(a,b)),pattern);
  assert.throws(()=>session.accept(two.serial+two.serial),/complete boot/);
  assert.equal(session.accept(two.serial.replaceAll('\n','\r\n')).count,88);
});
test('a build must include the requested observer, inputs and every original executable digest',()=>{
  const {bind}=context(two);
  assert.throws(()=>bind(four.build),/different request/);
  assert.throws(()=>bind({...two.build,inputs:'wrong'}),/Source/);
  const changed=build=>({...two.build,build});
  assert.throws(()=>bind(changed(two.build.build.replace(/^[a-f0-9]{64}/,'0'.repeat(64)))),/Executable/);
  assert.throws(()=>bind(changed(two.build.build.replace(/[a-f0-9]{64}  src\/observe/,'0'.repeat(64)+'  src/observe'))),/observer/);
  assert.throws(()=>bind(changed(two.build.build.replace('output/ifs.bin','other'))),/artifact/);
  assert.throws(()=>bind(changed(two.build.build+two.build.build.split('\n')[0]+'\n')),/artifact/);
  assert.throws(()=>bind(changed(two.build.build+two.build.build)),/Invalid build manifest/);
  assert.ok(bind().ifs);
});
test('a four-CPU run needs both the real-time worker and plausible counters',()=>{
  const {session,bind}=context(four);bind();
  assert.throws(()=>session.accept(four.serial.replace('FIFO 12','FIFO 10')),/worker/);
  assert.throws(()=>session.accept(four.serial.replace('cycles=2004','cycles=0')),/counters/);
  assert.throws(()=>session.accept(four.serial.replace('ms=18464','ms=10')),/counters/);
  assert.equal(session.accept(four.serial).count,88);
});

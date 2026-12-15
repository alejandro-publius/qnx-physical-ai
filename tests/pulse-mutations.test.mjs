import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,mkdirSync,rmSync,writeFileSync,readFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {score,reference,mutations} from '../tools/pulse-guard/mutations/oracle.mjs';
import {produce,verify,inspectBoot} from '../tools/pulse-guard/mutations/verify.mjs';
import {pulseBundle} from '../web/pulse-lab.mjs';
import sample from '../web/pulse-observations.json' with {type:'json'};

const src=sample.review.reports[0];
const ref=reference();
const sha=v=>createHash('sha256').update(v).digest('hex');
function temp(t){
  const dir=mkdtempSync(join(tmpdir(),'pulse-checks-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return dir;
}

test('the C experiment compares 2050 token pairs, both replies and the two sides of the deadline',t=>{
  const dir=join(temp(t),'host');
  const {reports:[r],hash}=produce(dir);
  assert.equal(r.cpu,0);
  assert.equal(r.detected,11);
  assert.equal(r.identityPairs,2050);
  assert.equal(r.prefixes[2].through,'R1067');
  assert.deepEqual(r.prefixes[2].detected,mutations.slice(0,6).filter(k=>k!=='ten-bit'));
  assert.equal(r.results['ten-bit'].first.action,'R2089.stale');
  assert.equal(r.results['ten-bit'].misses,1);
  assert.equal(r.results['low-byte'].first.action,'R553.stale');
  assert.equal(r.results['nine-bit'].first.action,'R1065.stale');
  assert.equal(r.results['assume-release'].first.action,'withheld.available');
  assert.equal(r.results['ignore-release'].first.action,'released.available');
  assert.equal(r.results['strict-limit'].first.action,'equal.1000000ns');
  assert.equal(r.results['rounded-time'].first.action,'over.1000001ns');
  assert.deepEqual(r.recorded.sweep.map(x=>[x.cpu,x.pairs]),[[1,1026],[2,1026]]);
  assert.deepEqual(r.recorded.bridge.map(x=>[x.cpu,x.pairs]),[[1,16],[2,16]]);
  assert.deepEqual(r.results['slot-only'],src.results['slot-only']);
  assert.equal(verify(dir,hash).hash,hash);
  assert.throws(()=>verify(dir,'0'.repeat(64)),/separately supplied/);
  assert.throws(()=>produce(dir),/exist/);
  assert.throws(()=>inspectBoot(dir));
});

test('a host run cannot be relabeled as a guest or omit an adverse case',()=>{
  const check=raw=>score(raw,src,ref);
  assert.throws(()=>score(sample.raw,{...src,cpu:1},ref),/Wrong target/);
  for(const pattern of [/^I 2089 .+\n/m,/^O 2 1 .+\n/m,/^T over .+\n/m,/^HELD .+\n/m,/END\n$/])
    assert.throws(()=>check(sample.raw.replace(pattern,'')));
  assert.throws(()=>check(sample.raw.replace(/^(I 43 .+? )0100000/m,'$10000000')),/mutation trace/);
  assert.throws(()=>check(sample.raw.replace('O 2 1 0 1 0 1 0','O 2 1 0 1 0 -1 0')),/release trace/);
  assert.throws(()=>check(sample.raw.replace('T equal 1000000','T equal 1000001')),/boundary/);
  const altered=structuredClone(ref);
  altered.boots[1].rows[1023].decisions['9'].stale=false;
  assert.throws(()=>score(sample.raw,src,altered));
});

test('browser ZIP checks against the actual source, raw rows, JUnit and an independent digest',async t=>{
  const root=temp(t);
  const archive=join(root,'browser.zip');
  writeFileSync(archive,Buffer.from(await pulseBundle().arrayBuffer()));
  execFileSync('unzip',['-q',archive,'-d',root]);
  const result=verify(root,sample.digest);
  assert.equal(result.reports.length,1);
  assert.match(result.xml,/tests="15" failures="0"/);
  const put=(file,data)=>writeFileSync(join(root,file),data);
  put('junit.xml',result.xml.replace('tests="15"','tests="14"'));
  assert.throws(()=>verify(root),/JUnit/);
  put('junit.xml',result.xml);
  const change=result.json.replace('"detected": 11','"detected": 10');
  put('review.json',change);
  put('review.sha256',sha(change)+'  review.json\n');
  assert.throws(()=>verify(root),/raw observations/);
  put('review.json',result.json);put('review.sha256',sample.digest+'  review.json\n');
  put('host.txt',sample.raw.replace(/^T immediate \d+/m,'T immediate 1'));
  assert.throws(()=>verify(root));
});

// Synthetic envelopes exercise the two-CPU parser only. Their rows are the
// HOST fixture above and the temporary fixtures never enter evidence.
function envelope(root,cpu,run){
  const dir=join(root,'fixture'+cpu);
  mkdirSync(dir);
  const inputs=['tools/pulse-guard/mutations/test.c','trace/examples/fifo/src/bridge.c'];
  const source=inputs.map(p=>sha(readFileSync(new URL('../'+p,import.meta.url)))+'  '+p+'\n').join('');
  const exe=sha('test fixture'),program=exe+'  bin/mutations\n';
  const raw=sample.raw.replace('HOST - - 0','QNX 8.0.0 x86_64 '+cpu).replace(src.run,run);
  const files={
    'started-utc':'2026-12-15T00:00:00Z\n','finished-utc':'2026-12-15T00:00:01Z\n',
    'run-id':run+'\n','source.sha256':source,'program.sha256':program,
    'image.sha256':sha(source)+'  source.sha256\n'+sha(program)+'  program.sha256\n'+
      sha('fixture')+'  output/ifs.bin\n'+sha('fixture')+'  output/disk-qemu.vmdk\n',
    'serial.log':'PARSER FIXTURE ONLY\nHUB-SERIAL-ONLY-v1\nHUB-'+run+'-BEGIN\nQNX\n8.0.0\nx86_64\nHUB-MUTATIONS-ELF-'+exe+'\n'+raw+'HUB-'+run+'-END\n'
  };
  files['verified.sha256']=Object.entries(files).map(([name,data])=>sha(data)+'  '+name+'\n').join('');
  for(const [name,data] of Object.entries(files))writeFileSync(join(dir,name),data);
  writeFileSync(join(dir,'private.img'),'excluded');
  return dir;
}
test('synthetic envelopes enforce CPU order and reject changed serial data or reused IDs',t=>{
  const root=temp(t),one=envelope(root,1,'a'.repeat(32)),two=envelope(root,2,'b'.repeat(32));
  assert.throws(()=>produce(join(root,'reversed'),[two,one]),/CPU1/);
  assert.throws(()=>produce(join(root,'duplicate'),[one,one]),/CPU1/);
  const out=join(root,'pair');
  const r=produce(out,[one,two]);
  assert.match(r.xml,/tests="30" failures="0"/);
  assert.equal(JSON.parse(r.json).origin,'unverified');
  assert(!existsSync(join(out,'cpu1/private.img')));
  assert.deepEqual(verify(out,r.hash).reports.map(b=>b.cpu),[1,2]);
  writeFileSync(join(out,'cpu2/serial.log'),'bad');
  assert.throws(()=>verify(out),/serial.log changed/);
  const same=envelope(temp(t),2,'a'.repeat(32));
  assert.throws(()=>produce(join(root,'reused'),[one,same]),/Reused run ID/);
});

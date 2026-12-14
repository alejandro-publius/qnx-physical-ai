import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {gunzipSync} from 'node:zlib';
import {recording,plan,checkBuild,verifyGuest,unpack,compareRows} from '../climate/guest.mjs';
import {createHash} from 'node:crypto';

test('Sensor serial decoder preserves overlapping references and rejects malformed records',()=>{
  assert.deepEqual([...unpack('01ff80800200',6)],[1,128,1,128,1,128]);
  for(const bad of ['zz','0','ff','ff7f','0000','800000','018001','01800200','01800000','01800100']){
    assert.throws(()=>unpack(bad,1));
  }
  assert.throws(()=>unpack('01800200',5));
  assert.throws(()=>unpack('01800000',5));
  assert.throws(()=>unpack('01800100',4));
  assert.throws(()=>unpack('018001',5));
  assert.throws(()=>unpack('ff7f',1));
});
test('Sensor guest requires complete build identities and a matching boot',()=>{
  const p=plan('a'.repeat(32));
  const hash=b=>createHash('sha256').update(b).digest('hex');
  const files=['src/observe.sh','output/ifs.bin','output/disk-qemu.vmdk',
    ...['env','original','pr4','bounded'].map(n=>'src/bin/hub-case-'+n)];
  const build=files.map((file,i)=>hash(i?file:p.files['observe.sh'])+'  '+file+'\n').join('');
  checkBuild(p,build);
  for(const bad of [build.slice(0,-15),build+build,build.replace('src/observe.sh','src/wrong'),build.replace(/^.{64}/,'0'.repeat(64))]){
    assert.throws(()=>checkBuild(p,bad));
  }
  const start='HUB-START '+p.token+' '+p.digest+'\n';
  assert.throws(()=>verifyGuest(start,p,build),/complete guest/);
  assert.throws(()=>verifyGuest(start+'HUB-END '+'b'.repeat(32),p,build),/boot/);
  assert.throws(()=>verifyGuest(start+'Linux\nHUB-END '+p.token,p,build),/environment/);
});
test('Host rehearsal matches all three C clients and never issues QNX evidence',()=>{
  const root=mkdtempSync(join(tmpdir(),'sht31-serial-')),dir=join(root,'host');
  try{
    execFileSync(process.execPath,['climate/guest.mjs','rehearse',dir],{timeout:90000});
    const log=readFileSync(join(dir,'host.log'),'utf8');
    assert.ok(log.length<1000000);
    assert.equal(existsSync(join(dir,'result.json')),false);
    const lines=log.trimEnd().split('\n');
    assert.throws(()=>compareRows(lines.slice(0,8)),/Incomplete/);
    lines[2]=(lines[2][0]==='0'?'1':'0')+lines[2].slice(1);
    assert.throws(()=>compareRows(lines));
  }finally{rmSync(root,{recursive:true,force:true})}
});
test('Recorded QNX 8 rows match the exact repair, and changed bytes or an extra boot fail closed',()=>{
  const {report,token}=recording(),p=plan(token);
  assert.equal(report.platform,'qnx x86_64');
  assert.deepEqual(report.clients.map(({stats:s})=>[s.cases,s.one+s.two,s.missed,s.stopped,s.transient,s.stale]),[
    [29753,14112,12800,0,0,1],[29753,0,12800,0,0,1],[29753,0,0,12800,0,1]
  ]);
  const serial=gunzipSync(readFileSync('climate/verified/qnx-serial.txt.gz')).toString('ascii');
  const build=readFileSync('climate/verified/qnx-build.sha256','utf8');
  const changed=serial.replace(/(CLIENT bounded\nROWS \d+ \d+\n)00/,'$1'+'01');
  assert.notEqual(changed,serial);
  assert.throws(()=>verifyGuest(changed,p,build),/disagrees/);
  assert.throws(()=>verifyGuest(serial.replace('cpus=2','cpus=4'),p,build),/environment/);
  assert.throws(()=>verifyGuest(serial+'HUB-END '+token+'\n',p,build),/complete guest/);
  assert.throws(()=>verifyGuest(serial.replace('CLIENT pr4','CLIENT bounded'),p,build),/Missing/);
});

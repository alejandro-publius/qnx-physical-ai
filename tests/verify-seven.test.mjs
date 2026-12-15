import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {verifySeven,describeSeven} from '../scripts/verify-seven.mjs';
import {modules} from '../climate/check.mjs';
import {crc,describe,encode,engine} from '../climate/model.mjs';
import {sha} from '../twins/bench/i2c/matrix.mjs';
import {checkoutModel} from '../twins/bench/i2c/checkout/suite.mjs';
import {collect,validateStage} from '../twins/bench/i2c/checkout/native.mjs';
import {planHeader} from '../twins/bench/i2c/checkout/judge.mjs';

test('The restart bus exercises SHT3x cleanup after one rejected frame, not the three-failure limit',()=>{
  const frame=new Uint8Array(6).fill(42);
  assert.equal(crc(42,42),0xee);
  const run=engine(modules().clients);
  for(const flag of [0,4]){
    const row=describe(run('bounded',encode([frame],'.',0,flag)));
    assert.deepEqual([row.init,row.attempts,row.reads,row.printed,row.cleanups,row.exit],[2,1,1,0,1,Number(flag===4)]);
  }
});

test('The seven-program check separates the sensor recording, host pass and fresh restart evidence',
  {timeout:120000},async t=>{
    const temp=mkdtempSync(join(tmpdir(),'hub verify seven-'));
    t.after(()=>rmSync(temp,{recursive:true,force:true}));
    const run=join(temp,'run'),target=join(run,'seven-target');
    execFileSync(process.execPath,['scripts/check-sensor-stack.mjs','stage',run],{timeout:70000});
    const staged=await verifySeven(run);
    assert.equal(staged.phase,'staged');
    assert.equal(staged.passed,7);
    assert.equal(staged.archived,6);
    assert.deepEqual(staged.unmatched,['SHT3x sensor']);
    assert.equal(staged.guest,null);
    assert.equal(staged.sensor.cases,29753);
    assert.match(describeSeven(staged),/Combined QNX run pending/);
    const scan=join(run,'repair.json.gz'),bytes=readFileSync(scan);
    writeFileSync(scan,bytes.subarray(0,15));
    await assert.rejects(verifySeven(run),{code:'Z_BUF_ERROR'});
    writeFileSync(scan,bytes);
    const sample=join(run,'samples/temp-humidity-sht3x/c/src/temp-humidity-sht3x.c');
    const exact=readFileSync(sample,'utf8');
    writeFileSync(sample,exact+'\n');
    await assert.rejects(verifySeven(run),/exact seven-program/);
    writeFileSync(sample,exact);

    // Protocol fixtures stay inside this temporary directory. They exercise
    // record binding only and are never used as evidence of a QNX run.
    const model=checkoutModel(),{data,files}=validateStage(target,model);
    const id=sha(planHeader(model,data.files,data.token));
    const host=JSON.parse(readFileSync(join(run,'stack.json')));
    const names=['-env','-bus',0,1,2,3,4,5,6,7,8].map(k=>'src/bin/hub-case'+k)
      .concat('output/ifs.bin','output/disk-qemu.vmdk');
    const build=names.map(name=>sha('test-only '+name)+'  '+name)
      .concat(sha(files['observe.sh'])+'  src/observe.sh').join('\n')+'\n';
    const emit=(name,text)=>writeFileSync(join(target,name),text);
    const serial=['HUB-START '+data.token+' '+id,model.target,'KERNEL '+model.kernel,'COMPILER '+model.compiler,
      'GUEST cpus=2 parent=10',...[...model.controls,...host.data.rows].map((r,i)=>Math.floor(i/2)+' '+(i%2)+' '+r),
      'HUB-END '+data.token].join('\r\n')+'\r\n';
    emit('build.sha256',build);
    assert.equal((await verifySeven(run)).phase,'built');
    emit('console.log',serial.slice(0,100));
    assert.equal((await verifySeven(run)).phase,'incomplete');
    emit('console.log',serial);
    assert.equal((await verifySeven(run)).phase,'uncollected');
    const packet=await collect(target,model);
    emit('result.json',JSON.stringify(packet)+'\n');
    const report=await verifySeven(run);
    assert.equal(report.phase,'verified');
    assert.equal(report.guest.passed,7);
    assert.equal(report.guest.observations,14);
    assert.equal(report.guest.controls,4);
    assert.equal(report.guest.serial,sha(packet.data.serial));
    assert.ok(!JSON.stringify(report).includes(temp));
    emit('result.json',JSON.stringify(host));
    await assert.rejects(verifySeven(run),/differs from the raw boot/);
    emit('result.json',JSON.stringify(packet));
    emit('console.log',serial.replace('APP 7 4 9 -4 1 0 0 73 0 0 1','APP 7 4 9 -4 0 0 0 73 0 0 0'));
    await assert.rejects(verifySeven(run),/Guest outcomes differ/);
    emit('console.log',serial);
    emit('src/app7/program.c',exact+'\n');
    await assert.rejects(verifySeven(run),/checkout request changed/);
  });

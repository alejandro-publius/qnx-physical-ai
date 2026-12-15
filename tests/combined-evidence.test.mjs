import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,readdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {verifyCombined} from '../scripts/verify-combined.mjs';
import {sha} from '../twins/bench/i2c/matrix.mjs';

const read=name=>readFileSync(new URL('../climate/'+name,import.meta.url));
const packet=kind=>read('verified/seven-'+kind+'.json');
function change(kind,edit){
  const p=JSON.parse(packet(kind));
  edit(p.data);
  p.digest=sha(JSON.stringify(p.data));
  const bytes=Buffer.from(JSON.stringify(p)+'\n');
  assert.ok(!packet(kind).equals(bytes));
  return {[kind]:bytes};
}

test('Combined restart evidence reproduces the exact checkout, stage, observer and 18 guest rows',async()=>{
  const r=await verifyCombined(),{data}=JSON.parse(packet('qnx'));
  assert.equal(r.source,'ceb1b903ac660e36f5daf57612f3feafdf961d93f784d1b6819a709e7f5c4bcd');
  assert.equal(r.sensor,sha(read('bounded.c')));
  assert.equal(r.inputs,sha(read('verified/seven-inputs.sha256')));
  assert.equal(r.patch,sha(read('all-seven.patch')));
  assert.deepEqual([r.stagedFiles,r.matchedBinaries],[36,8]);
  assert.deepEqual([r.host.platform,r.host.passed,r.guest.target,r.guest.passed,
    r.guest.observations,r.guest.controls],['darwin arm64',7,'QNX 8.0.0 x86_64',7,14,4]);
  assert.equal(r.host.digest,JSON.parse(packet('host')).digest);
  assert.equal(r.guest.digest,JSON.parse(packet('qnx')).digest);
  assert.equal(r.guest.build,sha(data.build));
  assert.equal(r.guest.serial,sha(data.serial));
  assert.ok(data.build.includes(r.observer+'  src/observe.sh\n'));
  assert.ok(data.serial.startsWith('HUB-START '+data.token+' '+r.plan+'\n'));
});

test('A different patch, sensor source, manifest or passing checkout cannot replace the recorded one',async()=>{
  for(const [key,path,reason] of [
    ['patch','all-seven.patch',/Changed all-seven/],['bounded','bounded.c',/differs from bounded/],
    ['inputs','verified/seven-inputs.sha256',/Changed input manifest/]
  ])await assert.rejects(verifyCombined({[key]:Buffer.concat([read(path),Buffer.from('\n')])}),reason);
  const other=readFileSync(new URL('../twins/bench/i2c/checkout/fixed.json',import.meta.url));
  await assert.rejects(verifyCombined({host:other}),/patched checkout/);
  await assert.rejects(verifyCombined(change('host',d=>d.files[8]=sha('different client'))),/patched checkout/);
  await assert.rejects(verifyCombined(change('host',d=>d.platform='linux x64')),/Different archived/);
});

test('Changed checksums, boot metadata, control rows and application outcomes fail verification',async()=>{
  for(const kind of ['host','qnx']){
    const p=JSON.parse(packet(kind));
    p.digest='0'.repeat(64);
    await assert.rejects(verifyCombined({[kind]:Buffer.from(JSON.stringify(p))}),/checksum differs/);
  }
  for(const [before,after,reason] of [
    ['cpus=2','cpus=1',/Unexpected QNX target/],
    ['HUB-END ','HUB-END 0',/Unexpected QNX target/],
    ['7 1 APP 7','7 0 APP 7',/Wrong row order/],
    ['APP 7 4 9 -4 1 0 0 73 0 0 1','APP 7 4 9 -4 0 0 0 73 0 0 0',/matching application pairs/]
  ])await assert.rejects(verifyCombined(change('qnx',d=>d.serial=d.serial.replace(before,after))),reason);
  for(const pair of ['0 0','0 1','1 0','1 1']){
    const prefix='\n'+pair+' APP 2 ';
    await assert.rejects(verifyCombined(change('qnx',d=>d.serial=d.serial.replace(prefix+'7794',prefix+'7793'))),
      /LCD controls/);
  }
  await assert.rejects(verifyCombined(change('host',d=>d.rows[0]=d.rows[0].replace('APP 1 1','APP 1 2'))),
    /matching application pairs/);
});

test('Resealed build changes fail for the observer, controls, prior builds and new SHT3x binary',async()=>{
  for(const [file,reason] of [['src/observe.sh',/changed observer/],['src/bin/hub-case0',/Different archived binary/],
    ['src/bin/hub-case6',/Different archived binary/],['src/bin/hub-case7',/Different archived checkout/]]){
    await assert.rejects(verifyCombined(change('qnx',d=>{
      const line=d.build.split('\n').find(s=>s.endsWith('  '+file));
      d.build=d.build.replace(line,sha('substitution')+'  '+file);
    })),reason);
  }
});

test('CLI works outside the checkout, cleans up temporary stages and rejects unsupported arguments',t=>{
  const dir=mkdtempSync(join(tmpdir(),'combined verification '));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const script=fileURLToPath(new URL('../scripts/verify-combined.mjs',import.meta.url));
  const cli=arg=>spawnSync(process.execPath,[script,arg],{
    cwd:dir,encoding:'utf8',timeout:30000,env:{...process.env,TMPDIR:dir}});
  const ok=cli('--json');
  assert.equal(ok.status,0,ok.stderr);
  assert.equal(JSON.parse(ok.stdout).guest.passed,7);
  assert.ok(!ok.stdout.includes(dir));
  assert.deepEqual(readdirSync(dir),[]);
  const bad=cli('--run');
  assert.equal(bad.status,2);
  assert.match(bad.stderr,/Use node scripts\/verify-combined/);
});

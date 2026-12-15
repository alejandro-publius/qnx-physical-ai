import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,readFileSync,writeFileSync,appendFileSync,existsSync,symlinkSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {sha} from '../twins/bench/i2c/matrix.mjs';
import {diff} from '../twins/bench/i2c/recovery/apps.mjs';
import {file} from '../twins/bench/i2c/selection/plan.mjs';
import {seed,checkoutModel,readSource,host,wrap,own} from '../twins/bench/i2c/checkout/suite.mjs';
import {planHeader,observer} from '../twins/bench/i2c/checkout/judge.mjs';

const script=fileURLToPath(new URL('../scripts/review-patch.mjs',import.meta.url));
const marker='PRIVATE_CI_RECORD_TEXT';
const fixed=JSON.parse(own('fixed.json')),library=JSON.parse(own('library.json'));
const model=checkoutModel();

function setup(t){
  const dir=mkdtempSync(join(tmpdir(),'hub-ci-return-'));
  t.after(()=>rmSync(dir,{force:true,recursive:true}));
  const path=f=>join(dir,f);
  const write=(name,data)=>writeFileSync(path(name),data);
  write('fixed.diff',diff(63));write('library.diff',diff(33));
  let count=0;
  function run(code,input,packet,...opts){
    const name='record-'+(++count);
    const args=[script,input];
    if(packet){
      write(name,JSON.stringify(packet));
      args.push('--result',name);
    }
    const out=name+'.json',md=name+'.md';
    const r=spawnSync(process.execPath,[...args,...opts,'--json',out,'--markdown',md],
      {cwd:dir,encoding:'utf8',timeout:15000});
    assert.equal(r.status,code,r.error?.message||r.stderr||r.stdout);
    const logs=r.stdout+r.stderr;
    assert.ok(!logs.includes(dir)&&!logs.includes(marker));
    if(code===2){
      assert.equal(existsSync(path(out))||existsSync(path(md)),false);
      return logs;
    }
    const body=readFileSync(path(out),'utf8');
    assert.ok(!body.includes(marker)&&!body.includes(dir));
    assert.equal(readFileSync(path(md),'utf8'),r.stdout);
    return {report:JSON.parse(body),text:r.stdout};
  }
  return {dir,path,write,run};
}

test('Returned host results preserve the archive decision or block a failed rerun',t=>{
  const {run}=setup(t);
  const {report,text}=run(0,'fixed.diff',fixed,'--strict');
  assert.deepEqual(report.result,{platform:fixed.data.platform,guest:false,passed:7,total:7,
    source:report.after.source,checksum:fixed.digest,failed:[]});
  assert.match(text,/Returned host record/);
  assert.ok(text.includes(fixed.digest)&&text.includes(report.result.source));
  assert.equal(run(0,'library.diff').report.decision,'allow');
  const incomplete=run(1,'library.diff',library);
  assert.equal(incomplete.report.result.passed,3);
  assert.equal(incomplete.report.result.failed.length,4);
  assert.match(incomplete.text,/failing programs/);
});

test('A real host rerun of a changed client matches seven checks but leaves one candidate build unverified',t=>{
  const {path,run}=setup(t);
  seed('fixed',path('checkout'));
  appendFileSync(join(path('checkout'),file('program2.c')),'\n/* '+marker+' */\n');
  const candidate=host(readSource(path('checkout')),model);
  for(const args of [[],['--strict']]){
    const {report,text}=run(1,'checkout',candidate,...args);
    assert.equal(report.result.passed,7);
    assert.equal(report.result.source,report.after.source);
    assert.deepEqual([report.after.known,report.after.passed,report.after.unknown],[6,6,1]);
    assert.match(text,/Host results cannot supply missing QNX evidence/);
  }
  run(2,'checkout',fixed);
  run(2,'fixed.diff',candidate);
  // Protocol fixture for policy checks only. The synthetic record uses host
  // rows and exists only in this temporary test, never as target evidence.
  const fixture=guestFixture(candidate.data);
  const {report,text}=run(0,'checkout',fixture,'--strict');
  assert.equal(report.result.guest,true);
  assert.equal(report.result.passed,7);
  assert.equal(report.after.unknown,1);
  assert.equal(report.result.platform,model.target);
  assert.equal(report.result.checksum,fixture.digest);
  assert.match(text,/Returned QNX record/);
  assert.match(text,/archive counts stay unchanged/);
  assert.match(run(1,'checkout',fixture,'--base','checkout').text,/baseline includes unverified/);
  const failed=structuredClone(candidate.data);
  failed.rows[7]=library.data.rows[7]; // alternate LCD still returns success
  assert.equal(run(1,'checkout',guestFixture(failed)).report.result.passed,6);
  const badControl=structuredClone(fixture.data);
  badControl.serial=badControl.serial.replace('GUEST cpus=2','GUEST cpus=4');
  run(2,'checkout',wrap(badControl));
});

function guestFixture({files,rows}){
  const token='b'.repeat(32),id=sha(planHeader(model,files,token));
  const bins=['-env','-bus',0,1,2,3,4,5,6,7,8].map(n=>'src/bin/hub-case'+n);
  const build=[...bins,'output/ifs.bin','output/disk-qemu.vmdk'].map(name=>sha(name)+'  '+name)
    .concat(sha(observer(token,id))+'  src/observe.sh').join('\n')+'\n';
  const serial=['HUB-START '+token+' '+id,model.target,'KERNEL '+model.kernel,'COMPILER '+model.compiler,
    'GUEST cpus=2 parent=10',...[...model.controls,...rows].map((r,i)=>Math.floor(i/2)+' '+i%2+' '+r),
    'HUB-END '+token].join('\n');
  return wrap({schema:'hub.checkout/1',kind:'qnx',basis:model.basis,files,token,serial,build});
}

test('The gate rejects malformed, conflicting or mismatched returns before writing any report',t=>{
  const {run,path,write}=setup(t);
  const conflict=structuredClone(fixed.data);
  conflict.rows[7]=library.data.rows[7];
  for(const packet of [
    library,{...fixed,digest:'0'.repeat(64)},wrap(conflict),guestFixture(conflict),
    wrap({...fixed.data,platform:marker}),wrap({...fixed.data,basis:'0'.repeat(64)})
  ])assert.match(run(2,'fixed.diff',packet),/Rerun rejected/);
  write('invalid.json','{"bad":'+marker+'}');
  write('oversize',Buffer.alloc(32769));
  write('saved.json',JSON.stringify(fixed));
  symlinkSync(path('saved.json'),path('linked.json'));
  for(const f of ['invalid.json','oversize','linked.json','missing.json']){
    run(2,'fixed.diff',null,'--result',f);
  }
  run(2,'fixed.diff',fixed,'--result','saved.json');
});

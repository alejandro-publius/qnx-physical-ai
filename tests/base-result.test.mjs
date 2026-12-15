import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {diff} from '../twins/bench/i2c/recovery/apps.mjs';
import {wrap} from '../twins/bench/i2c/checkout/suite.mjs';

const local=name=>fileURLToPath(new URL('../'+name,import.meta.url));
const cli=local('scripts/review-patch.mjs');
const sensor=local('climate/all-seven.patch');
const qnx=local('climate/verified/seven-qnx.json');
const host=local('climate/verified/seven-host.json');
const baseline=['--base',sensor,'--base-result',qnx];

function setup(t){
  const dir=mkdtempSync(join(tmpdir(),'hub-base-result-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const write=(name,body)=>writeFileSync(join(dir,name),body);
  let n=0;
  function run(code,...args){
    const file=join(dir,'review-'+(++n)+'.json');
    const r=spawnSync(process.execPath,[cli,...args,'--json',file],{cwd:dir,encoding:'utf8',timeout:15000});
    assert.equal(r.status,code,r.error?.message||r.stderr||r.stdout);
    if(code===2){
      assert.equal(r.stdout,'');
      assert.ok(!existsSync(file));
      return r.stderr;
    }
    return {text:r.stdout,report:JSON.parse(readFileSync(file,'utf8'))};
  }
  return {write,run};
}

test('An accepted QNX result can become the next baseline without changing either archive count',t=>{
  const {run,write}=setup(t);
  const candidate=['--result',qnx,'--strict'];
  assert.match(run(1,sensor,'--base',sensor,...candidate).text,/baseline includes unverified/);
  const {text,report}=run(0,sensor,...baseline,...candidate);
  assert.match(text,/Baseline QNX record/);
  assert.match(text,/Returned QNX record/);
  assert.equal(report.baseResult.source,report.before.source);
  assert.equal(report.baseResult.checksum,JSON.parse(readFileSync(qnx)).digest);
  assert.deepEqual(report.baseResult,report.result);
  assert.deepEqual([report.before.known,report.after.known,report.baseResult.passed,report.result.passed],[6,6,7,7]);
  write('fixed.patch',diff(63));
  const output=run(0,'fixed.patch',...baseline,'--brief','--strict').text;
  assert.match(output,/Baseline +QNX guest .*7\/7 passed .*6\/7 in archive/);
  assert.match(output,/^PASS /m);
});

test('The sole unarchived baseline program still blocks a regression under the default policy',t=>{
  const {run,write}=setup(t);
  write('revert-sensor.patch',diff(63 & ~8));
  const {report,text}=run(1,'revert-sensor.patch',...baseline);
  assert.equal(report.decision,'block');
  assert.deepEqual([report.before.passed,report.after.passed,report.affected],[6,6,1]);
  assert.match(text,/regresses SHT3x sensor/);
  // Explicit evidence for one side never covers an unverified candidate.
  for(const extra of [[],['--result',host]]){
    assert.match(run(1,sensor,...baseline,...extra).text,/candidate needs new QNX evidence/);
  }
});

test('Both sides require exact inputs and a baseline result must come from a QNX guest',t=>{
  const {run,write}=setup(t);
  write('fixed.patch',diff(63));
  assert.match(run(2,sensor,'--base-result',qnx),/requires an explicit --base/);
  assert.match(run(2,sensor,'--base',sensor,'--base-result',host,'--result',qnx),/requires a QNX guest/);
  assert.match(run(2,sensor,'--base','fixed.patch','--base-result',qnx,'--result',qnx),/Baseline rerun rejected/);
  assert.match(run(2,'fixed.patch',...baseline,'--result',qnx),/Rerun rejected/);
  run(2,sensor,...baseline,'--base-result',qnx);
  const {data}=JSON.parse(readFileSync(qnx));
  // Temporary protocol fixtures only. Break a control, then change the sensor
  // outcome alone to distinguish a rejected packet from a verified failure.
  for(const [name,id,code] of [['control',2,2],['failure',7,1]]){
    const serial=data.serial.replace(new RegExp('APP '+id+' (\\d+) 9 -4 1 0 0 73 0 0 1'),'APP '+id+' $1 9 -4 0 0 0 73 0 0 0');
    assert.notEqual(serial,data.serial);
    write(name,JSON.stringify(wrap({...data,serial})));
    const output=run(code,'fixed.patch','--base',sensor,'--base-result',name);
    if(code===1)assert.match(output.text,/baseline QNX run failed for SHT3x sensor/);
  }
});

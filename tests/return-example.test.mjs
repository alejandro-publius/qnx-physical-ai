import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {existsSync,mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {returnExamplePatch} from '../scripts/return-example.mjs';
import {selectionData} from '../lib/selection.mjs';
import {inputs,sha} from '../twins/bench/i2c/matrix.mjs';
import {keys,file} from '../twins/bench/i2c/selection/plan.mjs';
import {diff} from '../twins/bench/i2c/recovery/apps.mjs';
import {checkoutModel} from '../twins/bench/i2c/checkout/suite.mjs';
import {applySampleDiff} from '../twins/bench/i2c/checkout/diff.mjs';
import {assessImpact} from '../twins/bench/i2c/checkout/impact.mjs';
import {bindPatchResult} from '../twins/bench/i2c/checkout/return.mjs';

const example='scripts/return-example.mjs';
const read=path=>readFileSync(path,'utf8');
const {sources}=inputs();
const original=Object.fromEntries(keys.map(k=>[file(k),sources[k]]));
const model=checkoutModel();

function tmp(t){
  const dir=mkdtempSync(join(tmpdir(),'hub return-'));
  t.after(()=>rmSync(dir,{force:true,recursive:true}));
  return dir;
}
function run(cwd,status,...args){
  const result=spawnSync(process.execPath,args,{cwd,encoding:'utf8',timeout:90000});
  assert.equal(result.status,status,result.error?.message||result.stderr||result.stdout);
  return result.stdout;
}

test('The practice patch changes only the LCD condition compared with the recorded repair',()=>{
  const repaired=applySampleDiff(original,diff(63));
  const patch=returnExamplePatch(),tree=applySampleDiff(original,patch);
  const lcd=file('program2.c');
  assert.deepEqual(keys.map(file).filter(path=>tree[path]!==repaired[path]),[lcd]);
  assert.equal(tree[lcd],repaired[lcd].replace('if (smbus_cleanup(BUS)) return 1;',
    'if (smbus_cleanup(BUS) != I2C_SUCCESS) return 1;'));
});

test('A fresh seven-client host result binds to the practice patch and no other selection',async t=>{
  const dir=tmp(t),out=join(dir,'new run');
  const printed=run(process.cwd(),0,example,out);
  assert.match(printed,/7\/7 host.*6\/7 match recorded QNX/);
  assert.deepEqual(readdirSync(out).sort(),['change.patch','result.json']);
  const patch=read(join(out,'change.patch')),data=read(join(out,'result.json'));
  assert.equal(patch,returnExamplePatch());
  for(const path of [dir,process.cwd()])assert.ok(!(printed+patch+data).includes(path));
  const impact=await assessImpact(model,original,applySampleDiff(original,patch),sha);
  const packet=JSON.parse(data),result=await bindPatchResult(model,impact,packet,sha);
  assert.equal(packet.data.rows.length,14);
  assert.deepEqual([result.guest,result.passed,result.known,result.disagreements],[false,7,6,0]);
  assert.deepEqual(result.apps.filter(a=>!a.ref).map(a=>a.name),['LCD 1602']);
  const other=await assessImpact(model,original,applySampleDiff(original,diff(63)),sha);
  await assert.rejects(bindPatchResult(model,other,packet,sha),/sources/);
  run(process.cwd(),2,example,out);
  assert.equal(read(join(out,'result.json')),data);
  run(process.cwd(),2,example,join(dir,'other'),join(out,'change.patch'));
  assert.ok(!existsSync(join(dir,'other')));
});

test('An extracted offline kit rebuilds the example and still blocks missing QNX evidence',t=>{
  const dir=tmp(t);
  writeFileSync(join(dir,'kit.zip'),selectionData().kit);
  execFileSync('unzip',['-q','kit.zip'],{cwd:dir});
  run(dir,0,example,'practice');
  const report='scripts/review-patch.mjs';
  run(dir,1,report,'practice/change.patch','--result','practice/result.json','--json','review.json');
  const checked=JSON.parse(read(join(dir,'review.json')));
  assert.equal(checked.decision,'block');
  assert.deepEqual([checked.result.guest,checked.result.passed,checked.after.known],[false,7,6]);

  // Modifying a bundled caller patch must stop before compilation.
  const edits=join(dir,'clients.patch');
  writeFileSync(edits,read(edits).replace('+    if (smbus_cleanup(BUS)) return 1;',
    '+    if (smbus_cleanup(BUS)) return 0;'));
  run(dir,2,example,'altered');
  assert.ok(!existsSync(join(dir,'altered')));
});

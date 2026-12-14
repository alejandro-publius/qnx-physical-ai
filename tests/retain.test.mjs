import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,rmSync,mkdirSync,mkdtempSync} from 'node:fs';
import {execFileSync,spawnSync} from 'node:child_process';
import {join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {recordedGuest} from '../twins/bench/i2c/recording.mjs';
import {home,read,pins,patches,inputs,verify} from '../twins/bench/i2c/matrix.mjs';
import {contract} from '../twins/bench/i2c/keep.mjs';
import {patchKit,patchReport} from '../lib/patch.mjs';
import {buildReview} from '../scripts/build-review.mjs';
import {reviewReturn} from '../twins/bench/i2c/review-return.mjs';

test('the released QNX guest is tracked separately and all 168 observations match',()=>{
  const {guest,host}=patchReport(undefined,false);
  assert.deepEqual(guest,recordedGuest());
  assert.equal(guest.platform,'QNX 8.0.0 x86_64');
  assert.equal(guest.provenance,'included');
  assert.equal(guest.rows.length,168);
  assert.deepEqual(guest.rows,host.rows);
  const text=read('qnx.txt'),id=text.split(' ')[1];
  assert.throws(()=>verify(text.replace('checked 8 os failed OBS 9 1 1 -4 1 1','checked 8 os failed OBS 9 1 1 -4 0 0'),'qnx',id));
  assert.equal(buildReview(),readFileSync(new URL('../QNX-Hub-Review.html',import.meta.url),'utf8'));
});
test('all 84 rehearsal observations are bound to the three revisions',()=>{
  const packet=JSON.parse(read('rehearsal.json')),check=p=>reviewReturn(p,contract());
  assert.deepEqual(check(packet).map(r=>[r.reported,r.clean,r.pass]),[[12,14,false],[14,14,true],[12,14,false]]);
  for(const [i,run] of packet.runs.entries())for(const k of run.observations.keys()){
    const p=structuredClone(packet);p.runs[i].observations[k][7]^=1;assert.throws(()=>check(p));
  }
  for(const edit of [p=>p.runs.reverse(),p=>p.target='QNX 8.0.0 x86_64',p=>p.runs[0].observations.pop(),
    p=>p.contract='x',p=>p.runs[1].pass=true,p=>p.runs[1].source='0'.repeat(64)]) {
    const p=structuredClone(packet);edit(p);assert.throws(()=>check(p));
  }
});
test('a reviewer can regenerate and check the report using only the exported kit',{timeout:90000},t=>{
  const dir=mkdtempSync(join(tmpdir(),'hub-export-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  writeFileSync(join(dir,'kit.zip'),patchKit());
  execFileSync('unzip',['-q','kit.zip'],{cwd:dir});
  execFileSync(process.execPath,['recording.mjs'],{cwd:dir});
  execFileSync(process.execPath,['keep.mjs','--demo'],{cwd:dir,timeout:80000});
  const report=JSON.parse(readFileSync(join(dir,'review.json'),'utf8'));
  assert.deepEqual(report.runs,JSON.parse(read('rehearsal.json')).runs);
  assert.equal(report.target,process.platform+' '+process.arch);
});
test('same check kept in another sample tree detects a later regression',{timeout:100000},t=>{
  const dir=mkdtempSync(join(tmpdir(),'hub-checkout-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const tree=join(dir,'project'),path=k=>join(tree,...pins[k].raw.split('/').slice(3));
  for(const [key,data] of Object.entries(inputs().sources)){
    if(key==='upstream.c')continue;
    mkdirSync(dirname(path(key)),{recursive:true});writeFileSync(path(key),data);
  }
  const apply=key=>execFileSync('git',['apply','--whitespace=nowarn','-'],{cwd:tree,input:read(key),env:{PATH:process.env.PATH,GIT_CEILING_DIRECTORIES:dir}});
  const run=(name,status)=>{
    const cwd=join(dir,name);mkdirSync(cwd);
    const r=spawnSync(process.execPath,[join(home,'keep.mjs'),'--check',tree],{cwd,encoding:'utf8',timeout:25000});
    assert.equal(r.status,status,r.stderr);
    return reviewReturn(JSON.parse(readFileSync(join(cwd,'review.json'))),contract())[0];
  };
  apply(patches[0]);apply(patches[1]);assert.equal(run('before',1).reported,12);
  apply(patches[2]);assert.equal(run('after',0).reported,14);
  const app=path('servo.c');
  const changed=readFileSync(app,'utf8').replace('return pwm_driver_pca9685_destroy_checked(&driver) != EOK;', '(void)pwm_driver_pca9685_destroy_checked(&driver); return 0;');
  writeFileSync(app,changed);
  const missed=run('next',1);
  assert.deepEqual(missed.misses.map(r=>r.id),[8,8]);assert.equal(missed.clean,14);
  assert.equal(readFileSync(app,'utf8'),changed);
  const broken=spawnSync(process.execPath,[join(home,'keep.mjs'),'--check',join(dir,'no-such-tree')],{cwd:dir});
  assert.equal(broken.status,2);
});
test('three host reports on pinned upstream main are independent of the PR recovery patch',{timeout:100000},t=>{
  const root=mkdtempSync(join(tmpdir(),'hub-public-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const tree=join(root,'sources');
  for(const [key,text] of Object.entries(inputs().sources)){
    if(key==='pr3.c')continue;
    const file=join(tree,...pins[key].raw.split('/').slice(3));
    mkdirSync(dirname(file),{recursive:true});writeFileSync(file,text);
  }
  for(const [name,changes,expected] of [
    ['upstream',[],0],['direct',patches.slice(0,2),12],['fixed',patches.slice(2),14]
  ]){
    for(const patch of changes)execFileSync('git',['apply','--whitespace=nowarn','-'],{
      cwd:tree,input:read(patch),env:{PATH:process.env.PATH,GIT_CEILING_DIRECTORIES:root}});
    const cwd=join(root,name);mkdirSync(cwd);
    const r=spawnSync(process.execPath,[join(home,'keep.mjs'),'--check',tree],{cwd,encoding:'utf8',timeout:30000});
    assert.equal(r.status,expected===14?0:1,r.stderr);
    const recorded=JSON.parse(readFileSync(new URL('../docs/checkouts/'+name+'.json',import.meta.url)));
    const [verdict]=reviewReturn(recorded,contract());
    assert.equal(verdict.clean,14);assert.equal(verdict.reported,expected);
    assert.deepEqual(JSON.parse(readFileSync(join(cwd,'review.json'))).runs,recorded.runs);
  }
});

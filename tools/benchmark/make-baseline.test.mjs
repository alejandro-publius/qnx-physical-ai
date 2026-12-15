import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {inputs,sha} from '../../twins/bench/i2c/matrix.mjs';
import {file,keys} from '../../twins/bench/i2c/selection/plan.mjs';
import {checkoutModel,own} from '../../twins/bench/i2c/checkout/suite.mjs';
import {applySampleDiff} from '../../twins/bench/i2c/checkout/diff.mjs';
import {assessImpact} from '../../twins/bench/i2c/checkout/impact.mjs';
import {bindPatchResult} from '../../twins/bench/i2c/checkout/return.mjs';
import {checkDependencies,compare} from './make-baseline.mjs';

const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const trial=JSON.parse(read('trial.json')),saved=JSON.parse(read('make-baseline.json'));
const lcd=trial.reviews.find(r=>r.mask===35);
const rows=lcd.programs.flatMap(p=>p.rows);

test('a clean Make invocation compiles only the seven binaries, never missing .d files',t=>{
  const cwd=mkdtempSync(join(tmpdir(),'hub-make-check-'));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  const ids=trial.baseline.programs.map(p=>p.id);
  writeFileSync(join(cwd,'host.c'),'');
  // Record even failed attempts. Make ignores failures while rebuilding
  // optional includes, so counting successful recipes alone can miss them.
  writeFileSync(join(cwd,'cc'),`#!/bin/sh
for arg do output=$arg; done
printf '%s\\n' "$output" >> calls
case "$output" in *.d) exit 1;; esac
`,{mode:0o700});
  execFileSync('make',['-srR','-f',join(import.meta.dirname,'baseline.mk'),'ids='+ids.join(' '),'all'],
    {cwd,env:{PATH:cwd+':'+process.env.PATH,TMPDIR:cwd,LC_ALL:'C'}});
  assert.deepEqual(readFileSync(join(cwd,'calls'),'utf8').trim().split('\n'),ids.map(id=>'client-'+id));
});

test('saved Make run matches the recipe, every selection and all 84 timed-trial observations',()=>{
  assert.equal(saved.schema,'hub.make-baseline/1');
  assert.equal(saved.basis,trial.basis);
  assert.equal(saved.driver,sha(read('make-baseline.mjs')));
  assert.equal(saved.makefile,sha(read('baseline.mk')));
  const stages=[saved.baseline,...saved.edits],revisions=[trial.baseline,...trial.reviews];
  assert.equal(stages.length,revisions.length);
  stages.forEach((s,i)=>assert.deepEqual(s,compare(revisions[i],s.make,s.rows)));
  assert.equal(saved.observations,sha(JSON.stringify(saved.edits.map(e=>e.rows))));
  assert.equal(saved.observations,JSON.parse(read('report.json')).expected);
  const ids=trial.baseline.programs.map(p=>p.id);
  for(const id of ids){
    const deps=saved.dependencies[id];
    assert.deepEqual(checkDependencies(id,'client-'+id+': '+deps.join(' ')),deps);
  }
  assert.deepEqual(saved.control,[1,33].map(mask=>({mask,make:[],staleFailedClose:ids})));
  assert.deepEqual(saved.summary,{candidates:42,make:18,hub:18,matched:84,stale:14});
});

test('the previous passing host record is rejected even though all fourteen rows are unchanged',async()=>{
  const prior=JSON.parse(own('fixed.json')),model=checkoutModel(),f=saved.followUp;
  const src=inputs().sources,original=Object.fromEntries(keys.map(k=>[file(k),src[k]]));
  const tree=applySampleDiff(original,read('../../climate/all-seven.patch'));
  const plan=await assessImpact(model,original,tree,sha);
  assert.equal(f.source,plan.after.source);
  assert.deepEqual(f.rows,prior.data.rows);
  assert.deepEqual(f.rows,saved.edits.at(-1).rows);
  assert.deepEqual(f.make,[7]);
  assert.deepEqual(f.unchangedRebuild,[]);
  assert.equal(f.archiveMatches,plan.after.known);
  assert.deepEqual(f.missing,plan.apps.filter(a=>!a.after.known).map(a=>a.id));
  await assert.rejects(bindPatchResult(model,plan,prior,sha),/sources do not match/);
  for(const [name,record,decision] of [['host',f.local,'block'],['qnx',f.guest,'allow']]){
    const packet=JSON.parse(read('../../climate/verified/seven-'+name+'.json'));
    const checked=await bindPatchResult(model,plan,packet,sha);
    assert.deepEqual(f.rows,checked.apps.flatMap(a=>a.results.map(r=>r.raw)));
    assert.deepEqual(record,{passed:checked.passed,decision,checksum:packet.digest});
  }
});

test('the same build count for a different program is a mismatch',()=>{
  assert.deepEqual(compare(lcd,[2],rows).hub,[2]);
  assert.throws(()=>compare(lcd,[4],rows),/different clients/);
  assert.throws(()=>compare(lcd,[2,2],rows),/different clients/);
});

test('stale fault data fails even when the program still fails',()=>{
  const first=trial.reviews[0];
  assert.equal(first.passed,trial.baseline.passed);
  const stale=first.programs.flatMap(p=>p.rows);
  stale[1]=trial.baseline.programs[0].rows[1];
  assert.throws(()=>compare(first,first.programs.map(p=>p.id),stale),/observation mismatch/);
  assert.throws(()=>compare(lcd,[2],rows.slice(1)),/observation mismatch/);
});

test('require the right caller, common helper and both PCA9685 files',()=>{
  const deps='client-8: host.c ./rpi_i2c.h helpers.inc application.inc \\\n app8/program.c pca9685.c pca9685.h\n';
  assert(checkDependencies(8,deps).includes('rpi_i2c.h'));
  for(const file of ['app8/program.c','helpers.inc','pca9685.c','pca9685.h']){
    assert.throws(()=>checkDependencies(8,deps.replace(file,'')),/dependency/);
  }
  assert.throws(()=>checkDependencies(8,deps.replace('client-8','client-2')),/target/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {formatTrial,runImpactTrial} from '../scripts/impact-trial.mjs';

const script=fileURLToPath(new URL('../scripts/impact-trial.mjs',import.meta.url));
const cli=(...args)=>spawnSync(process.execPath,[script,...args],{encoding:'utf8',timeout:120000});

test('a cold start and six cumulative reviews use only preceding evidence',async()=>{
  const result=await runImpactTrial({recorded:true});
  assert.equal(result.host,null);
  assert.match(formatTrial(result),/Recorded observations only/);
  const {baseline,reviews,summary}=result;
  assert.deepEqual(summary,{builds:42,selected:18,reusable:24,matchedRows:48,
    callerOnlyRows:76,staleRows:14,missedPasses:3});
  const all=[baseline,...reviews];
  assert.deepEqual(all.map(r=>[r.mask,r.selected,r.reusable,r.passed]),[
    [0,7,0,0],[1,7,0,0],[33,7,0,3],[35,1,6,4],[39,1,6,5],[47,1,6,6],[63,1,6,7]
  ]);
  assert.deepEqual(reviews.slice(2).map(r=>r.programs.filter(p=>!p.reuse).map(p=>p.id)),[[2],[4],[7],[8]]);
  for(const [i,revision] of reviews.entries()){
    const previous=all[i];
    assert.notEqual(revision.source,previous.source);
    for(const program of revision.programs){
      const prior=previous.programs.find(p=>p.id===program.id);
      assert.equal(program.inputs.length,program.id===8?5:3);
      assert.equal(program.reuse,program.inputs.every((hash,j)=>hash===prior.inputs[j]));
      assert.equal(program.rows.length,2);
      if(program.reuse)assert.deepEqual(program.rows,prior.rows);
      if(i<2){
        assert.equal(program.callerOnly,true);
        assert.equal(program.staleRows,1);
        assert.equal(program.rows[0],prior.rows[0]);
        assert.notEqual(program.rows[1],prior.rows[1]);
      }
    }
  }
  assert.deepEqual(reviews[1].programs.filter(p=>p.missedPass).map(p=>p.id),[1,5,6]);
});

test('fresh host pairs reproduce the full QNX comparison including known failures',{timeout:125000},async()=>{
  const fresh=cli('--json');
  assert.equal(fresh.status,0,fresh.stderr);
  const report=JSON.parse(fresh.stdout);
  assert.equal(report.host,process.platform+' '+process.arch);
  assert.match(formatTrial(report),/48\/48 reused observations matched the fresh host runs/);
  const recorded=cli('--recorded','--json');
  assert.equal(recorded.status,0,recorded.stderr);
  assert.deepEqual({...report,host:null},JSON.parse(recorded.stdout));
});

test('the trial rejects external candidates and ambiguous modes before compilation',()=>{
  for(const args of [['untrusted.patch'],['--recorded','--recorded'],['--json','--result']]){
    const result=cli(...args);
    assert.equal(result.status,2);
    assert.equal(result.stdout,'');
    assert.match(result.stderr,/^node scripts\/impact-trial.mjs/);
  }
});

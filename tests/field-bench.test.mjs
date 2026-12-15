import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync,mkdtempSync,readFileSync,rmSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {inputs,sha} from '../twins/bench/i2c/matrix.mjs';
import {file,keys} from '../twins/bench/i2c/selection/plan.mjs';
import {checkoutModel,put,wrap} from '../twins/bench/i2c/checkout/suite.mjs';
import {fieldCallers} from '../twins/bench/i2c/checkout/copies.mjs';
import {inspectField,inspectOutcomes,inspectQnxField,fieldStages} from '../twins/bench/field/judge.mjs';
import {runField} from '../scripts/field-bench.mjs';

const read=path=>JSON.parse(readFileSync(new URL('../'+path,import.meta.url)));
const sample=read('twins/bench/field/host.json');
const linux=read('twins/bench/field/linux.json');
const qnx=read('twins/bench/field/qnx.json');
const {sources}=inputs(),model=checkoutModel();
const original=Object.fromEntries(keys.map(k=>[file(k),sources[k]]));
const verify=packet=>inspectField(packet,model,original,sha);
const temp=t=>{
  const path=mkdtempSync(join(tmpdir(),'hub field-'));
  t.after(()=>rmSync(path,{recursive:true,force:true}));
  return path;
};
const script=fileURLToPath(new URL('../scripts/field-bench.mjs',import.meta.url));
const cli=(...args)=>spawnSync(process.execPath,[script,...args],{encoding:'utf8',timeout:90000});

test('the three guest summaries match both hosts and remain distinct from a full local capture',async()=>{
  const compare=(out,a=sample,b=linux)=>inspectOutcomes(out,a,b,model,original,sha);
  const result=await compare(qnx);
  assert.equal(result.matched,18);
  assert.equal(qnx.digest,'62c8ee37f8d283dc40647ae9ea75804fa838de42ccdae2e0ff87f0d4fd679cd7');
  assert.equal(linux.digest,'9214f47fad5abd1555a40b9e3fbbadd3c48ab18ad018e990efd2437c5f69fde1');
  assert.deepEqual(qnx.data.outcomes.libraryOnly[0].failed,[7794,-4,0,0,0,73]);
  assert.deepEqual(qnx.data.outcomes.checked[0].failed,[7794,-4,1,0,0,73]);
  await assert.rejects(compare(qnx,sample,sample));
  await assert.rejects(compare(sample));
  await assert.rejects(verify(qnx));
  await assert.rejects(inspectQnxField(qnx,model,original,sha));
  await assert.rejects(inspectQnxField(sample,model,original,sha));
  for(const edit of [
    d=>d.platform='darwin arm64',d=>d.fixture='f'.repeat(64),d=>d.vcpus=1,
    d=>d.receipts.push('extra'),d=>d.receipts[1]=d.receipts[0],
    d=>d.columns.reverse(),d=>d.outcomes.libraryOnly[1].failed[2]=1,
    d=>d.outcomes.original.shift(),d=>d.outcomes.checked[0].clean[0]=2,
    d=>d.outcomes.checked[0].serial='extra',d=>d.build='extra'
  ]){
    const data=structuredClone(qnx.data);
    edit(data);
    await assert.rejects(compare(wrap(data)));
  }
});

test('three pinned callers distinguish a successful close, a hidden error and an error propagated to exit',async()=>{
  const result=await verify(sample);
  assert.equal(result.digest,'a9585044685c99d92b31490b5962b8053506ca52fe604160ccad72a9e869c592');
  assert.equal(result.platform,'darwin arm64');
  const project=read('docs/reuse.json').projects.find(p=>p.repo===result.repo);
  assert.equal(project.commit,result.commit);
  assert.deepEqual(project.paths,result.apps.map(a=>a.library));
  assert.equal(Object.keys(sample.data.inputs).length,12);
  assert.deepEqual([result.observations,result.cleanPassed],[18,9]);
  assert.deepEqual(result.apps.map(a=>a.calls),[7794,2,4]);
  for(const app of result.apps){
    const outcomes=fieldStages.map(stage=>{
      const {clean,failed}=app[stage];
      assert.deepEqual([clean.calls,clean.cleanup,clean.exit,clean.next],[app.calls,0,0,73]);
      return [failed.calls,failed.cleanup,failed.exit,failed.cached,failed.lock,failed.next];
    });
    assert.deepEqual(outcomes,[[app.calls,0,0,1,16,0],[app.calls,-4,0,0,0,73],[app.calls,-4,1,0,0,73]]);
  }
  const replay=cli('verify');
  assert.equal(replay.status,0,replay.stderr);
  assert.match(replay.stdout,/Recorded host observations/);
  assert.match(replay.stdout,/18 downstream observations/);
});

test('resealing cannot substitute sources, a guest claim, stale stages or contradictory controls',async()=>{
  const stale=structuredClone(sample);
  stale.data.commit='0'.repeat(40);
  await assert.rejects(verify(stale),/checksum/);
  for(const mutate of [
    d=>d.commit='0'.repeat(40),
    d=>d.patchSha256='f'.repeat(64),
    d=>delete d.inputs[fieldCallers[0].publicHeader],
    d=>d.inputs[fieldCallers[1].caller]=fieldCallers[2].sha256,
    d=>d.passed=true,
    d=>delete d.runs.libraryOnly,
    d=>d.runs.checked=structuredClone(d.runs.libraryOnly),
    d=>d.runs.checked.data.kind='qnx',
    d=>d.runs.checked.data.platform='linux x64',
    d=>d.runs.checked.data.files[4]=d.runs.original.data.files[4],
    d=>d.runs.checked.data.rows[7]=d.runs.libraryOnly.data.rows[7],
    d=>d.runs.libraryOnly.data.rows[11]=d.runs.checked.data.rows[11],
    d=>d.runs.original.data.rows[9]='APP 4 2 9 0 0 0 0 73 0 0 0',
    d=>d.runs.libraryOnly.data.rows[1]=d.runs.original.data.rows[1],
    d=>d.runs.checked.data.rows[8]='APP 4 3 0 0 0 0 0 73 0 0 0',
    d=>d.runs.checked.data.rows.pop()
  ]){
    const data=structuredClone(sample.data);
    mutate(data);
    for(const [stage,run] of Object.entries(data.runs))data.runs[stage]=wrap(run.data);
    await assert.rejects(verify(wrap(data)),undefined,String(mutate));
  }
});

test('the reader rejects unreviewed bytes, links and existing outputs before a build',async t=>{
  const dir=temp(t),first=fieldCallers[0].caller,path=join(dir,first),out=join(dir,'new.json');
  await assert.rejects(runField(dir),/Missing input at lcd-1602/);
  put(dir,first,'#error private-source-marker\n');
  await assert.rejects(runField(dir),/Different original bytes/);
  const rejected=cli('run',dir,out);
  assert.equal(rejected.status,2);
  assert.ok(!rejected.stderr.includes('private-source-marker'));
  assert.ok(!existsSync(out));
  put(dir,'keep.json','keep');
  const existing=cli('run',dir,join(dir,'keep.json'));
  assert.equal(existing.status,2);
  assert.match(existing.stderr,/Existing outputs/);
  assert.equal(readFileSync(join(dir,'keep.json'),'utf8'),'keep');
  rmSync(path);
  symlinkSync(join(dir,'keep.json'),path);
  await assert.rejects(runField(dir),/Unexpected link/);
  put(dir,'oversized.json',Buffer.alloc(32769));
  assert.equal(cli('verify',join(dir,'oversized.json')).status,2);
});

// Explicitly opt in with a local copy. The default suite needs no network or
// third-party sources, and never substitutes a reconstructed caller for one.
if(process.env.QNX_HUB_VACT)test('fresh host builds reproduce all 42 rows from the actual pinned inputs',{timeout:100000},async t=>{
  const root=process.env.QNX_HUB_VACT,out=join(temp(t),'fresh.json');
  const run=cli('run',root,out);
  assert.equal(run.status,0,run.stderr);
  const packet=JSON.parse(readFileSync(out));
  assert.equal((await verify(packet)).platform,process.platform+' '+process.arch);
  for(const stage of fieldStages){
    const now=packet.data.runs[stage].data,prior=sample.data.runs[stage].data;
    assert.deepEqual(now.files,prior.files);
    assert.deepEqual(now.rows,prior.rows);
  }
  for(const [path,pin] of Object.entries(packet.data.inputs))assert.equal(sha(readFileSync(join(root,path))),pin);
  assert.equal(cli('verify',out).status,0);
});

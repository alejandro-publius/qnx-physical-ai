// Compile trusted, bundled sources only. The Make side never receives Hub's plan.
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,utimesSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,normalize,resolve} from 'node:path';
import {runImpactTrial} from '../../scripts/impact-trial.mjs';
import {inputs,samples,sha} from '../../twins/bench/i2c/matrix.mjs';
import {file,fingerprint,keys} from '../../twins/bench/i2c/selection/plan.mjs';
import {rec,withRevision} from '../../twins/bench/i2c/recovery/apps.mjs';
import {applySampleDiff} from '../../twins/bench/i2c/checkout/diff.mjs';
import {inspectRow} from '../../twins/bench/i2c/checkout/judge.mjs';
import {checkoutModel,host,own,put,seed} from '../../twins/bench/i2c/checkout/suite.mjs';

const here=import.meta.dirname,root=resolve(here,'../..');
const ids=samples.map(s=>s.id);
const read=path=>readFileSync(path,'utf8');
const digest=rows=>sha(JSON.stringify(rows));

// Mirror the host adapter's preparation without changing the timed recipe.
// Keep each caller in a separate include directory so paths remain stable.
function fixture(src){
  const lib=src['upstream.c'],body=rec('application.c');
  const start=lib.indexOf('#define I2C_FILENAME_FORMAT'),end=lib.indexOf('int smbus_read_byte_data');
  const cleanup=lib.match(/int smbus_cleanup\(unsigned bus_number\)\s*\{[^]*?\n\}/g);
  const defs=src['rpi_i2c.h'].match(/^#define I2C_(?:SUCCESS|ERROR_[A-Z_]+) -?\d+$/gm);
  const cut=body.indexOf('static int stop_first');
  assert(start>=0&&end>start&&cleanup?.length===1&&defs?.length===5&&cut>0,'Host fixture changed');
  const helper=lib.slice(start,end)+cleanup[0]+'\n';
  return {
    'host.c':own('host.c'),'application.inc':body.slice(cut),
    'helpers.inc':helper.replace('static pthread_mutex_t smbus_fd_mutex;',
      'static pthread_mutex_t smbus_fd_mutex = PTHREAD_MUTEX_INITIALIZER;'),
    'rpi_i2c.h':'#pragma once\n'+defs.join('\n')+'\n',
    'sys/neutrino.h':'/* Simulated transfers on the host. */\n',
    'pca9685.c':src['pca9685.c'],'pca9685.h':src['pca9685.h'],
    ...Object.fromEntries(samples.map(s=>['app'+s.id+'/program.c',src[s.file]]))
  };
}

export function checkDependencies(id,text){
  const [target,...files]=text.replaceAll('\\\n',' ').trim().split(/\s+/);
  assert.equal(target,'client-'+id+':','Wrong dependency target');
  const deps=files.map(normalize).sort();
  for(const path of ['host.c','helpers.inc','application.inc','rpi_i2c.h','app'+id+'/program.c']){
    assert(deps.includes(path),'Client '+id+' missing dependency '+path);
  }
  for(const path of ['pca9685.c','pca9685.h'])assert.equal(deps.includes(path),id===8,'Wrong wrapper dependency '+path);
  return deps;
}

function workspace(cwd,apps){
  const options={cwd,env:{PATH:process.env.PATH,TMPDIR:cwd,LC_ALL:'C'},encoding:'utf8',stdio:'pipe'};
  const previous={};
  // Older Make versions compare whole seconds. Order actual writes in the
  // past, without sleeps, future timestamps, or touching unchanged inputs.
  let clock=Math.floor(Date.now()/1000)-120;
  function stage(src){
    clock+=4;
    for(const [name,data] of Object.entries(fixture(src))){
      if(previous[name]===data)continue;
      if(Object.hasOwn(previous,name))writeFileSync(join(cwd,name),data);
      else put(cwd,name,data);
      utimesSync(join(cwd,name),clock,clock);
      previous[name]=data;
    }
  }
  function build(...flags){
    const args=['-srR','-f',join(here,'baseline.mk'),'ids='+ids.join(' '),...flags,'all'];
    const output=execFileSync('make',args,{...options,timeout:60000}).trim();
    const built=output?output.split('\n').map(Number):[];
    for(const id of built){
      assert(ids.includes(id),'Unexpected Make output');
      utimesSync(join(cwd,'client-'+id),clock+2,clock+2);
    }
    return built;
  }
  function observe(){
    return apps.flatMap(app=>[0,1].map(fault=>{
      const r=spawnSync('./client-'+app.id,[String(fault)],{...options,timeout:5000,maxBuffer:128*1024});
      assert(!r.error&&!r.signal&&[0,1].includes(r.status)&&/^APP [0-9 -]+\n$/.test(r.stderr),
        'Missing host observation for '+app.name);
      return inspectRow(r.stderr.trimEnd()+' '+r.status,app,fault).raw;
    }));
  }
  return {stage,build,observe,options};
}

export function compare(revision,built,rows){
  const hub=revision.programs.filter(p=>!p.reuse).map(p=>p.id);
  assert.deepEqual(built,hub,revision.label+' rebuilt different clients');
  assert.deepEqual(rows,revision.programs.flatMap(p=>p.rows),revision.label+' observation mismatch');
  return {mask:revision.mask,label:revision.label,source:revision.source,make:built,hub,passed:revision.passed,rows};
}

// A real follow-up outside the six edits. Use the review CLI itself to decide
// what a passing local run and the separately recorded QNX guest can support.
function followUp(work,model,prior){
  const patch=join(root,'climate/all-seven.patch');
  const original=inputs().sources;
  const tree=applySampleDiff(Object.fromEntries(keys.map(k=>[file(k),original[k]])),read(patch));
  const src=Object.fromEntries(keys.map(k=>[k,tree[file(k)]]));
  const source=fingerprint(src);
  const {cwd}=work.options;
  seed('fixed',join(cwd,'before'));
  function review(record,name,status){
    const args=[join(root,'scripts/review-patch.mjs'),patch,'--base','before','--strict','--result',record,'--json',name];
    const run=spawnSync(process.execPath,args,{...work.options,timeout:15000});
    assert.equal(run.status,status,'Unexpected review status. '+run.stderr);
    const report=JSON.parse(read(join(cwd,name)));
    assert.equal(report.before.source,prior.source);
    assert.deepEqual(report.changed,[file('program7.c')]);
    assert.equal(report.after.source,source);
    assert.equal(report.result.source,source);
    assert.equal(report.result.guest,status===0);
    assert.equal(report.result.passed,7);
    assert.equal(report.after.known,6);
    assert.equal(report.decision,status===0?'allow':'block');
    assert.deepEqual(report.apps.filter(a=>!a.after.known).map(a=>a.id),[7]);
    return report;
  }
  const guest=review(join(root,'climate/verified/seven-qnx.json'),'guest-review.json',0);
  work.stage(src);
  const built=work.build(),rows=work.observe(),again=work.build();
  assert.deepEqual(built,[7]);
  assert.deepEqual(again,[]);
  assert.deepEqual(rows,prior.rows,'Expected unchanged close observations after the sensor change');
  assert.deepEqual(rows,guest.result.guestRows.flatMap(a=>a.rows.map(r=>r.raw)));
  const packet=host(src,model);
  assert.deepEqual(rows,packet.data.rows);
  put(cwd,'host.json',JSON.stringify(packet));
  const local=review('host.json','local-review.json',1);
  const result=({decision,result:{passed,checksum}})=>({passed,decision,checksum});
  return {source,make:built,unchangedRebuild:again,archiveMatches:local.after.known,
    missing:local.apps.filter(a=>!a.after.known).map(a=>a.id),rows,local:result(local),guest:result(guest)};
}

async function run(){
  const model=checkoutModel();
  const make=execFileSync('make',['--version'],{encoding:'utf8'}).split('\n')[0];
  assert(make.startsWith('GNU Make'),'GNU Make required');
  const compiler=execFileSync('cc',['--version'],{encoding:'utf8'}).split('\n')[0];
  const trial=await runImpactTrial();
  const saved=JSON.parse(read(join(here,'trial.json')));
  assert.deepEqual(trial,{...saved,host:trial.host},'Fresh full builds differ from the original trial');
  const cwd=mkdtempSync(join(tmpdir(),'hub-make-'));
  try{
    const work=workspace(cwd,model.apps),stages=[],control=[];
    for(const revision of [trial.baseline,...trial.reviews]){
      const src=withRevision(revision.mask,(_,src)=>src);
      assert.equal(fingerprint(src),revision.source);
      work.stage(src);
      // Hide only the changed helper, then repeat normally on the same files.
      if([1,33].includes(revision.mask)){
        const built=work.build('-o','helpers.inc');
        assert.deepEqual(built,[]);
        const stale=work.observe();
        assert.deepEqual(stale,stages.at(-1).rows);
        const expected=revision.programs.flatMap(p=>p.rows);
        const different=stale.flatMap((row,i)=>row===expected[i]?[]:[i]);
        assert.deepEqual(different,ids.map((_,i)=>2*i+1),'Expected seven stale failed-close observations');
        control.push({mask:revision.mask,make:built,staleFailedClose:different.map(i=>ids[i>>1])});
      }
      stages.push(compare(revision,work.build(),work.observe()));
      assert.deepEqual(work.build(),[],'Unchanged tree rebuilt');
    }
    const dependencies=Object.fromEntries(ids.map(id=>[id,checkDependencies(id,read(join(cwd,'client-'+id+'.d')))]));
    const [baseline,...edits]=stages;
    const rows=edits.map(s=>s.rows),observations=digest(rows);
    assert.equal(observations,JSON.parse(read(join(here,'report.json'))).expected);
    const summary={candidates:edits.length*ids.length,make:edits.flatMap(s=>s.make).length,
      hub:edits.flatMap(s=>s.hub).length,matched:rows.flat().length,
      stale:control.flatMap(c=>c.staleFailedClose).length};
    assert.deepEqual(summary,{candidates:42,make:18,hub:18,matched:84,stale:14});
    return {schema:'hub.make-baseline/1',host:trial.host,make,compiler,basis:model.basis,
      driver:sha(read(import.meta.filename)),makefile:sha(read(join(here,'baseline.mk'))),
      summary,observations,dependencies,baseline,edits,control,followUp:followUp(work,model,stages.at(-1))};
  }finally{rmSync(cwd,{recursive:true,force:true})}
}

function format({host,make,compiler,edits,summary:s,followUp:f}){
  return [
    [host,make,compiler].join(' · '),
    'Edit                     Make client IDs      Hub client IDs       Passing',
    ...edits.map(e=>e.label.padEnd(25)+e.make.join(',').padEnd(21)+e.hub.join(',').padEnd(21)+e.passed+'/7'),
    'Make '+s.make+'/'+s.candidates+' · Hub '+s.hub+'/'+s.candidates+' · '+s.matched+'/84 observations matched fresh full builds and recorded QNX rows.',
    'Ignoring the shared helper left '+s.stale+' stale failed-close observations across the two library edits.',
    'Separate SHT3x change · Make rebuilt client '+f.make+' then '+f.unchangedRebuild.length+' · '+f.archiveMatches+'/7 archived QNX matches.',
    'Strict review · host '+f.local.passed+'/7 '+f.local.decision+' · matching QNX recording '+f.guest.passed+'/7 '+f.guest.decision+'.',
    'Host simulation only. No elapsed-time comparison or new guest run.'
  ].join('\n');
}

if(process.argv[1]&&resolve(process.argv[1])===import.meta.filename){
  const args=process.argv.slice(2),usage='node tools/benchmark/make-baseline.mjs [--json]';
  try{
    assert(args.length<=1&&(!args.length||['--help','--json'].includes(args[0])),usage);
    if(args[0]==='--help')console.log(usage);
    else{
      const report=await run();
      console.log(args.length?JSON.stringify(report,null,2):format(report));
    }
  }catch(error){console.error(error.message);process.exitCode=2}
}

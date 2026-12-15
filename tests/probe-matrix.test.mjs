import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {compileBundle} from '../lib/engine.mjs';
import {createReport} from '../lib/evidence.mjs';
import {listRecipes, STEPS, validateRecipe} from '../lib/registry.mjs';
import {matchSources, composeMatch, probeOrder, recipeForProbes} from '../web/match.mjs';
import {boots} from '../web/probe-records.mjs';
import {comparison, checkComparison, microseconds, withLimit} from '../web/probe-timing.mjs';
import {archive, browserData, parseRows, plan, verifyBoot} from '../tools/probe-matrix/target/verify.mjs';
import {pins, publicPath, scan, checkSources} from '../tools/probe-matrix/sources.mjs';

const dir = fileURLToPath(new URL('../tools/probe-matrix/', import.meta.url));
const captures = archive();
const path = cpu => join(dir,'evidence','x86_64-'+cpu);
const sha = b => createHash('sha256').update(b).digest('hex');
const text = name => readFileSync(name,'utf8');
const recipes = listRecipes();
function scratch(t) {
  const folder = mkdtempSync(join(tmpdir(),'probe timing '));
  t.after(()=>rmSync(folder,{recursive:true,force:true}));
  return folder;
}

test('every one of the 630 processes has the expected command, a successful check and a distinct PID per boot', () => {
  assert.deepEqual(boots,captures);
  assert(text(join(dir,'../../web/probe-records.mjs'))===browserData(captures));
  assert.deepEqual(boots.map(b=>b.cpu),[1,2]);
  assert.equal(boots[0].binary,boots[1].binary);
  assert.notEqual(boots[0].receipt,boots[1].receipt);
  const fullSet=Array.from({length:63},(_,i)=>i+1);
  for (const {cpu,rows} of boots) {
    const lines=text(join(path(cpu),'serial.log')).split('\r\n');
    assert.equal(rows.length,315);
    assert.equal(new Set(rows.map(r=>r[2])).size,315);
    for (let r=0;r<5;r++)
      assert.deepEqual(rows.slice(r*63,(r+1)*63).map(a=>a[0]).sort((a,b)=>a-b),fullSet);
    let results=0;
    for (const [mask,line,pid,...values] of rows) {
      const raw=JSON.parse(lines[line-1]);
      const steps=probeOrder.filter((_,i)=>mask & (1<<i));
      assert.deepEqual(raw.results.map(r=>r.id),steps);
      assert.deepEqual(raw.results.flatMap(r=>[r.p50_ns,r.p99_ns,r.max_ns]),values);
      assert.equal(lines[line],'DONE '+pid+' 0');
      results+=raw.results.length;
    }
    assert.equal(results*500,480000);
  }
});

test('every nonempty set the matcher can suggest has the same compiled probes in exactly ten guest runs', async () => {
  assert.deepEqual(Object.keys(STEPS),probeOrder);
  const calls=['clock_gettime()', 'pthread_mutex_lock()', 'pipe()', 'shm_open()', 'MsgSend()', 'MsgSendPulse()'];
  const lines=boots.map(b=>text(join(path(b.cpu),'serial.log')).split('\n'));
  const seen=new Set();
  for (let mask=1;mask<=63;mask++) {
    const chosen=(_,i)=>!!(mask & (1<<i));
    const picked=matchSources([{path:'private.c',text:calls.filter(chosen).reverse().join(';\n')}],recipes);
    const recipe=composeMatch(picked);
    assert.deepEqual(recipe.steps,probeOrder.filter(chosen));
    assert.equal(recipe.samples,500);
    const {files,digest}=await compileBundle(recipe,'x86_64');
    seen.add(digest);
    assert.equal(files['.qnxhub/runtime/probes.c'],text(join(dir,'../../runtime/probes.c')));
    assert.doesNotMatch(JSON.stringify(files), /private\.c/);
    for (const probe of recipe.steps) {
      const review=comparison(recipe.steps,probe,100000);
      const draft=validateRecipe(withLimit(review));
      assert.deepEqual(draft.budgetNs,{[probe]:100000});
      const compiled=await compileBundle(draft,'x86_64');
      for (const g of review.guests) {
        assert.equal(g.measurements.length,5);
        for (const m of g.measurements) {
          const raw=JSON.parse(lines[g.cpu-1][m.line-1]);
          const evaluated=createReport(raw,draft,compiled.digest);
          assert.equal(evaluated.passed,m.met);
          assert.equal(evaluated.results.find(r=>r.id===probe).p99_ns,m.p99);
        }
      }
    }
  }
  assert.equal(seen.size,63);
});

test('the C driver and independent reader agree on order, and a host cannot claim a native run', t => {
  const bin=join(scratch(t),'list');
  const cc=spawnSync('cc',['-std=c11','-O2','-Wall','-Wextra','-Werror',join(dir,'driver.c'),'-o',bin]);
  assert.equal(cc.status,0,cc.stderr?.toString());
  const list=spawnSync(bin,['--list'],{encoding:'utf8'});
  assert.equal(list.status,0);
  assert.deepEqual(list.stdout.trim().split('\n'),plan().map(r=>r.label));
  const run=spawnSync(bin,[]);
  assert.equal(run.status,2);
  assert.equal(run.stdout.length,0);
  for (const kind of ['pulse-guard','probe-matrix']) {
    const file=join(dir,'..',kind,'target','record.sh');
    const result=spawnSync('/bin/bash',[file,'3'],{encoding:'utf8'});
    assert.equal(result.status,2);
    assert.match(result.stderr,/1 or 2/);
  }
});

test('bad CPU labels, altered source, out-of-order launches and contradictory JSON fail even after a rehash', t => {
  const folder=scratch(t);
  const raw=text(join(path(1),'serial.log')), lines=raw.replaceAll('\r\n','\n').split('\n');
  const first=lines.indexOf('RUN 1 1 1 clock');
  const changes=[
    [first,'RUN 2 1 1 clock'],
    [first+1,lines[first+1].replace('"QNX"','"Linux"')],
    [first+1,lines[first+1].replace('x86_64','aarch64le')],
    [first+1,lines[first+1].replace('500','499')],
    [first+1,lines[first+1].replace('pass','fail')],
    [first+1,lines[first+1].replace('clock','mutex')],
    [first+1,lines[first+1].replace(/"p50_ns":\d+/,'"p50_ns":9999999')],
    [first+1,lines[first+1].replace('{"schema":1','{"schema":2,"schema":1')],
    [first+2,'DONE 1 2'],
    [first+5,lines[first+2]]
  ];
  for (const [index,edit] of changes) {
    assert.notEqual(lines[index],edit);
    assert.throws(()=>parseRows(lines.with(index,edit),first));
  }
  assert.throws(()=>parseRows(lines.slice(0,first+944),first));
  cpSync(path(1),folder,{recursive:true});
  for(const [name,from,to] of [
    ['serial.log','MATRIX 1 1','MATRIX 1 4'],
    ['serial.log','HUB-MATRIX-SRC-','HUB-MATRIX-SRC-0'],
    ['serial.log','QNX\r\n','Linux\r\n'],
    ['source.sha256',/^[a-f0-9]{64}/,'0'.repeat(64)],
    ['program.sha256',/^[a-f0-9]{64}/,'f'.repeat(64)],
    ['image.sha256','output/ifs.bin','output/missing']
  ]){
    const original=text(join(path(1),name)), modified=original.replace(from,to);
    assert.notEqual(original,modified);
    writeFileSync(join(folder,name),modified);
    const manifest=text(join(path(1),'verified.sha256')).replace(sha(original),sha(modified));
    writeFileSync(join(folder,'verified.sha256'),manifest);
    assert.throws(()=>verifyBoot(folder,boots[0].receipt),/manifest changed/);
    assert.throws(()=>verifyBoot(folder));
    writeFileSync(join(folder,name),original);
  }
});

test('the mailbox p99 boundary is inclusive to one ns and a saved comparison cannot change the measurements', () => {
  const files=[{path:'private.c',text:text(join(dir,'../../examples/mailbox.c'))}];
  const {steps}=composeMatch(matchSources(files,recipes));
  assert.deepEqual(steps,['ipc','pulse']);
  const evaluate=ns=>comparison(steps,'ipc',ns);
  const totals=r=>r.guests.map(g=>g.measurements.filter(m=>m.met).length);
  const base=evaluate(100000);
  assert.deepEqual(totals(base),[5,3]);
  assert.deepEqual(totals(evaluate(microseconds('192.436'))),[5,5]);
  assert.deepEqual(totals(evaluate(microseconds('192.435'))),[5,4]);
  assert.equal(base.guests[1].measurements[3].line,624);
  assert.equal(base.guests[1].measurements[3].p99,192436);
  assert.deepEqual(checkComparison(JSON.parse(JSON.stringify(base))),base);
  for (const change of [
    m=>m.guests.reverse(), m=>m.guests[1].measurements.pop(), m=>m.guests[0].receipt='',
    m=>m.guests[1].measurements[3].met=true, m=>m.guests[0].measurements[0].max++,
    m=>m.steps.reverse(), m=>m.steps.push('pipe'), m=>m.steps.push('ipc'), m=>m.samples=100,
    m=>m.probe='pulse', m=>m.source='input.c', m=>m.arch='arm64', m=>m.budgetNs=200000
  ]) {
    const edited=structuredClone(base);change(edited);
    assert.throws(()=>checkComparison(edited));
    assert.throws(()=>withLimit(edited));
  }
  assert.equal(microseconds('0.001'),1);
  assert.equal(microseconds('10000000'),10000000000);
  for(const value of ['', '-1', '0', '1e3', '10.0001', 'NaN','1ms','1,2','10000000.001'])
    assert.throws(()=>microseconds(value));
  assert.throws(()=>comparison(['clock'],'ipc',1));
  assert.throws(()=>comparison(['test'],'test',1));
  assert.throws(()=>comparison(['ipc','ipc'],'ipc',1));
  assert.throws(()=>comparison(['ipc'],'ipc',.1));
});

test('timing CLI separates a missed limit from a broken report, omits local names and checks saved values', t => {
  const folder=scratch(t), input=join(folder,'private.c'), review=join(folder,'review.json');
  const invoke=(status,...args)=>{
    const p=spawnSync(process.execPath,[join(dir,'check.mjs'),...args],{cwd:folder,encoding:'utf8'});
    assert.equal(p.status,status,p.stderr);
    assert.doesNotMatch(p.stdout,/private\.c|user_value/);
    return p.stdout;
  };
  writeFileSync(input,'MsgSend(user_value); MsgSendPulse(0,0,0,0);');
  const saved=invoke(1,'--probe','ipc','--limit','100',input,'--json');
  writeFileSync(review,saved);
  assert.equal(invoke(1,'--review',review,'--json'),saved);
  assert.match(invoke(0,'--probe','ipc','--limit','192.436',input),/PASS/);
  writeFileSync(review,saved.replace('192436','192435'));
  invoke(2,'--review',review);
  invoke(2,'--limit','1','--probe','pipe',input);
  invoke(2,'--limit','bad','--probe','ipc',input);
});

test('the public file pins cover 18 repositories and eleven different probe sets without downloading anything in CI', async () => {
  const counts=await checkSources();
  assert.deepEqual(counts,{files:19,projects:18,sets:11});
  assert.equal(new Set(pins.map(publicPath)).size,pins.length);
  for (const pin of pins) {
    assert.match(pin.blob,/^[a-f0-9]{40}$/);
    assert.match(pin.sha256,/^[a-f0-9]{64}$/);
    assert.throws(()=>scan(pin,Buffer.from('MsgSend();')),/blob mismatch/);
  }
  for(const prior of JSON.parse(text(join(dir,'../../docs/field-check.json')))) {
    const pin=pins.find(p=>p.project===prior.project && p.path===prior.path);
    for (const k of ['revision','blob','steps']) assert.deepEqual(pin[k],prior[k]);
  }
  assert.throws(()=>publicPath({...pins[0],path:'../unexpected'}));
  assert.equal(recipeForProbes(['pulse','ipc']).samples,500);
});

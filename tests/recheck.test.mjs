import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {inputs,sha} from '../twins/bench/i2c/matrix.mjs';
import {file,fingerprint} from '../twins/bench/i2c/selection/plan.mjs';
import {diff,withRevision} from '../twins/bench/i2c/recovery/apps.mjs';
import {checkoutModel} from '../twins/bench/i2c/checkout/suite.mjs';

const cli=fileURLToPath(new URL('../scripts/review-patch.mjs',import.meta.url));
const model=checkoutModel();
const base=fingerprint(inputs().sources);
const original={schema:'hub.handoff/1',base,basis:model.basis,candidate:base,kind:'original',record:null};
const secret='LOCAL_REVIEW_SENTINEL';
const json=value=>JSON.stringify(value)+'\n';

function setup(t){
  const cwd=mkdtempSync(join(tmpdir(),'hub-recheck-cli-'));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  const path=name=>join(cwd,name);
  const write=(name,body)=>writeFileSync(path(name),body);
  const manifest=h=>write('handoff.json',json(h));
  function run(code,...args){
    const result=spawnSync(process.execPath,[cli,'--recheck',...args],{cwd,encoding:'utf8',timeout:15000});
    assert.equal(result.status,code,result.error?.message||result.stderr||result.stdout);
    const log=result.stderr+result.stdout;
    assert.ok(!log.includes(secret)&&!log.includes(cwd));
    if(code===2)assert.equal(result.stdout,'');
    return log;
  }
  return {path,write,manifest,run};
}

test('Recheck derives the decision from exact inputs, rejecting stale or malformed handoffs',t=>{
  const {path,write,manifest,run}=setup(t);
  write('review.md','PASS    All seven programs passed. '+secret);
  run(2);
  manifest(original);
  assert.match(run(1),/^BLOCK\s/m);
  run(2,'--brief');
  run(2,'another.patch');
  for(const field of ['base','basis','candidate']){
    manifest({...original,[field]:sha('stale')});
    run(2);
  }
  manifest({...original,path:secret});
  run(2);
  write('handoff.json','{"kind":"private",'+json(original).slice(1));
  run(2);
  rmSync(path('handoff.json'));
  write('other.json',json(original));
  symlinkSync('other.json',path('handoff.json'));
  run(2);
});

test('Only the exact combined QNX record supplies the missing sensor observation',t=>{
  const {write,manifest,run}=setup(t);
  const load=name=>readFileSync(new URL('../climate/'+name,import.meta.url),'utf8');
  const guest=JSON.parse(load('verified/seven-qnx.json')),host=JSON.parse(load('verified/seven-host.json'));
  const candidate=sha(JSON.stringify(model.paths.map((name,i)=>[name,guest.data.files[i]])));
  const h={...original,candidate,kind:'proposal',record:guest.digest};
  manifest(h);
  write('proposal.patch',load('all-seven.patch'));
  write('returned.json',json(guest));
  const output=run(0);
  assert.match(output,/SHT3x sensor\s+-4\s+1\s+73\s+pass/);
  assert.match(output,/Archive\s+6\/7.*6\/7 pass both/);
  assert.match(output,/Returned\s+QNX guest.*7\/7 passed/);
  write('returned.json',json(host));
  run(2);
  manifest({...h,record:host.digest});
  assert.match(run(1),/Missing QNX coverage\s+SHT3x sensor/);
});

test('A private checkout must supply the same bytes as the exported private patch',t=>{
  const {write,manifest,run}=setup(t);
  const edit=s=>s.replace('return status;','return status; /* '+secret+' */');
  withRevision(1,(dir,src)=>{
    src['upstream.c']=edit(src['upstream.c']);
    manifest({...original,kind:'private',candidate:fingerprint(src)});
    run(2);
    run(2,dir);
    writeFileSync(join(dir,file('upstream.c')),src['upstream.c']);
    const output=run(1,dir);
    write(secret+'.patch',edit(diff(1)));
    assert.equal(run(1,secret+'.patch'),output);
    write('proposal.patch',diff(1));
    run(2,dir);
  });
});

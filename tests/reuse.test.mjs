import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {reuseExamples} from '../lib/reuse.mjs';
import {inputs,sha} from '../twins/bench/i2c/matrix.mjs';
import {keys,file} from '../twins/bench/i2c/selection/plan.mjs';
import {diff,withRevision} from '../twins/bench/i2c/recovery/apps.mjs';
import {checkoutModel} from '../twins/bench/i2c/checkout/suite.mjs';
import {assessImpact} from '../twins/bench/i2c/checkout/impact.mjs';
import {copyExample,copyPath,fieldCallers,planCopies,planFieldCopies} from '../twins/bench/i2c/checkout/copies.mjs';

const model=checkoutModel(),expand=src=>Object.fromEntries(keys.map(k=>[file(k),src[k]]));
const original=expand(inputs().sources),library=file('upstream.c');
const {projects}=reuseExamples(model,original);
const plan=files=>planCopies(model,original,diff,files);
const callers=['LCD 1602','BH1750 light sensor','SHT3x sensor'];

// Only explicit test inputs are materialized. No repository checkout or network.
function roundTrip(t,files,patch,expected){
  const dir=mkdtempSync(join(tmpdir(),'hub copies-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  for(const [path,text] of files){
    assert.ok(copyPath(path));
    mkdirSync(dirname(join(dir,path)),{recursive:true});
    writeFileSync(join(dir,path),text,{flag:'wx'});
  }
  const config=patch.includes('\r\n')?['-c','core.whitespace=cr-at-eol']:[];
  const apply=(...flags)=>execFileSync('git',[...config,'apply','--whitespace=error',...flags,'-'],{
    cwd:dir,input:patch,timeout:5000,env:{PATH:process.env.PATH,GIT_CEILING_DIRECTORIES:dirname(dir),LC_ALL:'C'}
  });
  const check=map=>{for(const [path,text] of map)assert.equal(readFileSync(join(dir,path),'utf8'),text,path)};
  apply('--check');check(files);
  apply();check(expected);
  apply('--reverse','--check');
  apply('--reverse');check(files);
}

test('Four pinned public examples reproduce six library and six caller repairs, then reverse cleanly',async t=>{
  const fixed=withRevision(63,(_,src)=>expand(src));
  const archive=await assessImpact(model,original,fixed,sha);
  assert.equal(archive.after.passed,7);
  let libraries=0,clients=0;
  assert.equal(projects.length,4);
  for(const project of projects){
    const files=copyExample(project,original),before=new Map(files);
    const {matches,unmatched,patch}=plan(files);
    assert.deepEqual(files,before);
    assert.deepEqual(unmatched,[]);
    assert.deepEqual(matches.map(m=>m.path),project.paths.toSorted());
    const expected=new Map(project.paths.map(path=>[path,fixed[library]]));
    for(const {path,source} of project.samples||[])expected.set(path,fixed[source]);
    const changed=[...expected].filter(([path,text])=>files.get(path)!==text).map(([path])=>path);
    assert.deepEqual(patch.split('\n').filter(s=>s.startsWith('+++ b/')).map(s=>s.slice(6)).sort(),changed.sort());
    for(const match of matches){
      assert.deepEqual(match.clients,project.samples?callers:[]);
      assert.deepEqual(match.fixes,match.clients);
      libraries++;clients+=match.fixes.length;
    }
    roundTrip(t,files,patch,expected);
  }
  assert.deepEqual([libraries,clients],[6,6]);
});

test('A missing or locally changed header withholds all caller changes while the exact library stays eligible',t=>{
  for(const project of projects.filter(p=>p.samples)){
    const files=copyExample(project,original);
    const header=project.samples.find(s=>s.source===file('rpi_i2c.h')).path;
    const [path]=project.paths;
    files.delete(header);
    const missing=plan(files);
    assert.deepEqual(missing.matches,[{path,clients:[],fixes:[]}]);
    files.set(header,original[file('rpi_i2c.h')]+'\n/* private header */\n');
    const changed=plan(files);
    assert.deepEqual(changed,missing);
    roundTrip(t,files,changed.patch,new Map(files).set(path,withRevision(33,(_,src)=>src['upstream.c'])));
    files.set(path,files.get(path)+' ');
    assert.deepEqual(plan(files),{matches:[],unmatched:[path],patch:''});
  }
});

test('A partial match affects only its own client and tree, including the PCA9685 dependencies',()=>{
  const files=new Map(Object.entries(original));
  assert.equal(plan(files).patch,diff(63));
  files.delete(file('pca9685.h'));
  files.set(file('program2.c'),'private changes');
  files.set('elsewhere/rpi_i2c.c',original[library]);
  files.set('elsewhere/other/rpi_i2c.c','private library');
  const result=plan(files);
  assert.deepEqual(result.matches[0].fixes,callers.slice(1));
  assert.deepEqual(result.matches[1],{path:'elsewhere/rpi_i2c.c',clients:[],fixes:[]});
  assert.deepEqual(result.unmatched,['elsewhere/other/rpi_i2c.c']);
  assert.doesNotMatch(result.patch,/private|lcd-1602|pca9685/);
  assert.deepEqual(plan(new Map([...files].reverse())),result);
});

test('Unsafe paths, unsupported names, case collisions and oversized selections are refused',()=>{
  for(const path of ['/rpi_i2c.c','../rpi_i2c.c','a/../rpi_i2c.c','.git/rpi_i2c.c','a//rpi_i2c.c',
    'a\\rpi_i2c.c','a./rpi_i2c.c','-option/rpi_i2c.c','a b/rpi_i2c.c','a\n/rpi_i2c.c',
    'a\0/rpi_i2c.c','other.c','a'.repeat(241)+'/rpi_i2c.c']){
    assert.equal(copyPath(path),false,path);
    assert.throws(()=>plan(new Map([[path,original[library]]])));
  }
  assert.throws(()=>plan(new Map([['A/rpi_i2c.c',''],['a/rpi_i2c.c','']])),/collide/);
  assert.throws(()=>plan(new Map(Array.from({length:129},(_,i)=>[i+'/rpi_i2c.c','']))),/128/);
  assert.deepEqual(plan(new Map()),{matches:[],unmatched:[],patch:''});
});

// These short synthetic callers exercise the Git hunks without redistributing
// downstream programs. Only the test hash maps each synthetic pair to its pins.
function fieldFixture(){
  const prefix='vendor/qnx/',files=new Map(),expected=new Map(),fixtureHashes=new Map();
  const labels=['Clean up I2C','Cleanup I2C resources','Clean up I2C resources'];
  const fixed=withRevision(33,(_,src)=>src['upstream.c']);
  for(const [i,row] of fieldCallers.entries()){
    const body='int main(void) {\r\n'+'\r\n'.repeat(row.line-3)+'    // '+labels[i]+
      '\r\n    smbus_cleanup(BUS);\r\n    return 0;\r\n}\r\n';
    const next=body.replace('smbus_cleanup(BUS);','if (smbus_cleanup(BUS)) return 1;');
    fixtureHashes.set(body,row.sha256);fixtureHashes.set(next,row.patchedSha256);
    files.set(prefix+row.caller,body).set(prefix+row.library,original[library]);
    expected.set(prefix+row.caller,next).set(prefix+row.library,fixed);
    for(const path of [row.header,row.publicHeader]){
      files.set(prefix+path,original[file('rpi_i2c.h')]);
      expected.set(prefix+path,original[file('rpi_i2c.h')]);
    }
  }
  const hash=async text=>fixtureHashes.get(text)??sha(text);
  return {files,expected,prefix,hash};
}

test('Field proposals preserve CRLF and change only the checked cleanup line in each nested caller',async t=>{
  const {files,expected,prefix,hash}=fieldFixture();
  const before=new Map(files),result=await planFieldCopies(model,original,diff,files,hash);
  assert.deepEqual(files,before);
  assert.deepEqual(result.withheld,[]);
  assert.deepEqual(result.matches.flatMap(m=>m.fixes),callers);
  assert.equal(result.libraryPatch,plan(files).patch);
  assert.equal(result.variants.length,3);
  for(const [i,row] of result.variants.entries()){
    for(const key of ['caller','library','header','publicHeader'])assert.equal(row[key],prefix+fieldCallers[i][key]);
    assert.equal(row.patched,expected.get(row.caller));
  }
  assert.deepEqual(await planFieldCopies(model,original,diff,new Map([...files].reverse()),hash),result);
  roundTrip(t,files,result.patch,expected);
  // Real hashing must refuse even a lookalike with the right hunk and line number.
  const refused=await planFieldCopies(model,original,diff,files,sha);
  assert.equal(refused.variants.length,0);
  assert.equal(refused.patch,result.libraryPatch);
  const wrongTarget=async text=>text.includes('if (smbus_cleanup(BUS)) return 1;')?'0'.repeat(64):hash(text);
  await assert.rejects(planFieldCopies(model,original,diff,files,wrongTarget),/pinned repair/);
  const changedPair=mask=>diff(mask).replace('+    return status;','+    return 1;');
  await assert.rejects(planFieldCopies(model,original,changedPair,files,hash),/library, header or repair/);
});

test('A missing or changed dependency withholds only its own caller, even with another matching tree',async()=>{
  const {files,prefix,hash}=fieldFixture();
  const row=fieldCallers[1];
  for(const key of ['library','caller','header','publicHeader'])for(const remove of [false,true]){
    const changed=new Map(files),path=prefix+row[key];
    changed.set('other/'+row[key],files.get(path));
    if(remove)changed.delete(path);
    else changed.set(path,files.get(path)+'/* private */\r\n');
    const result=await planFieldCopies(model,original,diff,changed,hash);
    assert.deepEqual(result.variants.map(v=>v.name),[callers[0],callers[2]]);
    assert.ok(!result.patch.includes(prefix+row.caller)&&!result.patch.includes('private'));
    assert.equal(result.patch.includes(prefix+row.library),key!=='library');
    if(key!=='library')assert.equal(result.withheld[0].caller,prefix+row.caller);
  }
});

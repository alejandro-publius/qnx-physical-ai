import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {appendFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {inputs,sha} from '../twins/bench/i2c/matrix.mjs';
import {keys,file} from '../twins/bench/i2c/selection/plan.mjs';
import {diff} from '../twins/bench/i2c/recovery/apps.mjs';
import {applySampleDiff} from '../twins/bench/i2c/checkout/diff.mjs';
import {fieldCallers} from '../twins/bench/i2c/checkout/copies.mjs';

const script=fileURLToPath(new URL('../scripts/check-copies.mjs',import.meta.url));
const {sources}=inputs();
const library=sources['upstream.c'];
const original=Object.fromEntries(keys.map(k=>[file(k),sources[k]]));
const fixed=applySampleDiff(original,diff(63));
const marker='PRIVATE_COPY_CONTENT';

function sandbox(t){
  const dir=mkdtempSync(join(tmpdir(),'hub copies-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const path=name=>join(dir,name);
  mkdirSync(path('tree'));
  const write=(name,body)=>{
    mkdirSync(dirname(path(name)),{recursive:true});
    writeFileSync(path(name),body);
  };
  function run(code,...args){
    const out=spawnSync(process.execPath,[script,...args],{cwd:dir,encoding:'utf8',timeout:20000});
    assert.equal(out.status,code,out.error?.message||out.stderr||out.stdout);
    const logs=out.stdout+out.stderr;
    assert.ok(!logs.includes(dir)&&!logs.includes(marker));
    return logs;
  }
  return {path,write,run,read:name=>readFileSync(path(name),'utf8')};
}

test('Copy CLI proposes exact nested and standalone library fixes without changing the source tree',t=>{
  const {write,run,path,read}=sandbox(t);
  const prefix='vendor/samples/',copy='lcd/src/rpi_i2c.c';
  const tree=Object.fromEntries(Object.entries(original).map(([name,body])=>[prefix+name,body]));
  tree[copy]=library;
  tree['fork/rpi_i2c.c']=library+'/* '+marker+' */\n';
  for(const [name,body] of Object.entries(tree))write('tree/'+name,body);
  assert.match(run(0,'tree'),/Patch available/);
  const report=run(0,'tree','--patch','fix.patch');
  assert.match(report,/Matching libraries 2 · Unmatched libraries 1/);
  assert.match(report,/Exact sample clients \(7\)/);
  assert.match(report,/Additional caller changes \(4\)/);
  assert.match(report,/No downstream program was compiled, executed or tested/);
  const patch=read('fix.patch');
  assert.ok(!patch.includes(marker)&&!patch.includes('fork/'));
  const next=applySampleDiff(tree,patch);
  assert.equal(next[copy],fixed[file('upstream.c')]);
  for(const [name,body] of Object.entries(fixed))assert.equal(next[prefix+name],body);
  for(const [name,body] of Object.entries(tree))assert.equal(read('tree/'+name),body);
  // One changed caller must not inherit the archived fix.
  appendFileSync(path('tree/'+prefix+file('program2.c')),'\n/* '+marker+' */\n');
  const partial=run(0,'tree','--patch','partial.patch');
  assert.match(partial,/Exact sample clients \(6\)/);
  assert.match(partial,/Additional caller changes \(3\)/);
  assert.ok(!read('partial.patch').includes('lcd-1602.c'));
});

test('Copy CLI ignores links and hidden directories and skips oversized, binary and unrecognized files',t=>{
  const {write,path,run}=sandbox(t);
  write('outside/rpi_i2c.c',library);
  symlinkSync(path('outside'),path('tree/external'),'dir');
  symlinkSync(path('outside/rpi_i2c.c'),path('tree/rpi_i2c.c'));
  write('tree/.git/hooks/rpi_i2c.c',library);
  write('tree/space here/rpi_i2c.c',library);
  write('tree/large/rpi_i2c.c',Buffer.alloc(262145));
  write('tree/binary/rpi_i2c.c',Buffer.from([0xff]));
  write('tree/nul/rpi_i2c.c',Buffer.from([0]));
  write('tree/bom/rpi_i2c.c','\uFEFF'+library);
  write('tree/unrelated.c',library);
  const report=run(1,'tree','--patch','new.patch');
  assert.match(report,/Eligible files 4 · Matching libraries 0 · Unmatched libraries 4/);
  assert.match(report,/Links 2 · Hidden entries 1/);
  assert.match(report,/Oversized files 1 · Binary or invalid UTF-8 files 2/);
  assert.ok(!existsSync(path('new.patch')));
});

test('Copy CLI refuses existing files and links, bad roots and malformed arguments',t=>{
  const {path,write,read,run}=sandbox(t);
  write('tree/rpi_i2c.c',library);
  write('existing.patch',marker);
  symlinkSync(path('tree'),path('alias'),'dir');
  symlinkSync(path('existing.patch'),path('link.patch'));
  symlinkSync(path('unused.patch'),path('dangling.patch'));
  for(const output of ['existing.patch','link.patch','dangling.patch','tree/rpi_i2c.c']){
    assert.match(run(2,'tree','--patch',output),/never replaced/);
  }
  assert.equal(read('existing.patch'),marker);
  assert.equal(read('tree/rpi_i2c.c'),library);
  assert.ok(!existsSync(path('unused.patch')));
  assert.match(run(0,'--help'),/--patch/);
  for(const args of [[],['alias/'],['missing'],['tree/rpi_i2c.c'],['tree','--patch'],['tree','--bad','unknown']]){
    run(2,...args);
  }
});

test('Copy CLI fails closed at the eligible file limit without writing a partial proposal',t=>{
  const {write,run,path}=sandbox(t);
  for(let i=0;i<128;i++)write('tree/'+i+'/rpi_i2c.c',i===0?library:'changed');
  assert.match(run(0,'tree'),/Eligible files 128/);
  write('tree/extra/rpi_i2c.h','changed');
  assert.match(run(2,'tree','--patch','partial.patch'),/128 eligible files/);
  assert.ok(!existsSync(path('partial.patch')));
});

test('Copy CLI withholds lookalike variant callers and never exports their source',t=>{
  const {write,run,read}=sandbox(t);
  for(const row of fieldCallers){
    write('tree/'+row.library,library);
    for(const header of [row.header,row.publicHeader])write('tree/'+header,sources['rpi_i2c.h']);
    write('tree/'+row.caller,'/* '+marker+' */\r\n    smbus_cleanup(BUS);\r\n    return 0;\r\n');
  }
  const report=run(0,'tree','--patch','libraries.patch');
  assert.match(report,/Eligible files 12 · Matching libraries 3/);
  assert.equal(report.match(/Caller edit withheld/g)?.length,3);
  assert.doesNotMatch(read('libraries.patch'),/PRIVATE_COPY_CONTENT|llight_sensor\.c|tempraturehumidity\.c|lcd-1602\.c/);
});

// Set QNX_HUB_VACT to a local copy of the pinned files for a byte-level test.
// Only a temporary copy is patched. No downstream code is built or executed.
if(process.env.QNX_HUB_VACT)test('Pinned VAct callers round-trip through a review-only CLI export',t=>{
  const {write,run,read,path}=sandbox(t);
  const checksums=new Map();
  for(const row of fieldCallers){
    for(const name of [row.library,row.caller,row.header,row.publicHeader]){
      const body=readFileSync(join(process.env.QNX_HUB_VACT,name));
      const digest=name===row.library?row.librarySha256:name===row.caller?row.sha256:row.headerSha256;
      assert.equal(sha(body),digest,name);
      if(name===row.caller)
        assert.equal(createHash('sha1').update('blob '+body.length+'\0').update(body).digest('hex'),row.blob);
      checksums.set(name,digest);
      write('tree/'+name,body);
    }
  }
  const unchanged=()=>{for(const [name,digest] of checksums)assert.equal(sha(read('tree/'+name)),digest,name)};
  const report=run(0,'tree','--patch','combined.patch');
  assert.match(report,/review only/);
  assert.match(report,/VAct caller changes \(3\) preserve CRLF/);
  const patch=read('combined.patch');
  assert.equal(patch.match(/^diff --git /gm)?.length,6);
  const git=(...flags)=>execFileSync('git',['-c','core.whitespace=cr-at-eol','apply','--whitespace=error',...flags,'-'],{
    cwd:path('tree'),input:patch,timeout:5000,env:{PATH:process.env.PATH,GIT_CEILING_DIRECTORIES:path(''),LC_ALL:'C'}
  });
  unchanged();git('--check');unchanged();git();
  for(const row of fieldCallers){
    assert.equal(sha(read('tree/'+row.caller)),row.patchedSha256);
    assert.equal(sha(read('tree/'+row.library)),sha(fixed[file('upstream.c')]));
    for(const header of [row.header,row.publicHeader])assert.equal(sha(read('tree/'+header)),row.headerSha256);
  }
  git('--reverse','--check');git('--reverse');unchanged();
  const [lcd,light,temp]=fieldCallers;
  write('tree/'+lcd.caller,read('tree/'+lcd.caller).replaceAll('\r\n','\n'));
  appendFileSync(path('tree/'+light.header),marker);
  appendFileSync(path('tree/'+temp.publicHeader),marker);
  const drift=run(0,'tree','--patch','drift.patch');
  for(const reason of ['Caller missing or changed','Caller header missing or changed','Library header missing or changed'])
    assert.ok(drift.includes(reason),reason);
  assert.equal(read('drift.patch').match(/^diff --git /gm)?.length,3);
});

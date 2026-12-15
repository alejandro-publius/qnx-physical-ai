import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync,spawnSync} from 'node:child_process';
import {guardBundle} from '../lib/guards.mjs';
import {measureGuards} from '../scripts/measure-guards.mjs';
import {recording} from '../climate/guest.mjs';
import {coverageMasks,smallestSuite} from '../climate/cover.mjs';
import {guardFiles} from '../climate/guard-files.mjs';
import {appendFiles} from '../web/append.mjs';

let rows,raw;
const native=recording((name,cases,bytes)=>{
  if(name==='bounded'){rows=cases;raw=bytes}
});
const {record,kit}=guardBundle(native);

test('Smallest cover handles duplicates, overlap, and the greedy trap',()=>{
  assert.deepEqual(smallestSuite([15,19,44,15,0],6),[1,2]);
  assert.deepEqual(smallestSuite([1,1,2,2,0],2),[0,2]);
  assert.throws(()=>smallestSuite([1,1],2),/matches/);
  assert.throws(()=>smallestSuite([-1],1),/mask/);
  assert.throws(()=>smallestSuite([1],17),/revisions/);
  assert.throws(()=>coverageMasks([{hits:'AA=='}],9),/Incomplete/);
  assert.throws(()=>guardBundle({...native,serial:'0'.repeat(64)}),/Stale/);
});

test('Compile all thirteen edits and reproduce every recorded difference against the QNX serial data',()=>{
  assert.deepEqual(measureGuards(),record);
});

test('Independent lower bound and witness for both minimum suites',()=>{
  // No two edits in this group ever fail on a common row. Consequently
  // every cover requires at least as many cases as there are group members.
  const all=coverageMasks(record.matrix,rows.length);
  for(const n of [12,13]){
    const masks=coverageMasks(record.matrix.slice(0,n),rows.length);
    const cases=smallestSuite(masks,n),bits=[2,5,6,12].filter(b=>b<n);
    const lower=bits.reduce((m,bit)=>m|(1<<bit),0);
    for(const v of all){const x=v&lower;assert.equal(x&(x-1),0)}
    assert.equal(cases.length,bits.length);
    assert.equal(cases.reduce((v,i)=>v|masks[i],0),(1<<n)-1);
    if(n===12)assert.ok(cases.every(i=>!(all[i]&(1<<12))));
    else assert.equal(rows[cases[0]].id,'frame 1 bit 23');
  }
  assert.equal(record.matrix.at(-1).count,12);
});

test('Portable C kit exposes a false pass and distinguishes the original and CRC revision',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'hub-portable-'));
  t.after(()=>rmSync(dir,{force:true,recursive:true}));
  for(const n of [12,13]){
    const revisions=record.matrix.slice(0,n);
    const masks=coverageMasks(revisions,rows.length);
    const selection=smallestSuite(masks,n);
    const files=guardFiles(record,rows,raw,selection,revisions,masks);
    assert.throws(()=>guardFiles(record,rows,raw,[0,0],revisions,masks),/fixture/);
    const blob=appendFiles(kit,Object.entries(files));
    writeFileSync(join(dir,'tests.zip'),new Uint8Array(await blob.arrayBuffer()));
    // Inspect each exported ZIP directly so an earlier extraction cannot supply a missing notice.
    for(const [name,path] of [['LICENSE-Hub.txt','../LICENSE'],['LICENSE','../climate/LICENSE'],['NOTICE.md','../climate/NOTICE.md']])
      assert.deepEqual(execFileSync('unzip',['-p','tests.zip',name],{cwd:dir}),readFileSync(new URL(path,import.meta.url)),name);
    execFileSync('unzip',['-qo','tests.zip'],{cwd:dir});
    assert.equal(readFileSync(join(dir,'vectors.h'),'utf8'),files['vectors.h']);
    for(const [name,hits] of [['bounded',selection.length],['original',0],['pr4',n===12?0:1],['challenge',3]]){
      execFileSync('cc',['-std=c11','-O2','-ffp-contract=off','-I.','-DSAMPLE_FILE="'+name+'.c"','check.c','-o','test'],{cwd:dir});
      const result=spawnSync('./test',[],{cwd:dir,encoding:'utf8',timeout:10000});
      assert.equal(result.status,Number(hits!==selection.length),result.stderr);
      assert.ok(result.stdout.includes(hits+' of '+selection.length+' cases matched'));
      if(name==='challenge'&&n===13)assert.match(result.stderr,/frame 1 bit 23 .*expected 0, got 1/);
    }
  }
});

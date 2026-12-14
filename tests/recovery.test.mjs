import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {recorded} from '../twins/bench/i2c/selection/verify.mjs';
import {choose,recovered,covered} from '../twins/bench/i2c/selection/solve.mjs';
import {prepare} from '../twins/bench/i2c/recovery/stage.mjs';
import {rec,prepareApps,diff} from '../twins/bench/i2c/recovery/apps.mjs';
import {focus} from '../twins/bench/i2c/recovery/focused.mjs';
import {checkConsole} from '../twins/bench/i2c/recovery/review.mjs';
import {compareApps,probeRows} from '../twins/bench/i2c/recovery/verify.mjs';
import {selectionData} from '../lib/selection.mjs';
import {appendSelection} from '../web/append.mjs';

const {kit,model:{recovery:r,table:original}}=selectionData();
const {table,plans}=r;
test('service exit, preclose, open failure and control each have three QNX observations per revision',()=>{
  assert.equal(r.probes.length,48);
  assert.equal(r.matching,45);
  const group=(mode,variant)=>r.probes.filter(t=>t.mode===mode&&t.variant===variant);
  for(let mode=0;mode<4;mode++)for(let variant=0;variant<4;variant++){
    const rows=group(mode,variant);
    assert.deepEqual(rows.map(x=>x.rep),[0,1,2]);
    for(const a of rows){
      assert.equal(a.first,mode===1?-1:0);
      assert.equal(a.cleanup,mode===1?99:(mode>=2&&variant>=2?-4:0));
      assert.equal(a.value,!mode||variant%2?73:0);
      assert.equal(a.retry,!mode||variant%2?0:99);
    }
  }
  const block=rec('guest.txt'),s=prepare(block.split(' ')[1]);
  assert.throws(()=>probeRows(block.replace('9 -4 1 16','9 -4 1 0'),s));
  assert.throws(()=>probeRows(block.replace('73 0 2 0','42 0 2 0'),s));
});

test('the independent follow-up test changes the minimum for every one of the 127 app selections',()=>{
  assert.equal(table.length,64);assert.equal(r.requests,1001088);assert.equal(r.reads,672);
  assert.deepEqual([0,1,31,32,33,63].map(m=>covered(table[m].rows)),[0,7,127,0,7,127]);
  assert.deepEqual([0,1,31,32,33,63].map(m=>recovered(table[m].rows)),[0,0,0,0,7,127]);
  for(let wanted=1;wanted<128;wanted++){
    const a=choose(table,wanted,true);
    assert.equal(a.ties,1);
    assert.equal(a.best.mask,choose(original,wanted).best.mask+32);
    assert.equal(a.losses.find(x=>x.bit===32).lost,wanted);
    for(const row of table)if((recovered(row.rows)&wanted)===wanted)
      assert.equal(row.mask&a.best.mask,a.best.mask);
  }
  const changed=structuredClone(table);
  changed[33].rows[0].next=0;
  assert.notEqual(choose(changed,7,true).best.mask,33);
  for(const entry of changed)entry.rows[0].controlRead=0;
  assert.throws(()=>choose(changed,1,true),/No tested/);
  assert.throws(()=>choose(table.slice(0,32),1,true));
  for(const mask of [-1,1.5,64,'1'])assert.throws(()=>diff(mask));
});

test('the short plan is built from compile inputs and predicts every output field in the exhaustive run',()=>{
  const raw=rec('apps.txt'),small=rec('focused.txt');
  const stage=prepareApps(plans[0].token),short=focus(stage,plans[1].token);
  const compare=(a,b)=>compareApps(a,stage,b,short,original);
  assert.equal(short.order.length,88);
  assert.equal(compare(raw,small).total,896);
  assert.equal(896-r.unique,808);
  assert.throws(()=>compare(raw,small.replace('73 0 0 0','42 0 0 0')),/disagrees/);
  assert.throws(()=>compare(raw.replace('9 -4 1 1 16','9 -4 1 0 16'),small));
  assert.throws(()=>compare(raw.replace('7794 0','1 0'),small));
  assert.throws(()=>compare(raw,small.replace('QNX 8.0.0','QNX 7.1.0')));
  assert.throws(()=>compare(raw.replace('HUB-END','HUB-CUT'),small));
});

test('browser recognizes a different boot, ignores outer boot text, rejects partial, duplicate and altered runs',()=>{
  const read=body=>checkConsole(body,plans,table);
  const small=rec('focused.txt'),full=rec('apps.txt');
  assert.equal(read(full).runs,896);assert.equal(read(small).runs,88);
  assert.equal(read(small).included,true);
  const fresh=small.replaceAll(plans[1].token,'a'.repeat(32));
  assert.equal(read('Booting\r\n'+fresh.replaceAll('\n','\r\n')+'Done\n').included,false);
  assert.throws(()=>read(small.replace('73 0 0 0','42 0 0 0')),/next byte/);
  for(const wrong of [small+full,small+small,small.slice(120),small.replace(plans[1].token,'0'.repeat(32)),
    small.replace(plans[1].id,'0'.repeat(64)),small.replace('x86_64','aarch64'),small.replace(/.* APP .*\n/,''),
    full.replace('7794 0','7795 0'),'0'.repeat(1048577)])assert.throws(()=>read(wrong));
});

test('the exported reconnect kit verifies source, rebuilds C and labels host evidence separately',{timeout:120000},async t=>{
  const cwd=mkdtempSync(join(tmpdir(),'hub-reconnect-'));t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  const {mask,digest}=choose(table,71,true).best;
  assert.equal(mask,49);
  const request={format:'hub-recovery/1',wanted:71,apps:[1,5,6,8],mask,digest};
  const archive=appendSelection(kit,request,diff(mask));
  writeFileSync(join(cwd,'test.zip'),new Uint8Array(await archive.arrayBuffer()));
  execFileSync('unzip',['-q','test.zip'],{cwd});
  const run=(...args)=>spawnSync(process.execPath,['selection/check.mjs',...args],{cwd,encoding:'utf8',timeout:60000});
  const first=run();assert.equal(first.status,0,first.stderr);
  assert.match(first.stdout,/16 host observations/);assert.match(first.stdout,/4 of 4 follow-up reads/);
  const packet=JSON.parse(readFileSync(join(cwd,'review.json'),'utf8'));
  assert.equal(packet.runs[0].source,digest);
  packet.runs[0].source=table[17].digest;
  writeFileSync(join(cwd,'old.json'),JSON.stringify(packet));
  const old=run('--verify','old.json');
  assert.equal(old.status,1);assert.match(old.stdout,/0 of 4 follow-up reads/);
  writeFileSync(join(cwd,'change.patch'),diff(17));
  assert.equal(run('--verify','review.json').status,2);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {appendFileSync,existsSync,mkdtempSync,readFileSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {diff} from '../twins/bench/i2c/recovery/apps.mjs';
import {file} from '../twins/bench/i2c/selection/plan.mjs';
import {seed} from '../twins/bench/i2c/checkout/suite.mjs';

const script=fileURLToPath(new URL('../scripts/review-patch.mjs',import.meta.url));
function sandbox(t){
  const dir=mkdtempSync(join(tmpdir(),'hub-patch-review-'));
  t.after(()=>rmSync(dir,{force:true,recursive:true}));
  const path=name=>join(dir,name);
  const write=(name,contents)=>writeFileSync(path(name),contents);
  const run=(code,...args)=>{
    const result=spawnSync(process.execPath,[script,...args],{cwd:dir,encoding:'utf8',timeout:15000});
    assert.equal(result.status,code,result.error?.message||result.stderr||result.stdout);
    assert.ok(!result.stdout.includes(dir)&&!result.stderr.includes(dir));
    return code===2?result.stderr:result.stdout;
  };
  return {path,write,run,read:name=>JSON.parse(readFileSync(path(name),'utf8'))};
}

test('Patch CLI identifies PR #13 callers, distinguishes reporting from recovery and blocks incomplete strict reviews',t=>{
  const {path,write,run,read}=sandbox(t);
  write('proposal.diff',diff(1));
  const out=run(0,'proposal.diff','--json','review.json','--markdown','review.md');
  assert.equal(out,readFileSync(path('review.md'),'utf8'));
  assert.match(out,/unresolved checks remain/);
  assert.equal(out.match(/PCF8591 · /g).length,3);
  for(const name of ['10K potentiometer','GG board','LED control'])assert.ok(out.includes(name+' | no → yes | no → no'));
  const review=read('review.json');
  assert.equal(review.decision,'allow');
  assert.equal(review.affected,7);
  assert.equal(review.after.known,7);
  assert.deepEqual([review.after.report,review.after.read,review.after.passed],[3,0,0]);
  assert.ok(review.apps.every(a=>a.after.rows.length===2&&a.after.binary.length===64));
  run(1,'proposal.diff','--strict','--json','strict.json');
  assert.equal(read('strict.json').decision,'block');
  write('both.diff',diff(33));
  run(0,'both.diff','--base','proposal.diff','--json','pair.json');
  const paired=read('pair.json');
  assert.deepEqual([paired.after.report,paired.after.read,paired.after.passed],[3,7,3]);
});

test('A regression blocks a tied four-of-seven result and a single caller fix passes strict review',t=>{
  const {write,run,read}=sandbox(t);
  write('lcd.diff',diff(35));write('light.diff',diff(37));
  const report=run(1,'light.diff','--base','lcd.diff','--json','tie.json');
  const tie=read('tie.json');
  assert.deepEqual([tie.before.passed,tie.after.passed,tie.lost,tie.gained],[4,4,1,1]);
  assert.match(report,/LCD 1602 .* Regression/);assert.match(report,/BH1750 light sensor .* Improved/);
  write('omit-lcd.diff',diff(61));write('all.diff',diff(63));
  run(0,'all.diff','--base','omit-lcd.diff','--strict','--json','ready.json');
  const ready=read('ready.json');
  assert.deepEqual([ready.affected,ready.gained,ready.after.passed],[1,1,7]);
  assert.deepEqual(ready.changed,[file('program2.c')]);
  // Removing reporting still loses three checks while both totals stay at zero.
  write('report.diff',diff(1));
  write('retry.diff',diff(32));
  run(1,'retry.diff','--base','report.diff','--json','mixed.json');
  const mixed=read('mixed.json');
  assert.deepEqual([mixed.before.passed,mixed.after.passed,mixed.lost,mixed.gained],[0,0,3,7]);
});

test('A single new input blocks only its dependent client and preserves all other build evidence',t=>{
  const {path,write,run,read}=sandbox(t);
  seed('fixed',path('checkout'));
  write('all.diff',diff(63));
  run(0,'checkout','--strict','--base','all.diff','--json','same.json');
  assert.equal(read('same.json').affected,0);
  const marker='PRIVATE_PATCH_CONTENT';
  appendFileSync(path('checkout/'+file('program2.c')),'\n#error '+marker+'\n');
  const result=run(1,'checkout','--base','all.diff','--json','unknown.json');
  const unknown=read('unknown.json');
  assert.deepEqual([unknown.affected,unknown.after.known,unknown.after.passed,unknown.lost],[1,6,6,0]);
  const lcd=unknown.apps.find(a=>a.id===2);
  assert.equal(lcd.newlyUnverified,true);assert.equal(lcd.after.binary,null);
  assert.ok(!result.includes(marker)&&!JSON.stringify(unknown).includes(marker));
  run(1,'all.diff','--base','checkout','--json','unknown-base.json');
  assert.equal(read('unknown-base.json').before.unknown,1);
  write('custom.diff',diff(1).replace('+    return status;','+    return status; /* new library bytes */'));
  run(1,'custom.diff','--json','shared.json');
  assert.equal(read('shared.json').after.unknown,7);
});

test('Patch CLI rejects malformed or linked inputs, unknown options and report overwrites',t=>{
  const {path,write,run}=sandbox(t);
  assert.match(run(0,'--help'),/--strict/);
  write('proposal.diff',diff(1));
  write('bad.diff',diff(1).replace('-    return I2C_SUCCESS;','-    return SECRET;'));
  write('large.diff',Buffer.alloc(262145));write('invalid.diff',Buffer.from([0xff]));
  symlinkSync(path('proposal.diff'),path('link.diff'));
  for(const input of ['bad.diff','link.diff','invalid.diff','large.diff','missing.diff']){
    assert.ok(!run(2,input,'--json','new.json').includes('SECRET'));
    assert.ok(!existsSync(path('new.json')));
  }
  run(2,'proposal.diff','--strict','--strict');
  run(2,'proposal.diff','--unknown');
  run(2,'proposal.diff','--markdown','proposal.diff','--json','new.json');
  run(2,'proposal.diff','--markdown','new.json','--json','./new.json');
  assert.ok(!existsSync(path('new.json')));
  assert.equal(readFileSync(path('proposal.diff'),'utf8'),diff(1));
});

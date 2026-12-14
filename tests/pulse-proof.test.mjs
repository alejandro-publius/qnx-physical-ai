import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {minimum,witness} from '../web/pulse/proof.mjs';
import {replay,slot,solve} from '../web/pulse/model.mjs';
import {pulseKit,selection} from '../lib/pulse.mjs';

test('every reuse scope has a pair of identical slot observations with opposite answers',()=>{
  for(let n=2;n<=16;n++)for(let s=1;s<=n;s++){
    const p=minimum(n,s);
    assert.equal(p.mask,s===1?5:s===n?3:7);
    assert.equal(p.states,n*(n+1));
    assert.deepEqual(p.viable,p.mask===7?[7]:[p.mask,7]);
    if(s===n){assert.deepEqual(p.pair,[]);continue}
    const [good,bad]=p.pair.map(({trace,step})=>replay(trace,s).frames[step-1]);
    assert.deepEqual([good.expected,bad.expected],[true,false]);
    assert.equal(good.live,bad.live);
    assert.equal(slot(good.held,s),slot(bad.held,s));
    assert.deepEqual(good.votes.slice(0,3),bad.votes.slice(0,3));
  }
  assert.throws(()=>minimum(1,1));
  assert.throws(()=>minimum(4,5));
});
test('every check state used to infer the rule has a legal FIFO witness',()=>{
  for(let n=2;n<=16;n++)for(let current=1;current<=n;current++)
    for(let pulse=1;pulse<=current;pulse++)for(const open of [true,false]){
      const point=witness(n,pulse,current,open);
      const f=replay(point.trace,2).frames[point.step-1];
      assert.deepEqual([f.live,f.held,f.open,f.expected],[current,pulse,open,open&&pulse===current]);
    }
});
test('all three generated C rules agree with the serial check across the exported scope',t=>{
  for(const slots of [1,2,3]){
    const cwd=mkdtempSync(join(tmpdir(),'pulse-rule-'));
    t.after(()=>rmSync(cwd,{recursive:true,force:true}));
    writeFileSync(join(cwd,'kit.zip'),pulseKit({...selection,slots}));
    execFileSync('unzip',['-q','kit.zip'],{cwd});
    execFileSync('cc',['-std=c11','-Wall','-Wextra','-Werror','-O2','pulse.c','-o','pulse'],{cwd});
    const result=JSON.parse(execFileSync('./pulse',['--sweep','3',String(slots)],{cwd}));
    assert.equal(result.orders,211);
    assert.deepEqual(result.failures,solve(3,slots).fails.map(Number));
  }
});

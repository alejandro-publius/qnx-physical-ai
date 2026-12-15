import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, writeFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {guestRetests, flags, parseRetest, maxBytes} from '../web/port-reruns.mjs';

const check=fileURLToPath(new URL('../tools/port-review/retest/check.mjs',import.meta.url));
const tag='HUB-'+'f'.repeat(64);
// Synthetic input fixtures. Only the counters come from the saved measurements.
function example(cpu) {
  const b=guestRetests[cpu-1]??guestRetests[0];
  return [
    ...(cpu?['Booting','HUB-SERIAL-ONLY-v1',tag+'-BEGIN','HUB-RETEST 1 QNX 8.0.0 x86_64 '+cpu]:
      ['HUB-RETEST 1 HOST - - 0']),
    ...b.jpeg.map(r=>'JPEG '+r.join(' ')),
    ...b.xml.map(r=>'XML '+r.join(' ')),
    'END', ...(cpu?[tag+'-END']:[]), ''
  ].join(cpu?'\r\n':'\n');
}

test('identical JPEG controls and independent XML diagnostic counts across CPU settings',()=>{
  const boots=[1,2].map(i=>parseRetest(example(i)));
  assert.deepEqual(boots,guestRetests);
  assert.deepEqual(boots[0].jpeg,boots[1].jpeg);
  assert.deepEqual(flags(boots).map(f=>[f.cpu,f.trial,f.lines]),[[1,3,21],[2,1,1641],[2,2,1470],[2,3,1242]]);
  assert.equal(parseRetest(example(0)).cpu,0);
});

test('refuse partial runs, repeated runs, ambiguous targets and incomplete assertions',()=>{
  const t=example(2);
  for (const bad of ['',null,' '.repeat(maxBytes+1),t+t,t.slice(0,-8),t.replace('QNX','HOST'),
    t.replace('8.0.0','7.1.0'),t.replace('x86_64 2','aarch64le 2'),t.replace(tag+'-END',tag+'0-END'),
    t.replace('JPEG cjpeg 8','JPEG cjpeg-static 8'),t.replace('0 0 255','0 0 0'),
    t.replace('0 0 255','0 1 255'),t.replace('12402','0'),t.replace('XML 2 ','XML 1 '),
    t.replace('0 1 1 1','1 1 1 1'),t.replace('0 1 1 1','0 0 1 1'),
    t.replace('0 1 1 1','0 1 0 1'),t.replace('0 1 1 1','0 1 1 0'),
    t.replace('1641','1'),t.replace('1641','-10'),t.replace('1641','1641.0'),example(0)+example(0)]) {
    assert.throws(()=>parseRetest(bad));
  }
});

test('check reports diagnostics and keeps strict review separate from incomplete input',t=>{
  const tmp=mkdtempSync(join(tmpdir(),'hub-retest-'));
  t.after(()=>rmSync(tmp,{force:true,recursive:true}));
  const run=(...args)=>spawnSync(process.execPath,[check,...args],{encoding:'utf8'});
  const path=join(tmp,'input.log');
  const original=run();
  assert.equal(original.status,0);
  assert.match(original.stdout,/REVIEW · 4 of 6/);
  assert.equal(run('--strict').status,1);
  writeFileSync(path,example(2));
  assert.equal(run('--input',path,'--compare').status,0);
  writeFileSync(path,example(2).replace('1641','1642'));
  assert.equal(run('--input',path,'--compare').status,2);
  assert.equal(run('--input',path,'--strict').status,1);
  writeFileSync(path,example(0).replace('21 0 1','0 0 0'));
  assert.equal(run('--input',path,'--strict').status,0);
  assert.equal(run('--input',path,'--compare').status,2);
  writeFileSync(path,example(2).slice(0,-8));
  assert.equal(run('--input',path).status,2);
  assert.equal(run('--input',tmp).status,2);
  assert.equal(run('--unknown').status,2);
});

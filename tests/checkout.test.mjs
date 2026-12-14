import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync,symlinkSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {sha} from '../twins/bench/i2c/matrix.mjs';
import {withRevision} from '../twins/bench/i2c/recovery/apps.mjs';
import {seed,host,checkoutModel,readSource,wrap,common} from '../twins/bench/i2c/checkout/suite.mjs';
import {inspectCheckout,changes,planHeader,observer} from '../twins/bench/i2c/checkout/judge.mjs';
import {stage,validateStage,collect} from '../twins/bench/i2c/checkout/native.mjs';

const model=checkoutModel(),source=mask=>withRevision(mask,(_,src)=>src);
const check=p=>inspectCheckout(p,model,sha);
const temp=t=>{
  const dir=mkdtempSync(join(tmpdir(),'hub seven-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return dir;
};
test('all 44 client builds agree with the QNX service observations on the host',{timeout:120000},async()=>{
  const bins=new Set();
  for(const mask of [0,1,30,31,32,33,62,63]){
    const result=await check(host(source(mask),model));
    assert.equal(result.known,7);assert.equal(result.disagreements,0);
    assert.equal(result.passed,mask===63?7:mask===33?3:0);
    for(const app of result.apps)bins.add(app.ref.bin);
  }
  assert.equal(bins.size,44);
});
test('an alternate client can pass without inheriting the earlier QNX record',async()=>{
  const src=source(63),base=await check(host(src,model));
  const change=src['program2.c'].replace('if (smbus_cleanup(BUS)) return 1;','int status = smbus_cleanup(BUS); if (status != 0) return 1;');
  assert.notEqual(change,src['program2.c']);
  src['program2.c']=change;
  const newResult=await check(host(src,model));
  assert.equal(newResult.known,6);assert.equal(newResult.passed,7);
  assert.deepEqual(changes(base,newResult).filter(s=>s.changed).map(s=>s.name),['LCD 1602']);
  src['program2.c']=change.replace('if (status != 0) return 1;','(void)status;');
  const broken=await check(host(src,model));
  assert.equal(broken.passed,6);
  assert.equal(changes(newResult,broken)[3].verdict,'Regressed');
  const wrong=wrap({...hostData(broken),platform:'linux/riscv'});
  await assert.rejects(check(wrong),/platform/);
  const data=hostData(broken);
  for(const mutate of [d=>d.rows.reverse(),d=>d.rows.pop(),d=>d.rows[0]+=' 0',d=>d.pass=true,
    d=>d.files.pop(),d=>d.rows[0]=d.rows[0].replace(' 73 ',' 0 '),d=>d.basis='0'.repeat(64)]){
    const copy=structuredClone(data);mutate(copy);
    await assert.rejects(check(wrap(copy)));
  }
  const stale=wrap(data);stale.data.rows.reverse();
  await assert.rejects(check(stale),/checksum/);
});
function hostData(result){
  return {schema:'hub.checkout/1',basis:model.basis,files:result.files,kind:'host',platform:result.label,
    rows:result.apps.flatMap(a=>a.results.map(r=>r.raw))};
}
test('the source reader rejects links, protects existing trees and includes the wrapper',t=>{
  const root=join(temp(t),'fixtures');seed('fixed',root);
  assert.deepEqual(readSource(root),source(63));
  assert.throws(()=>seed('original',root),/EEXIST/);
  const file=join(root,model.paths.find(p=>p.endsWith('pca9685.c')));
  rmSync(file);symlinkSync(join(root,'LICENSE'),file);
  assert.throws(()=>readSource(root),/regular file/);
});
test('native staging includes custom inputs and binds all 18 observations to one boot',async t=>{
  // Protocol fixture only. No VM runs and no result escapes the temporary directory.
  const out=join(temp(t),'job'),src=source(63);
  src['program2.c']+='\n/* test-only alternate */\n';
  const {data,files}=stage(src,out,model);
  assert.equal(files['app5/program.c'],src['program2.c']);
  assert.equal(validateStage(out,model).data.token,data.token);
  const id=sha(planHeader(model,data.files,data.token));
  assert.equal(observer(data.token,id),files['observe.sh']);
  const names=['-env','-bus',0,1,2,3,4,5,6,7,8].map(k=>'src/bin/hub-case'+k).concat('output/ifs.bin','output/disk-qemu.vmdk');
  const build=names.map(n=>sha(n)+'  '+n).concat(sha(files['observe.sh'])+'  src/observe.sh').join('\n')+'\n';
  const trial=host(src,model);
  const lines=['HUB-START '+data.token+' '+id,model.target,'KERNEL '+model.kernel,'COMPILER '+model.compiler,'GUEST cpus=2 parent=10',
    ...[...model.controls,...trial.data.rows].map((r,i)=>Math.floor(i/2)+' '+(i%2)+' '+r),'HUB-END '+data.token];
  writeFileSync(join(out,'console.log'),['ignored boot preamble',...lines,'end'].join('\r\n'));
  writeFileSync(join(out,'build.sha256'),build);
  const packet=await collect(out,model);
  assert.equal((await check(packet)).known,6);
  assert(!JSON.stringify(packet).includes('ignored boot'));
  assert.throws(()=>changes({guest:false},{guest:true}),/platform/);
  for(const i of lines.keys()){
    const bad=lines.slice();bad[i]+=' 0';
    await assert.rejects(check(wrap({...packet.data,serial:bad.join('\n')})));
  }
  for(const override of [{build:build+build},{token:'f'.repeat(32)},{files:common(source(63),model).files},
    {build:build.replace(sha(files['observe.sh']),'0'.repeat(64))}]){
    await assert.rejects(check(wrap({...packet.data,...override})));
  }
  const path=join(out,'src/app2/rpi_i2c.c');
  writeFileSync(path,readFileSync(path,'utf8')+'\n');
  assert.throws(()=>validateStage(out,model),/changed guest/);
});

test('a maintainer can distinguish changed files, regressions and missing QNX coverage in a draft',async()=>{
  const {reviewText}=await import('../twins/bench/i2c/checkout/report.mjs');
  const load=key=>check(JSON.parse(readFileSync(new URL('../twins/bench/i2c/checkout/'+key+'.json',import.meta.url))));
  const a=await load('library'),b=await load('fixed');
  const body=reviewText(model,[a,b]);
  assert.match(body,/3\/7 → 7\/7 clients passed\. 4 fixed\. 0 regressed/);
  assert.match(body,/No new guest ran/);
  assert.equal(body.split('## Changed files')[1].split('## Reproduce')[0].trim().split('\n').length,6);
  assert.ok(!body.includes(process.cwd()));
  assert.match(reviewText(model,[b,a]),/4 regressed/);
  const alternate=hostData(b);
  alternate.files=alternate.files.slice();
  alternate.files[model.paths.findIndex(p=>p.endsWith('/lcd-1602.c'))]=sha('unit-test-only');
  const changed=await check(wrap(alternate));
  assert.equal(changed.known,6);
  assert.match(reviewText(model,[changed]),/LCD 1602\. Run these inputs on QNX/);
  assert.doesNotMatch(reviewText(model,[changed]),/## Changed files/);
});

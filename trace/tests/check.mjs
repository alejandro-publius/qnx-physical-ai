import {fileURLToPath} from 'node:url';
import {readFileSync,writeFileSync,mkdtempSync,rmSync,copyFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const base=fileURLToPath(new URL('../',import.meta.url));
const root=f=>join(base,f),read=f=>readFileSync(root(f),'utf8');
const tmp=mkdtempSync(join(tmpdir(),'hub-clean-'));
function call(bin,args,{code=0,input,cwd=tmp}={}){
  const r=spawnSync(bin,args,{cwd,input,encoding:'utf8',timeout:90000});
  assert.equal(r.status,code,args.join(' ')+' '+(r.error||r.stderr||r.stdout).slice?.(0,300));
  return r;
}
const node=(args,opt)=>call(process.execPath,args,opt);
const run=(args=[],opt)=>node(['pulse-kit.mjs',...args],opt);
const write=(file,s)=>writeFileSync(join(tmp,file),s);
try{
  copyFileSync(root('pulse-kit.mjs'),join(tmp,'pulse-kit.mjs'));
  const ref=read('evidence/linux-all.txt');
  const graph=node([root('lab/hub-priority.mjs'),'test']).stdout;
  assert.equal(graph,read('evidence/graph.txt'));
  assert(graph.includes('Totals 640512 449432 2584 1908 0'));
  console.log('PASS  Two host enumerators, graph checks and 253 negative model and report checks');
  assert.equal(run(['--emit']).stdout,read('lab/priority.c'));
  run();
  assert.equal(readFileSync(join(tmp,'return.txt'),'utf8'),ref);
  run([],{code:1});assert.equal(readFileSync(join(tmp,'return.txt'),'utf8'),ref);
  run(['--verify','return.txt']);
  write('changed.txt',ref.replace('K 12211 check 15 1 5 1 0 1 0 0','K 12211 check 15 1 5 1 0 1 0 1'));
  assert.match(run(['--verify','changed.txt'],{code:1}).stderr,/Pulse check differs/);
  write('truncated.txt',ref.slice(0,-5));run(['--verify','truncated.txt'],{code:1});
  write('extra.txt',ref+'END\n');run(['--verify','extra.txt'],{code:1});
  write('crlf.txt',ref.replaceAll('\n','\r\n'));run(['--verify','crlf.txt']);
  write('unknown.txt',ref.replace('HOST','QNX 7.1.0 x86_64'));run(['--verify','unknown.txt'],{code:1});
  console.log('PASS  Standalone C kit, 60 focused checks and 96 sweep summaries, no overwrite, malformed reports rejected');
  const bad=run(['--demo-bug'],{code:3});assert.match(bad.stderr,/Step 15 .*pulse R1 .*active R5/);
  run(['--init']);run(['--init'],{code:1});run(['--test','policy.h']);
  write('alternative.h','static int choose_tag(int p, unsigned b){(void)p; for(int i=3;i>=0;i--)if(!(b&(1u<<i)))return i;return -1;}');
  run(['--test','alternative.h']);
  write('broken.h','static int choose_tag(int p, unsigned b){(void)b;return p;}');
  run(['--test','broken.h'],{code:3});
  write('bad.h','static int choose_tag(int p, unsigned b){(void)b;(void)p;return 4;}');
  run(['--test','bad.h'],{code:2});
  console.log('PASS  Broken policy detected at step 15, two valid allocators pass, out-of-range return fails');
  const e=run(['--example']).stdout;assert.equal(e,read('evidence/sensor-example.txt'));
  function audit(input,code){write('events.txt',input);const r=run(['--audit','events.txt'],{code});return code!==1?JSON.parse(r.stdout):null}
  assert.equal(audit(e,3).wrong,1);
  const corrected=e.replace('CHECK 1 1','CHECK 1 0').replace('OPEN 5 1 0','OPEN 5 1 1');
  assert.equal(audit(corrected,0).wrong,0);
  assert.equal(audit(corrected.replace('CHECK 5 1','CHECK 5 0'),3).missed,1);
  for(const d of [e.replace('TAKE 2','TAKE 1'),e.replace('OPEN 5 1 0','OPEN 5 1 4'),e.slice(0,-5),e.replace('CHECK 2 0','CHECK 2 2'),'','<img>'])audit(d,1);
  console.log('PASS  Event log audit, false alert, missed alert, repaired log and six invalid inputs');
  const folder=root('examples/station'),station=JSON.parse(read('examples/station/captures.json'));
  call(process.env.CC||'cc',['-std=c11','-O2','-Wall','-Wextra','-Werror','-pthread',join(folder,'platform.c'),'-o',join(tmp,'display')]);
  const input=read('examples/station/input.txt');
  assert.equal(input,'8\n'+station.events.map(e=>[e.generation,e.sequence,e.value].join(' ')+'\n').join(''));
  for(const [j,name] of ['legacy','fixed'].entries()){
    const output=call(join(tmp,'display'),['host',name],{input}).stdout.trim().split('\n');
    assert.equal(output[4],j?'12':'9');assert.equal(output[7],'14');
    for(const rec of station.records){
      for(const f of ['platform.c','transport.h'])assert.equal(createHash('sha256').update(read('examples/station/'+f)).digest('hex'),rec.source[f]);
      assert.deepEqual(rec.header.slice(1),['QNX','8.0.0','x86_64']);
      assert.deepEqual(output,rec.excerpt.slice(1+j*9,9+j*9));
    }
  }
  console.log('PASS  Host station replay agrees with both archived guest excerpts on all eight outputs in each mode');
  console.log(node([root('examples/fifo/check.mjs'),'host']).stdout.trim());
  console.log(node([root('examples/fifo/tests/verify.mjs')]).stdout.trim());
  console.log('PASS  Host checks complete. No QNX guest or physical board was started.');
}finally{rmSync(tmp,{recursive:true,force:true})}

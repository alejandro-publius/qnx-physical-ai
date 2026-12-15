import assert from 'node:assert/strict';
import {test} from 'node:test';
import {spawnSync} from 'node:child_process';
import {existsSync, mkdtempSync, readFileSync, writeFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {archive} from '../tools/pulse-guard/target/verify.mjs';
import '../tools/pulse-guard/portable.js';

const check = fileURLToPath(new URL('../tools/pulse-guard/check.mjs',import.meta.url));
const boots = archive();

function setup(t) {
  const cwd = mkdtempSync(join(tmpdir(),'guard test '));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  function run(exe,args,status=0) {
    const r=spawnSync(exe,args,{cwd,encoding:'utf8',timeout:30000});
    assert.equal(r.status,status,String(r.error||r.stderr||r.stdout.slice(0,200)));
    return r.stdout;
  }
  const cli=(args,status)=>run(process.execPath,[check,...args],status);
  const read=file=>readFileSync(join(cwd,file),'utf8');
  const write=(file,data)=>writeFileSync(join(cwd,file),data);
  const build=(name,status)=>{
    run(process.env.CC||'cc',['-std=c11','-pedantic','-Werror','-Wall','-Wextra',name+'.c','-o',name]);
    const text = run(join(cwd,name),[],status);
    write(name+'.txt',text);
    return text;
  };
  return {cwd,cli,read,write,build};
}

test('a portable C file and a separate sender and observer agree on all 2,052 decisions',t=>{
  const {cli,read,build,write}=setup(t);
  for(const [key,wrong] of [['9',1],['8',2],['lease',0]]){
    const src=key+'.c', input=key+'.txt';
    cli(['--export-c',src,'--rule',key]);
    assert.equal(read(src),PulseGuard.program(boots,key));
    const result=PulseGuard.inspect(boots,build(key,+!!wrong));
    assert.equal(result.passed,2052-wrong);
    assert.deepEqual(result.failures.map(r=>r.gap+41),wrong===2?[553,1065]:wrong?[1065]:[]);
    const out=cli(['--guard',src,'--confirm',input,'--junit',key+'.xml'],+!!wrong);
    assert.match(out,/All 2,052 returned decisions match a fresh two-process host run/);
    assert.match(read(key+'.xml'),new RegExp('tests="2052" failures="'+wrong+'"'));
  }
  write('quiet.c',read('lease.c').replace('return event.slot == active.slot && event.ticket == active.ticket;',
    '(void)event; (void)active; return 0;'));
  const dropped=PulseGuard.inspect(boots,build('quiet',1).replaceAll('\n','\r\n'));
  assert.equal(dropped.missed,1026); assert.equal(dropped.stale,0);
  assert.match(cli(['--guard','quiet.c','--confirm','quiet.txt'],1),/R42.current/);
});

test('distinguish a valid file, a damaged input and a changed decision',t=>{
  const {cwd,cli,read,build,write}=setup(t);
  cli(['--export-c','rule.c']);
  assert.equal(read('rule.c'),PulseGuard.program(boots,'9'));
  const body=build('rule',1);
  for(const changed of [
    body.slice(0,-1), body+body, 's'.repeat(PulseGuard.limit+1),
    body.replace(boots[0].pin,boots[1].pin), body.replace('1024 0 513 1','1024 0 514 1'),
    body.replace('1024 0 513 1 1 1','1024 0 513 1 0 2'), body.replace('1025 1 513 0','1024 1 513 0'),
    body.replace('END\n','END\n\n'), body.replace('1024 0 513 1 1 1','<bad>')
  ]) assert.throws(()=>PulseGuard.inspect(boots,changed));
  // A file alone cannot authenticate a decision. Only rerunning the predicate can.
  const changed=body.replace('1024 0 513 1 1 1','1024 0 513 1 0 1');
  assert.equal(PulseGuard.inspect(boots,changed).passed,2052);
  write('changed.txt',changed);
  cli(['--guard','rule.c','--confirm','changed.txt','--junit','unverified.xml'],2);
  assert(!existsSync(join(cwd,'unverified.xml')));
  for (const args of [['--confirm','rule.txt'],['--target','qnx','--export-c','n.c'],
    ['--export-c','n.c','--guard','rule.c'],['--export-c','rule.c','--rule','lease'],
    ['--export-c','n.c','--junit','report.xml'],['--guard','rule.c','--confirm','.']]) cli(args,2);
  assert.equal(read('rule.c'),PulseGuard.program(boots,'9'));
});

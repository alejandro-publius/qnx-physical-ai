import './src/model.js';
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash,randomBytes} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {arch,platform} from 'node:process';
const root=fileURLToPath(new URL('.',import.meta.url));
const read=f=>readFileSync(join(root,f),'utf8');
const sha=x=>createHash('sha256').update(x).digest('hex');
const c=read('src/replay.c'), hash=sha(c), {two,three,verify}=globalThis.Hub;
const [action,...args]=process.argv.slice(2);
const temp=mkdtempSync(join(tmpdir(),'hub-check-'));
const run=(cmd,a,opt={})=>execFileSync(cmd,a,{encoding:'utf8',timeout:60000,maxBuffer:128*1024,...opt});
const store=(file,data)=>writeFileSync(file,data,{flag:'wx',mode:0o600});
const ccFlags=['-std=c11','-O2','-Wall','-Wextra','-DHUB_SOURCE="'+hash+'"',join(root,'src/replay.c')];
const assertMetrics=()=>{
  assert.deepEqual([two.orders.length,two.bad,two.repaired,two.required,two.kept],[22,0,0,9,9]);
  assert.deepEqual([three.orders.length,three.bad,three.repaired,three.required,three.kept],[211,25,0,93,93]);
  assert.equal(two.orders[15].word,'ODCOKDKC');
  assert.equal(three.orders[132].word,'ODCOCOKDKDKC');
  assert.equal(three.orders[132].steps[6].check.old,1);
  assert.equal(three.orders[132].steps[10].check.fix,1);
};
function host(){
  const file=join(temp,'host');
  run(process.env.CC||'cc',[...ccFlags,'-pedantic','-Werror','-o',file]);
  const raw=run(file,[]);
  verify(raw,hash,'HOST');
  console.log(platform,arch,'• fresh host C and JS agree on every decision');
  for(const line of raw.split('\n').filter(s=>s.startsWith('SUMMARY')))console.log(line);
  return raw;
}
function negative(raw){
  let count=0;
  const reject=(fn)=>{assert.throws(fn);count++};
  reject(()=>verify(raw,hash,'QNX'));
  const lines=raw.trimEnd().split('\n');
  for(let j=1;j<lines.length;j++){
    const changed=lines.slice();
    changed[j]+='!';
    reject(()=>verify(changed.join('\n'),hash,'HOST'));
  }
  for(const s of [raw+raw,raw.slice(0,-6),raw.replace(hash,'0'.repeat(64)),raw.replace('HOST','QNX'),raw.replace('x86_64','riscv').replace('aarch64','riscv')])
    reject(()=>verify(s,hash,'HOST'));
  verify(raw.replaceAll('\n','\r\n'),hash,'HOST');
  console.log(count,'negative checks passed');
}
function capture(alias,cpu,out) {
  if(!/^[a-zA-Z0-9][\w.-]{0,99}$/.test(alias)||!['aarch64','x86_64'].includes(cpu)||!out)throw Error('Use a configured SSH alias, x86_64 or aarch64, and a new output directory.');
  const id=randomBytes(16).toString('hex'), bin=join(temp,'probe');
  const variant=cpu==='x86_64'?'gcc_ntox86_64':'gcc_ntoaarch64le';
  run('qcc',['-V'+variant,'-DHUB_REQUIRE_QNX',...ccFlags,'-o',bin]);
  const bytes=readFileSync(bin);
  if(bytes.toString('hex',0,6)!=='7f454c460201'||bytes.readUInt16LE(18)!==(cpu==='x86_64'?62:183))throw Error('Wrong ELF class, byte order or CPU');
  mkdirSync(out,{mode:0o700});
  store(join(out,'probe.elf'),bytes);
  store(join(out,'replay.c'),c);
  const dest='/tmp/hub-'+id;
  const ssh=(script,input)=>run('ssh',['-T','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes',alias,script],{input});
  // All remote paths use an unpredictable, unique directory. Never replace an existing path.
  const remote='set -eu; umask 077; test "$(uname -s)" = QNX; mkdir '+dest+
    '; cd '+dest+'; trap "rm -f probe; cd /tmp; rmdir '+dest+'" 0; cat > probe; chmod 700 probe; ./probe '+id;
  const transcript=ssh(remote,bytes);
  store(join(out,'qnx.txt'),transcript);
  const checked=verify(transcript,hash,'QNX',id,cpu);
  const receipt={...checked,source:hash,binary:sha(bytes),transcript:sha(transcript),timeUTC:new Date().toISOString(),variant,exit:0};
  store(join(out,'receipt.json'),JSON.stringify(receipt,null,2)+'\n');
  console.log('Target returned matching results',receipt);
}
function compare(paths) {
  const records=JSON.parse(read('evidence/compare.json'));
  paths.forEach((path,i)=>{
    if(sha(readFileSync(path))!==records.files[i].sha256)throw Error('Unexpected archive hash for '+path);
    // Compare the new host C transcript directly, independent of the priority adapter.
    const hostRows=read('evidence/host.txt');
    verify(hostRows,hash,'HOST');
    const lines=readFileSync(path,'utf8').trim().split(/\r?\n/);
    let matched=0;
    for(const o of two.orders){
      const start=lines.findIndex(row=>row.startsWith('ORDER '+o.number+' '));
      const word=lines[start].split(' ')[2];
      assert.equal('O'+word.replace('F','C').replace('N','D').replace('T','K'),o.word);
      for(const s of o.checks){
        const [prefix,op,active,pending,pulse,,,combined,want,result]=lines[start+s.step-1].split(' ');
        assert.equal(prefix,'STEP');
        assert.equal(op,word[s.step-2]);
        assert.deepEqual([active,pending,pulse,combined,want,result].map(Number),
          [s.id,+s.open,s.check.from,s.check.old,s.check.expected,s.check.fix]);
        matched++;
      }
    }
    assert.equal(matched,44);
    console.log(path,matched,'shared decisions also agree with the generation harness');
  });
  const report=run(process.execPath,[join(root,'priority/hub-priority.mjs'),'compare',...paths]);
  report.trim().split('\n').forEach((line,i)=>assert.deepEqual(JSON.parse(line),records.files[i].comparison));
  console.log(report);
}
try{
  assertMetrics();
  if(action==='host'&&args.length<=1){
    const text=host();
    if(args.length)store(args[0],text);
    negative(text);
    verify(read('evidence/host.txt'),hash,'HOST');
  }else if(action==='capture'&&args.length===3)capture(...args);
  else if(action==='verify'&&args.length===1)console.log('Self-reported metadata. Rows match.',verify(readFileSync(args[0],'utf8'),hash));
  else if(action==='compare'&&args.length===3)compare(args);
  else if(action==='priority'&&!args.length){
    const tool=join(root,'priority/hub-priority.mjs');
    const file=join(temp,'priority.c'), exe=join(temp,'priority'), out=join(temp,'host.txt');
    store(file,run(process.execPath,[tool,'emit']));
    run(process.env.CC||'cc',['-std=c11','-O2','-Wall','-Wextra','-Werror',file,'-o',exe]);
    const output=run(exe,['--all']);store(out,output);
    console.log(run(process.execPath,[tool,'verify',out]));
    assert.equal(output,read('priority/host-all.txt'));
  }else throw Error('Use host [new.txt] | capture SSH_ALIAS CPU NEW_DIR | verify qnx.txt | compare host.txt one.txt two.txt | priority');
}finally{rmSync(temp,{recursive:true,force:true});}

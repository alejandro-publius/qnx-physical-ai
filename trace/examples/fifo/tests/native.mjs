import {archive,verifyBoot} from '../native/verify.mjs';
import {readFileSync,writeFileSync,mkdtempSync,rmSync,cpSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {createHash,randomBytes} from 'node:crypto';
import assert from 'node:assert/strict';
const home=fileURLToPath(new URL('../',import.meta.url)),tmp=mkdtempSync(join(tmpdir(),'hub-pairs-'));
const sha=x=>createHash('sha256').update(x).digest('hex');
const read=p=>readFileSync(p,'utf8');
const run=(exe,args,expect=0)=>{
  const r=spawnSync(exe,args,{encoding:'utf8',cwd:tmp,timeout:30000});
  assert.equal(r.status,expect,[exe,...args,r.stderr?.slice(0,300),r.stdout?.slice(-100)].join(' '));return r.stdout;
};
const compile=(c,out)=>run(process.env.CC||'cc',['-O2','-std=c11','-Wall','-Wextra','-Werror','-pedantic',c,'-o',out]);
const gate=(args=[],exit=0)=>run(process.execPath,[join(home,'native/verify.mjs'),...args],exit);
const boots=archive(),pairs=boots.slice(2);
let invalid=0;
function reject(op){assert.throws(op);invalid++}
try{
  const cc=process.env.CC||'cc', source=join(home,'src/bridge.c'), digest=sha(read(source)),nonce=randomBytes(16).toString('hex');
  run(cc,['-std=c11','-Wall','-Wextra','-pedantic','-Werror','-O2','-DHUB_SOURCE="'+digest+'"',source,'-o','probe']);
  const host=run('./probe',[nonce]), result=Pairs.parse(host,digest,nonce,true);
  assert.equal(result.count,2186);
  reject(()=>Pairs.parse(host,digest,nonce));
  for(const b of pairs){
    assert.equal(b.count,2186);
    assert.deepEqual(b.rows.map(r=>r.raw.split(' ').slice(0,12)),result.rows.map(r=>r.raw.split(' ').slice(0,12)));
    const lines=b.raw.trim().split('\n');
    const serial=read(join(home,'evidence','bridge-'+b.cpu,'serial.log')).replaceAll('\r','').split('\n');
    for(const [i,r] of b.rows.entries()){
      assert.equal(serial[b.line+i],r.raw);
      for(const k of [1,2,3,4,5,6,7,8,9,10,11]){
        const a=r.raw.split(' ');a[k]=String(+a[k]+1);
        reject(()=>Pairs.parse(b.raw.replace(r.raw,a.join(' ')),b.source,b.run));
      }
      reject(()=>Pairs.parse(b.raw.replace(r.raw,r.raw.split(' ').slice(0,16).join(' ')+' 0'),b.source,b.run));
      assert.equal(Pairs.score(r,'lease',Math.ceil((r.check-r.s1)/1000)).late,false);
      if(r.check-r.s1>1000)assert.equal(Pairs.score(r,'lease',Math.ceil((r.check-r.s1)/1000)-1).late,true);
      for(let bits=0;bits<=9;bits++){
        const activeTag=r.gen%(2**bits);
        const accept=r.slot===0 && activeTag===1%(2**bits);
        assert.equal(Pairs.score(r,String(bits),null).stale,accept);
      }
    }
    for(const s of [b.raw+b.raw,b.raw.replace(b.run,nonce),b.raw.replace(b.source,'0'.repeat(64)),b.raw.replace('QNX','HOST'),b.raw.replace('8.0.0','7.1.0'),lines.slice(1).join('\n'),b.raw.replace('2186','0').replace('RESULT 16 2186','RESULT 16 0')])reject(()=>Pairs.parse(s,b.source,b.run));
  }
  console.log('PASS · POSIX host process pair, 32 saved QNX pairs, counter widths 0–9, exact line mapping and timing limits');
  for(const [rule,expected] of [['0',28],['8',4],['9',0],['quiet',32],['lease',0]]){
    const r=Pairs.report(pairs,rule,null);
    assert.equal(r.failures.length,expected);
    const file='rule-'+rule+'.xml';
    gate(['--junit',file,'--rule',rule],expected?1:0);
    assert.equal(read(join(tmp,file)),r.xml);gate(['--junit',file,'--rule',rule],2);
  }
  assert.equal(Pairs.report(pairs,'lease',1000).failures.length,16);
  gate(['--limit-us','1000'],1);
  for(const args of [['--rule','-1'],['--rule','10'],['--limit-us','NaN'],['--limit-us','0'],['--rule','8','--rule','lease'],['--capture',tmp]])gate(args,2);
  const r=pairs[0].rows[14];
  for(const rule of ['0','1','8','9','lease','quiet']){
    writeFileSync(join(tmp,'case.c'),Pairs.fixture(pairs[0],r,rule));
    compile('case.c','regression');
    run('./regression',[],['9','lease'].includes(rule)?0:1);
  }
  console.log('PASS · six exported C cases, fail-closed CLI, XML parity, timing and no overwrite');
  const state={gap:512,delay:0,cpu:1,rule:'8',timing:false,limit:1000};
  const original=Pairs.receipt(pairs,state);
  assert.deepEqual(Pairs.restore(pairs,JSON.stringify(original)),original);
  for(const v of [{pass:true},{failures:[]},{checks:0},{raw:'fake'},{receipts:original.receipts.slice(1)},{selection:{...state,rule:'lease'}},{selection:{...state,gap:3}},{selection:{...state,limit:null}}]){
    reject(()=>Pairs.restore(pairs,JSON.stringify({...Pairs.receipt(pairs,state),...v})));
  }
  for(const b of boots){
    const dir=join(tmp,b.run);
    cpSync(join(home,'evidence',b.name+'-'+b.cpu),dir,{recursive:true});
    const f=join(dir,'serial.log'),s=read(f);
    assert.equal(verifyBoot(dir,b.pin).run,b.run);
    const edited=s.replace('CORES '+b.cpu,'CORES '+(3-b.cpu));
    writeFileSync(f,edited);
    reject(()=>verifyBoot(dir));
    const receipt=join(dir,'verified.sha256');
    writeFileSync(receipt,read(receipt).replace(sha(s),sha(edited)));
    reject(()=>verifyBoot(dir));
    reject(()=>verifyBoot(dir,b.pin));
  }
  console.log('PASS · review round trip, modified marks and CPU substitutions rejected · '+invalid+' negative assertions total');
} finally {rmSync(tmp,{recursive:true,force:true})}

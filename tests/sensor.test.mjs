import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,readFileSync,mkdirSync,copyFileSync,rmSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {data,here,host,modules,audit} from '../climate/check.mjs';
import {verifyPacket,packet,minimize} from '../climate/replay.mjs';
import {names,suite,engine,oracle,describe,validateFrames,crc,octets,checks,encode,reading,flip,compareResult,IN,OUT,checkReceipt} from '../climate/model.mjs';
import {sensorBundle} from '../lib/climate.mjs';

const model=modules(),frames=validateFrames(data()),run=engine(model.clients);
const read=f=>readFileSync(join(here,f),'utf8');
const scratch=t=>{const dir=mkdtempSync(join(tmpdir(),'hub-climate-'));t.after(()=>rmSync(dir,{force:true,recursive:true}));return dir};
const initial=encode(frames);
const cases=suite(data());
const sha=s=>createHash('sha256').update(s).digest('hex');

test('the upstream and PR files match their git objects and all patch routes yield identical bytes',t=>{
  const dir=scratch(t),file='temp-humidity-sht3x/c/src/temp-humidity-sht3x.c';
  for(const [source,blob] of [['original','450f84e5546adb83c69e31f12e5caa15835f838d'],['pr4','f7ea63b5c783eba7d87eb8a13a3bcddc71e7fc7b']]){
    const text=read(source+'.c');
    assert.equal(createHash('sha1').update('blob '+Buffer.byteLength(text)+'\0').update(text).digest('hex'),blob);
  }
  for(const [patch,source,dest] of [['complete','original','bounded'],['after-pr4','pr4','bounded'],['crc','original','pr4']]){
    const cwd=join(dir,patch);mkdirSync(dirname(join(cwd,file)),{recursive:true});
    copyFileSync(join(here,source+'.c'),join(cwd,file));
    execFileSync('git',['apply','--whitespace=error',join(here,patch+'.patch')],{cwd,env:{PATH:process.env.PATH,GIT_CEILING_DIRECTORIES:dir}});
    assert.equal(readFileSync(join(cwd,file),'utf8'),read(dest+'.c'));
  }
  assert.equal(read('original.c'),readFileSync('twins/bench/i2c/sources/program7.c','utf8'));
});

test('CRC reference covers every 16-bit word and every one- and two-bit fault in 12 measured responses',()=>{
  assert.equal(crc(0xbe,0xef),0x92);
  for(let word=0;word<65536;word++){
    let c=255;
    for(const b of [word>>8,word&255]){
      c^=b;
      for(let i=0;i<8;i++)c=((c<<1)^(c&128?49:0))&255;
    }
    assert.equal(crc(word>>8,word&255),c);
  }
  assert.equal(frames.length,12);
  const counts={};
  for(const {group,input} of cases.rows){
    counts[group]=(counts[group]||0)+1;
    if(group==='one'||group==='two')assert.ok(!checks(reading(input,0)).every(Boolean));
  }
  assert.deepEqual(counts,{clean:12,one:576,two:13536,sequence:15625,control:3,stale:1});
  assert.equal(cases.rows.length,29753);
  assert.throws(()=>octets('1234'));
  assert.throws(()=>encode(frames,'AAAA'));
  assert.throws(()=>flip(initial,0,48));
});

test('all 15,625 schedules match a separate streak counter at the precise attempt',()=>{
  let stops=0;
  const seen=new Set();
  for(const {group,id,input} of cases.rows){
    if(group!=='sequence')continue;
    seen.add(id);
    const at=id.search(/[THWR]{3}/);
    const row=describe(run('bounded',input));
    const n=at<0?6:at+3;
    assert.equal(row.attempts,n);
    assert.equal(row.ended,+(at<0));
    assert.equal(row.exit,+(at>=0));
    assert.equal(row.cleanups,1);
    assert.equal(row.printed,id.slice(0,n).split('.').length-1);
    if(row.exit)stops++;
  }
  assert.equal(seen.size,15625);
  assert.equal(stops,12800);
  const stale=cases.rows.at(-1).input;
  for(const name of names){
    const out=describe(run(name,stale));
    assert.deepEqual(out.values[5],out.values[0]);
    assert.equal(out.printed,6);
  }
});

test('isolates the earliest shortest contiguous counterexample and rejects modified receipts',()=>{
  const row=encode(frames,'.TRHW.');
  const cut=minimize(run,row);
  assert.deepEqual([cut.start,cut.input[0],cut.reason],[1,3,'persistent']);
  assert.equal(minimize(run,encode(frames,'..R..W')),null);
  assert.equal(minimize(run,encode(frames,'H.....')).input[0],1);
  const p=packet(model,run,cut.input);
  assert.deepEqual(verifyPacket(model,run,p),cut.input);
  assert.deepEqual(verifyPacket(model,run,JSON.parse(read('example.json'))),minimize(run,initial).input);
  for(const mutation of [x=>x.clients.reverse(),x=>x.input='ff'+x.input.slice(2),x=>x.clients[1].observed='',x=>x.extra=1,x=>x.base='old']){
    const altered=structuredClone(p);mutation(altered);
    assert.throws(()=>verifyPacket(model,run,altered));
  }
  assert.throws(()=>run('original',new Uint8Array(IN)));
  assert.deepEqual(run('bounded',initial),oracle(initial,'bounded'));
});

test('C and WebAssembly agree on all outcome bytes and the two archived host receipts verify',()=>{
  const current=audit();
  const outputs=Object.fromEntries(current.clients.map(({name,digest,stats})=>[name,{digest,stats}]));
  for(const arch of ['x86_64','arm64']){
    const report=JSON.parse(read('verified/'+arch+'.json'));
    assert.equal(checkReceipt(model,report,current.inputs,outputs),'darwin '+arch);
    report.clients[0].stats.stale=0;
    assert.throws(()=>checkReceipt(model,report,current.inputs,outputs));
  }
  assert.equal(sha(cases.bytes),current.inputs);
  const kit=sensorBundle();
  assert.equal(kit.saved.length,2);
  assert.ok(kit.kit.includes('all-seven.patch'));
  assert.throws(()=>compareResult(cases.rows,new Uint8Array(OUT),'pr4'));
});

test('the policy gate catches six independent C changes with the same runner',t=>{
  const dir=scratch(t),base=read('bounded.c'),changes=[
    ['ignore humidity',' || sht3x_crc8(&rawData[3], 2) != rawData[5]',''],
    ['ignore temperature','sht3x_crc8(&rawData[0], 2) != rawData[2] || ',''],
    ['early exit','#define SHT3X_FAILURE_LIMIT 3','#define SHT3X_FAILURE_LIMIT 2'],
    ['late exit','#define SHT3X_FAILURE_LIMIT 3','#define SHT3X_FAILURE_LIMIT 4'],
    ['never reset','            consecutive_failures = 0;',''],
    ['hide cleanup','if (smbus_cleanup(BUS) != I2C_SUCCESS)','if (smbus_cleanup(BUS) && 0)']
  ];
  for(const [i,[desc,a,b]] of changes.entries()){
    const file=join(dir,'variant'+i+'.c');
    assert.ok(base.includes(a));
    writeFileSync(file,base.replace(a,b));
    const output=host(null,cases.bytes,undefined,file);
    const verdict=compareResult(cases.rows,output,'bounded');
    assert.ok(verdict.mismatches>0,desc);
    console.log(desc,verdict.mismatches,verdict.first.id);
  }
});
test('return a full scan, replay its first mismatch and distinguish a repeatable failure from a passing fix',async t=>{
  const {gunzipSync,gzipSync}=await import('node:zlib');
  const {spawnSync}=await import('node:child_process');
  const {inspectScan}=await import('../climate/scan.mjs');
  const dir=scratch(t),call=(code,...args)=>{
    const result=spawnSync(process.execPath,[join(here,'check.mjs'),...args],{cwd:dir,timeout:25000,encoding:'utf8'});
    assert.equal(result.status,code,[result.error?.message||'',result.stderr,result.stdout].join('\n'));
    return result.stdout;
  };
  const src=join(here,'pr4.c'),fixed=join(here,'bounded.c');
  const path=join(dir,'first.json.gz');
  const stats=JSON.parse(call(1,'candidate',src,path));
  assert.equal(stats.mismatches,12803);
  const original=JSON.parse(gunzipSync(readFileSync(path)));
  const view=await inspectScan(model,original,cases,sha);
  assert.equal(view.failures.length,12803);
  const input=cases.rows[view.failures[0]].input;
  assert.deepEqual(view.at(view.failures[0]),run('pr4',input));
  const file=join(dir,'case.json');
  writeFileSync(file,JSON.stringify(packet(model,run,input)));
  assert.match(call(1,'replay',file,src),/differs from/);
  assert.match(call(0,'replay',file,fixed),/matches/);
  assert.match(call(0,'recheck',src,path),/12803/);
  call(2,'recheck',fixed,path);
  call(2,'candidate',src,path);
  for(const edit of [x=>x.source=1,x=>x.outputs=x.outputs.slice(4),x=>x.summary='pass',x=>x.inputs='stale',x=>x.digest='incorrect',x=>x.platform='qnx arm64']){
    const row=structuredClone(original);edit(row);
    await assert.rejects(inspectScan(model,row,cases,sha));
  }
  const altered=Buffer.from(original.outputs,'base64');altered[0]=1;
  const other=join(dir,'changed.json.gz');
  writeFileSync(other,gzipSync(JSON.stringify({...original,outputs:altered.toString('base64'),digest:sha(altered)})));
  call(2,'recheck',src,other);
  const match=join(dir,'matched.json.gz');
  assert.equal(JSON.parse(call(0,'candidate',fixed,match)).mismatches,0);
  assert.match(call(0,'recheck',fixed,match),/mismatches · 0/);
});

test('QNX staging preserves all sensor inputs and the collector refuses host or incomplete target results',t=>{
  const dir=scratch(t);
  const check=(...args)=>execFileSync(process.execPath,[join(here,'check.mjs'),...args],{cwd:dir,stdio:'pipe'});
  check('stage','target');
  const target=join(dir,'target');
  assert.deepEqual(readFileSync(join(target,'cases.in')),Buffer.from(cases.bytes));
  for(const k of ['original.c','pr4.c','bounded.c','adapter.c','shim/rpi_i2c.h','build-qnx.sh','run-target.sh']){
    assert.equal(read(k),readFileSync(join(target,k),'utf8'));
  }
  assert.throws(()=>check('stage','target'));
  for(const value of ['Darwin 25.0.0 arm64','QNX 7.1.0 x86_64','QNX 8.0.0 aarch64','QNX 8.0.0 x86_64']){
    writeFileSync(join(target,'target.txt'),value);
    assert.throws(()=>check('collect','x86_64','target','guest.json'));
    assert.throws(()=>readFileSync(join(dir,'guest.json')));
  }
});

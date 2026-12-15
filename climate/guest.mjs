import {gunzipSync} from 'node:zlib';
import {randomBytes,createHash} from 'node:crypto';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {resolve,join,dirname,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {here,modules,data,browserBytes,host} from './check.mjs';
import {OUT,engine,suite,ensure,names,compareResult,receipt} from './model.mjs';
import {serialBlock} from '../lcd/verify.mjs';
import {kernel,compiler} from '../lcd/guest.mjs';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const save=(path,bytes)=>writeFileSync(path,bytes,{flag:'wx',mode:0o600});
const read=path=>readFileSync(path,'utf8');
const lcd=resolve(here,'../lcd');
const json=x=>JSON.stringify(x,null,2)+'\n';
const options=['-std=c11','-O2','-Wall','-Werror=return-type','-ffp-contract=off','-Ishim'];
const sample=n=>'-DSAMPLE_FILE="'+n+'.c"';

export function plan(token){
  ensure(/^[0-9a-f]{32}$/.test(token),'Invalid boot identifier.');
  const model=modules(),{bytes,rows}=suite(data());
  const sources=['serial.c','shim/rpi_i2c.h',...names.map(n=>n+'.c')];
  const files=Object.fromEntries(sources.map(f=>[f,read(join(here,f))]));
  const old='int main(void) {',adapter=read(join(here,'adapter.c'));
  ensure(adapter.split(old).length===2,'Unexpected adapter entry point.');
  files['driver.h']=adapter.replace(old,'int host_stream_main(void) {');
  files['cases.inc']=Buffer.from(bytes).toString('hex').match(/.{1,128}/g)
    .map(s=>'"'+s.replace(/../g,p=>'\\x'+p)+'"').join('\n')+'\n';
  for(const f of ['env.c','image.sh'])files[f]=read(join(lcd,f));
  const cc='qcc -Vgcc_ntox86_64 -D_QNX_SOURCE '+options.join(' ')+' ';
  const build=['set -eu','mkdir -p bin',cc+'env.c -o bin/hub-case-env'];
  const commands=['echo "HUB-START @ID@ @PLAN@"','echo "$(uname -s) $(uname -r) $(uname -p)"',
    'echo "KERNEL $(uname -v)"','/system/bin/hub-case-env || exit 7'];
  for(const name of names){
    build.push(cc+"'"+sample(name)+"' serial.c -o bin/hub-case-"+name);
    commands.push('echo "CLIENT '+name+'"','/system/bin/hub-case-'+name+' || exit 9');
  }
  commands.push('echo "HUB-END @ID@"','');
  files['build.sh']=build.join('\n')+'\n';
  const manifest=()=>Object.keys(files).sort().map(f=>sha(files[f])+'  src/'+f+'\n').join('');
  const digest=sha(JSON.stringify([model.base,model.adapter,sha(bytes),manifest(),commands,compiler,kernel,2]));
  files['observe.sh']=commands.join('\n').replaceAll('@ID@',token).replace('@PLAN@',digest);
  const control={'cpus':'2\n','boot-id':token+'\n','inputs.sha256':manifest(),
    'sensor-plan.json':json({token,digest,inputs:sha(bytes),count:rows.length,compiler,kernel})};
  return {token,digest,files,control};
}

function stage(out){
  const p=plan(randomBytes(16).toString('hex'));
  mkdirSync(out,{mode:0o700});
  for(const [key,v] of Object.entries(p.files)){
    const path=join(out,'src',key);
    mkdirSync(dirname(path),{recursive:true});
    save(path,v);
  }
  for(const [key,v] of Object.entries(p.control))save(join(out,key),v);
  return p;
}

export function checkBuild(p,build){
  const expected=new Set(['src/observe.sh','output/ifs.bin','output/disk-qemu.vmdk',
    ...['env',...names].map(k=>'src/bin/hub-case-'+k)]);
  for(const line of build.trimEnd().split('\n')){
    const m=/^([0-9a-f]{64})  (\S+)$/.exec(line);
    ensure(m&&expected.delete(m[2])&&(m[2]!=='src/observe.sh'||m[1]===sha(p.files['observe.sh'])),'Unexpected artifact or observer.');
  }
  ensure(!expected.size,'Incomplete build manifest.');
}
function seal(out){
  const p=plan(read(join(out,'boot-id')).trim());
  for(const [key,v] of Object.entries(p.control))ensure(read(join(out,key))===v,'Changed '+key);
  for(const [key,v] of Object.entries(p.files))ensure(read(join(out,'src',key))===v,'Changed '+key);
  const build=read(join(out,'build.sha256'));
  checkBuild(p,build);
  return {p,build};
}

// Each match can overlap the next output byte. Never trust a length from serial.
export function unpack(encoded,size){
  ensure(typeof encoded==='string'&&encoded.length<=1048576&&/^[0-9a-f]+$/.test(encoded)&&encoded.length%2===0,'Malformed serial bytes.');
  const input=Buffer.from(encoded,'hex'),output=Buffer.alloc(size);
  let i=0,o=0;
  while(i<input.length){
    ensure(o<size,'Trailing serial data.');
    const tag=input[i++];
    if(tag<128)output[o++]=tag;
    else if(tag===255){
      ensure(input[i]>=128,'Invalid escaped literal.');
      output[o++]=input[i++];
    }else{
      ensure(i+2<=input.length,'Truncated match.');
      const d=input.readUInt16LE(i),n=tag-128+4;
      i+=2;
      ensure(d>0&&d<=o&&o+n<=size,'Invalid serial match.');
      for(let k=0;k<n;k++){output[o]=output[o-d];o++}
    }
  }
  ensure(o===size,'Incomplete serial output.');
  return output;
}

export function compareRows(lines,rehearse=false,observe){
  const model=modules(),{rows,bytes}=suite(data()),run=engine(model.clients),results={};
  let i=0;
  for(const name of names){
    ensure(lines[i++]==='CLIENT '+name&&lines[i++]==='ROWS '+rows.length+' '+rows.length*OUT,'Missing sensor group '+name);
    const start=i;
    while(i<lines.length&&lines[i]!=='END-ROWS'){
      ensure(/^(?:[0-9a-f]{2}){1,64}$/.test(lines[i]),'Invalid serial row.');
      i++;
    }
    ensure(lines[i]==='END-ROWS','Incomplete '+name);
    const raw=unpack(lines.slice(start,i).join(''),rows.length*OUT);
    i++;
    const stats=compareResult(rows,raw,name);
    ensure(!stats.mismatches,name+' disagrees with the model at '+stats.first?.id);
    ensure(raw.equals(browserBytes(rows,run,name)),name+' disagrees with WebAssembly.');
    if(rehearse)ensure(raw.equals(host(name,bytes)),name+' disagrees with stdin.');
    results[name]={digest:sha(raw),stats};
    if(observe)observe(name,rows,raw);
  }
  ensure(i===lines.length,'Unexpected serial records.');
  return {model,inputs:sha(bytes),results};
}

export function verifyGuest(text,p,build,observe){
  checkBuild(p,build);
  const lines=serialBlock(text).trimEnd().split('\n');
  ensure(lines.shift()==='HUB-START '+p.token+' '+p.digest&&lines.pop()==='HUB-END '+p.token,'Wrong boot ID or plan.');
  ensure(lines.shift()==='QNX 8.0.0 x86_64'&&lines.shift()==='KERNEL '+kernel&&
    lines.shift()==='COMPILER '+compiler&&lines.shift()==='GUEST cpus=2 parent=10','Wrong guest environment.');
  const {model,inputs,results}=compareRows(lines,false,observe);
  return receipt(model,'qnx x86_64',inputs,results);
}
// Only the serial measurement block and build digests are distributed.
// Check the pinned bytes before parsing. These hashes identify a recording,
// but cannot authenticate the person or computer that produced it.
export function recording(observe){
  const token='e0f7002c61849dcbe868af9748451bd7';
  const file=name=>join(here,'verified',name);
  const serial=gunzipSync(readFileSync(file('qnx-serial.txt.gz')),{maxOutputLength:1048576});
  const build=read(file('qnx-build.sha256'));
  ensure(sha(serial)==='2a7b6f3173b726fc2437c71b60d79a8e91f668811430f1d8c8b9127b441d01eb','The QNX sensor recording changed.');
  ensure(sha(build)==='074741edc26d33a7fdcf4b20a98de0eb6a2340b0b4eff4dab6df1ce5e3b36c16','The QNX build list changed.');
  const p=plan(token),report=verifyGuest(serial.toString('ascii'),p,build,observe);
  ensure(json(report)===read(file('qnx.json')),'The recorded QNX results differ.');
  return {report,token,kernel,compiler,plan:p.digest,serial:sha(serial),build:sha(build)};
}
function collect(out,verify){
  const {p,build}=seal(out);
  const result=verifyGuest(read(join(out,'console.log')),p,build);
  const path=join(out,'result.json');
  if(verify)ensure(read(path)===json(result),'Saved result differs.');
  else save(path,json(result));
  console.log('QNX 8 x86_64 · simulated sensor · 3 × '+result.clients[0].stats.cases+' outcomes verified. '+path);
}
function rehearse(out){
  stage(out);
  const cwd=join(out,'src');
  let text='';
  for(const n of names){
    const file=join(out,n);
    execFileSync('cc',[...options,sample(n),'serial.c','-o',file],{cwd,timeout:60000});
    text+='CLIENT '+n+'\n'+execFileSync(file,[],{cwd,encoding:'utf8',timeout:30000});
  }
  ensure(text.length<1000000,'Serial capture too large.');
  compareRows(text.trimEnd().split('\n'),true);
  save(join(out,'host.log'),text);
  console.log('Host rehearsal only · C stdin, serial output, model and WebAssembly agree · '+text.length+' serial bytes.');
}
function main(){
  const [mode,path,...extra]=process.argv.slice(2);
  if(mode==='recording'&&!path){
    const {report,serial}=recording();
    console.log('Recorded QNX 8 x86_64 · QEMU · simulated I²C · serial SHA-256 '+serial);
    for(const {name,stats,digest} of report.clients)console.log(name+' · '+stats.cases+' verified · '+digest);
    return;
  }
  ensure(path&&!extra.length,'Pass one run directory.');
  const out=resolve(path);
  if(mode==='stage')stage(out);
  else if(mode==='seal')seal(out);
  else if(mode==='rehearse')rehearse(out);
  else if(mode==='collect'||mode==='verify')collect(out,mode==='verify');
  else if(mode==='qnx'){
    stage(out);
    const script=process.platform==='darwin'?'mac-guest.sh':'linux-guest.sh';
    execFileSync('/bin/bash',[join(lcd,script),relative(lcd,out)],{stdio:'inherit',timeout:660000});
    collect(out,false);
  }else throw Error('Use rehearse, stage, qnx, seal, collect or verify with a directory.');
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{main()}catch(e){console.error(e.message);process.exitCode=2}
}

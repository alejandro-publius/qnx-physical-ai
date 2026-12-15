// Compare two archived sensor-only QNX boots offline. No guest launch or compilation.
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {gunzipSync} from 'node:zlib';
import {plan,recording,verifyGuest} from '../climate/guest.mjs';
import {ensure,names,OUT} from '../climate/model.mjs';

const read=file=>readFileSync(new URL('../climate/verified/'+file,import.meta.url));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const token='164664b4c7482fada35e9dbdde6c7f4f';
const entries=text=>new Map(text.trimEnd().split('\n').map(line=>line.split('  ').reverse()));

// Accept byte buffers for testing only. The expected digests always come from this file.
export function verifyRepeat({
  capture=read('repeat/qnx-serial.txt.gz'),manifest=read('repeat/qnx-build.sha256')
}={}){
  ensure(Buffer.isBuffer(capture)&&sha(capture)==='8c70cc373adc40a0fd1ce953ab275f160c5f7db580deb4472f20104b9e6293c7',
    'Changed second sensor capture.');
  ensure(Buffer.isBuffer(manifest)&&sha(manifest)==='0d621100399822da330c61a92222067178883d841b3ded59258ae730c784e218',
    'Changed second build manifest.');
  const serial=gunzipSync(capture,{maxOutputLength:1048576});
  ensure(sha(serial)==='9bfec2302f187a142e0acf1fb2a1e1ce621398ca34f0ab1caf5809e4bf9682e0',
    'Changed second sensor measurement block.');

  const baseline=new Map();
  const first=recording((name,rows,bytes)=>baseline.set(name,bytes));
  const p=plan(token);
  ensure(first.token!==token&&first.serial!==sha(serial)&&first.plan===p.digest,
    'Expected two distinct boot IDs for the same sensor plan.');
  const cases=first.report.clients[0].stats.cases;
  let outcomes=0,bytes=0;
  const report=verifyGuest(serial.toString('ascii'),p,manifest.toString('ascii'),(name,rows,raw)=>{
    ensure(rows.length===cases&&baseline.get(name)?.equals(raw),'Sensor output differs for '+name);
    baseline.delete(name);
    outcomes+=rows.length;
    bytes+=raw.length;
  });
  ensure(!baseline.size&&outcomes===names.length*cases&&bytes===outcomes*OUT&&
    JSON.stringify(first.report)===JSON.stringify(report),'Different sensor inputs, clients or outcomes.');

  // verifyGuest checks the boot-specific observer and the complete manifest layout.
  const original=read('qnx-build.sha256');
  ensure(sha(original)===first.build,'Changed first build manifest.');
  const a=entries(original.toString('ascii')),b=entries(manifest.toString('ascii'));
  const programs=['env',...names].map(name=>'src/bin/hub-case-'+name);
  for(const file of [...programs,'output/disk-qemu.vmdk'])
    ensure(a.has(file)&&a.get(file)===b.get(file),'Changed guest executable or disk digest.');
  for(const file of ['src/observe.sh','output/ifs.bin'])
    ensure(a.get(file)!==b.get(file),'Expected distinct observers and boot images.');

  return {cases,outcomes,bytes,executables:programs.length,
    boots:[{token:first.token,serial:first.serial,build:first.build},{token,serial:sha(serial),build:sha(manifest)}],
    plan:first.plan,inputs:report.inputs,base:report.base,clients:report.clients};
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{
    const args=process.argv.slice(2);
    ensure(!args.length||(args.length===1&&args[0]==='--json'),'Use node scripts/verify-repeat.mjs [--json]');
    const result=verifyRepeat();
    if(args.length)console.log(JSON.stringify(result,null,2));
    else{
      const {cases,clients,outcomes,bytes,executables,boots}=result;
      console.log('Two recorded QNX 8 x86_64 boots · simulated SHT31 · '+executables+' matching executable hashes');
      console.log(clients.length+' clients × '+cases+' cases · '+outcomes+' results match byte for byte ('+bytes+' bytes)');
      for(const {name,digest} of clients)console.log(name+' · output SHA-256 '+digest);
      for(const [i,boot] of boots.entries())console.log('Boot '+(i+1)+' · serial SHA-256 '+boot.serial);
      console.log('Offline consistency check. The recordings do not identify the operator or prove a physical sensor test.');
    }
  }catch(error){
    console.error(error.code?'Unable to read the archived sensor evidence.':error.message);
    process.exitCode=2;
  }
}

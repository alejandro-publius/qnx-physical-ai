// Reconcile four reviewed serial captures with Hub's archived observations,
// regenerated plans and strict patch decisions. No compiler, VM or network.
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {gunzipSync} from 'node:zlib';
import {sha} from '../../twins/bench/i2c/matrix.mjs';
import {rec} from '../../twins/bench/i2c/recovery/apps.mjs';
import {recorded} from '../../twins/bench/i2c/selection/verify.mjs';
import {restartEvidence} from '../../twins/bench/i2c/recovery/verify.mjs';
import {identity} from '../../twins/bench/i2c/recovery/binding.mjs';
import {requireCheck as check} from '../../twins/bench/i2c/checkout/judge.mjs';
import {verifyCombined} from '../../scripts/verify-combined.mjs';
import {review} from './review.mjs';

const here=import.meta.dirname;
const climate=name=>resolve(here,'../../climate/verified',name);
const pins={
  probe:'512292f5e37e175d294b4051b39abb62ef5eed09a248a7dca0b8ea18fd9e12d0',
  sweep:'06e3b64a2128d532d06c0875cf58269e2d7fec63a4916347d68597cd2d084a86',
  repeat:'8c3c4f969b99d74bca10e7c4ead261aea3e6d1b583c6520d6facc80d0e5b1e3a',
  seven:'cd34d61535c5b659e2674a6e377d6b61d5da8f00c757bf3c76f76a8e26729204'
};

export function consoleRecord(name,block,raw=gunzipSync(readFileSync(resolve(here,name+'.serial.gz')),
  {maxOutputLength:65536})){
  check(sha(raw)===pins[name],'Changed '+name+' console bytes.');
  // Hash before converting CRLF. Never print the control bytes in the consoles.
  const lines=raw.toString('latin1').split('\r\n');
  const start=lines.findIndex(s=>s.startsWith('HUB-START '));
  const end=lines.findIndex(s=>s.startsWith('HUB-END '));
  const first=lines[start]?.match(/^HUB-START ([a-f0-9]{32}) ([a-f0-9]{64})$/);
  check(first&&end>start&&lines[end]==='HUB-END '+first[1]&&
    lines.filter(s=>/^HUB-(START|END)\b/.test(s)).length===2&&
    lines.slice(0,start).includes('HUB-SERIAL-ONLY-v1')&&lines.slice(0,start).some(s=>s.includes('QEMU HARDDISK'))&&
    lines[start+1]===identity.target&&lines.slice(end).includes('Startup complete'),'Unexpected boot framing.');
  const serial=lines.slice(start,end+1).join('\n');
  check(serial===block,'Measured '+name+' block differs from the published record.');
  const rows=lines.slice(start,end+1).filter(s=>/ (APP|READ) /.test(s)).length;
  return {name,bytes:raw.length,sha256:sha(raw),serial:sha(serial),token:first[1],plan:first[2],rows,
    firstLine:start+1,lastLine:end+1};
}

const entries=text=>Object.fromEntries(text.trimEnd().split('\n').map(s=>s.split('  ').reverse()));
// The executable digests come from manifests. They are corroborating records,
// not remotely attested measurements of the machine or proof of binary origin.
function checkService(boots,packet){
  const descriptors=['','apps-','focused-',null].map((prefix,i)=>{
    const inputs=prefix===null?readFileSync(climate('seven-inputs.sha256'),'utf8'):rec(prefix+'inputs.sha256');
    const build=prefix===null?packet.data.build:rec(prefix+'build.sha256');
    const src=entries(inputs),out=entries(build);
    check(src['src/observe.sh']===out['src/observe.sh'],'Changed observer for '+boots[i].name);
    Object.assign(boots[i],{inputs:sha(inputs),build:sha(build),observer:out['src/observe.sh'],
      ifs:out['output/ifs.bin'],disk:out['output/disk-qemu.vmdk']});
    return {source:src['src/bus.c'],probe:src['src/probe.c'],binary:out['src/bin/hub-case-bus']};
  });
  const [first]=descriptors;
  check(Object.values(first).every(value=>/^[a-f0-9]{64}$/.test(value))&&
    descriptors.every(d=>d.source===first.source&&d.probe===first.probe&&d.binary===first.binary),
    'Service, probe or resource manager binary changed between runs.');
  return first;
}

function sensorHistory(sweep,packet,combined,gate){
  const oldInputs=entries(rec('apps-inputs.sha256')),oldBuild=entries(rec('apps-build.sha256'));
  const inputs=entries(readFileSync(climate('seven-inputs.sha256'),'utf8')),build=entries(packet.data.build);
  const same=(a,b)=>a&&a===b;
  check(same(inputs['src/application.c'],oldInputs['src/application.c']),'Different application harness.');

  function entry(label,bin,raw,files,binaries){
    const path='src/app'+bin+'/';
    const [id,calls,errno,cleanup,rc,cached,lock,next,retry,last,exit]=raw.split(' ').slice(1).map(Number);
    check(id===7&&calls===4&&errno===9&&rc===exit,'Unexpected SHT3x observation.');
    return {label,bin,source:files[path+'program.c'],library:files[path+'rpi_i2c.c'],
      header:files[path+'public/rpi_i2c.h'],binary:binaries['src/bin/hub-case'+bin],
      errno,cleanup,exit,cached,lock,next:retry===99?null:next,retry,last,raw};
  }
  function archived(label,mask){
    const row=sweep.table[mask].rows.find(r=>r.id===7);
    return entry(label,row.bin,row.raw[1].split(' ').slice(3).join(' '),oldInputs,oldBuild);
  }
  const original=archived('Original',0),library=archived('Library only',33),caller=archived('Caller fixed',63);
  const sensor=gate.guest.result.guestRows.find(a=>a.id===7);
  const revised=entry('Revised SHT3x',7,sensor.rows[1].raw,inputs,build);
  const history=[original,library,caller,revised];
  check(same(original.source,library.source)&&original.library!==library.library&&
    same(library.library,caller.library)&&same(caller.library,revised.library)&&
    history.every(r=>same(r.header,revised.header))&&new Set(history.map(r=>r.source)).size===3&&
    new Set(history.map(r=>r.binary)).size===4&&same(revised.source,combined.sensor)&&
    !Object.values(oldBuild).includes(revised.binary),'Unexpected SHT3x input or executable identity.');
  check(original.cached===1&&original.lock===16&&original.next===null&&original.exit===0&&
    [library,caller,revised].every(r=>r.cleanup===-4&&!r.lock&&!r.cached&&r.next===73)&&
    library.exit===0&&caller.exit===1&&revised.exit===1,'Failed-close sequence changed.');
  return history;
}

export async function verify(){
  const host=climate('seven-host.json'),guest=climate('seven-qnx.json');
  const packet=JSON.parse(readFileSync(guest));
  const boots=[consoleRecord('probe',rec('guest.txt').trimEnd()),consoleRecord('sweep',rec('apps.txt').trimEnd()),
    consoleRecord('repeat',rec('focused.txt').trimEnd()),consoleRecord('seven',packet.data.serial)];
  check(new Set(boots.map(b=>b.token)).size===4,'Duplicate boot identifier.');
  const sweep=restartEvidence(recorded().table);
  const combined=await verifyCombined();
  const counts=[sweep.probes.length,sweep.total,sweep.unique,combined.guest.observations+combined.guest.controls];
  check(boots.every((b,i)=>b.rows===counts[i])&&sweep.matching===45&&
    boots[3].plan===combined.plan&&boots[3].serial===combined.guest.serial,'Archive and console disagree.');
  const gate=review(host,guest,combined.source);
  check(gate.guest.result.checksum===combined.guest.digest&&gate.host.result.checksum===combined.host.digest,
    'Strict review used different inputs.');
  const service=checkService(boots,packet);
  const history=sensorHistory(sweep,packet,combined,gate);
  const lines=packet.data.serial.split('\n');
  const lcd=[0,1].map(n=>{
    const raw=lines.find(s=>s.startsWith(n+' 1 APP 2 '));
    const [, , , ,calls,errno,cleanup,rc,cached,lock,next,retry,last,exit]=raw.split(' ').map(Number);
    check(calls===7794&&errno===9&&cleanup===-4&&exit===n&&rc===exit&&!cached&&!lock&&next===73&&!retry&&!last,
      'Unexpected LCD control.');
    return {calls,errno,cleanup,exit,next,raw};
  });
  return {scope:'Offline consistency check of recorded QEMU runs with virtual I²C. Machine and operator unauthenticated.',
    target:identity.target,kernel:identity.kernel,compiler:identity.compiler,environment:lines[4],boots,service,
    rows:counts.reduce((a,b)=>a+b,0),matchingBinaries:sweep.matching,history,lcd,combined,gate};
}

export function describe(r){
  const prefix=s=>s.slice(0,12);
  const row=(label,v)=>label.padEnd(26)+String(v.cleanup).padStart(7)+String(v.exit).padStart(8)+String(v.next).padStart(14);
  const {combined:c,gate:g}=r;
  return [
    'Recorded '+r.target+' · QEMU · virtual I²C',
    r.boots.length+' boot logs · '+r.rows.toLocaleString('en-US')+' rows · '+r.matchingBinaries+'/45 repeat binaries match',
    'Boot '+prefix(r.boots[3].token)+' · 2 CPUs · serial block SHA-256 '+prefix(c.guest.serial),
    'Failed close (EBADF)      Cleanup    Exit    Probe read',
    row('LCD · library only',r.lcd[0]),row('LCD · caller fixed',r.lcd[1]),
    row('SHT3x · revised',r.history[3]),
    'SHT3x source '+prefix(c.sensor)+' · QNX binary '+prefix(r.history[3].binary),
    'BLOCK   Host '+g.host.result.passed+'/7 · QNX archive '+g.host.archived+'/7 · SHT3x missing',
    'PASS    QNX '+g.guest.result.passed+'/7 · '+c.guest.observations+' rows match host · '+c.guest.controls+' LCD controls',
    'REJECT  Failure limit 3 → 4 · same QNX result is stale',
    'REJECT  Altered LCD exit · even with a new checksum',
    'Offline verification · machine and operator unauthenticated'
  ].join('\n');
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{
    const args=process.argv.slice(2);
    check(!args.length||(args.length===1&&args[0]==='--json'),'Use node tools/guest-proof/check.mjs [--json]');
    const result=await verify();
    console.log(args.length?JSON.stringify(result,null,2):describe(result));
  }catch(error){
    console.error(error.code?'Could not read or reconstruct the guest evidence.':error.message);
    process.exitCode=2;
  }
}

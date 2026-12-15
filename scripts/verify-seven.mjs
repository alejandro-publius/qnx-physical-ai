// Read an existing check-sensor-stack run. Never compile or execute a returned
// checkout. A staged image, a previous sensor capture and a new boot are separate.
import {lstatSync,readFileSync,realpathSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {gunzipSync} from 'node:zlib';
import {here,modules,data} from '../climate/check.mjs';
import {recording} from '../climate/guest.mjs';
import {suite,checkReceipt,ensure} from '../climate/model.mjs';
import {inspectScan} from '../climate/scan.mjs';
import {sha} from '../twins/bench/i2c/matrix.mjs';
import {fingerprint} from '../twins/bench/i2c/selection/plan.mjs';
import {withRevision} from '../twins/bench/i2c/recovery/apps.mjs';
import {checkoutModel,readSource} from '../twins/bench/i2c/checkout/suite.mjs';
import {inspectCheckout} from '../twins/bench/i2c/checkout/judge.mjs';
import {validateStage,seal,collect} from '../twins/bench/i2c/checkout/native.mjs';

function runFiles(root){
  function entry(name){
    const path=join(root,name),stat=lstatSync(path,{throwIfNoEntry:false});
    if(stat)ensure(!stat.isSymbolicLink()&&realpathSync(path)===path,'Unexpected link at '+name);
    return stat;
  }
  function read(name,limit=32768){
    const stat=entry(name);
    ensure(stat?.isFile()&&stat.size<=limit,'Missing or oversized '+name);
    return readFileSync(join(root,name));
  }
  return {entry,read,json:name=>JSON.parse(read(name).toString('utf8'))};
}

// Reconstruct the exact intended inputs from the pinned library and clients.
// A different passing checkout, even one with its own valid report, is insufficient.
function expectedSource(){
  return withRevision(63,(_,src)=>fingerprint({
    ...src,'program7.c':readFileSync(join(here,'bounded.c'),'utf8')
  }));
}

async function checkSensor(files,platform){
  const {report,serial}=recording(),model=modules(),fixture=suite(data());
  const ref=report.clients.find(c=>c.name==='bounded');
  const outputs=Object.fromEntries(report.clients.map(c=>[c.name,{digest:c.digest,stats:c.stats}]));
  const host=checkReceipt(model,files.json('host.json'),report.inputs,outputs);
  ensure(host===platform.replace(/ x64$/,' x86_64'),'Sensor and stack host platforms differ.');
  const compressed=files.read('repair.json.gz',2400000);
  const scan=await inspectScan(model,JSON.parse(gunzipSync(compressed,{maxOutputLength:2400000})),fixture,sha);
  ensure(scan.source===ref.source&&scan.platform===host&&scan.digest===ref.digest&&!scan.failures.length,
    'Sensor scan differs from the recorded repair.');
  return {cases:fixture.rows.length,source:ref.source,serial,inputs:report.inputs};
}

export async function verifySeven(run){
  const root=realpathSync(run),files=runFiles(root),model=checkoutModel();
  const stack=await inspectCheckout(files.json('stack.json'),model,sha);
  ensure(!stack.guest&&stack.passed===model.apps.length,'Expected a passing host checkout.');
  ensure(files.entry('samples')?.isDirectory()&&fingerprint(readSource(join(root,'samples')))===stack.source&&
    stack.source===expectedSource(),'Host result and exact seven-program repair must match.');
  const sensor=await checkSensor(files,stack.label);
  const result={phase:'host',source:stack.source,host:stack.label,passed:stack.passed,
    archived:stack.known,unmatched:stack.apps.filter(a=>!a.ref).map(a=>a.name),sensor,guest:null};
  if(!files.entry('seven-target'))return result;

  // The separately staged portable sensor test is not part of the restart boot.
  for(const name of ['adapter.c','shim/rpi_i2c.h','bounded.c','original.c','pr4.c','build-qnx.sh','run-target.sh','CMakeLists.txt'])
    ensure(files.read('sensor-target/'+name).equals(readFileSync(join(here,name))),'Different staged sensor file '+name);
  ensure(sha(files.read('sensor-target/cases.in',2000000))===sensor.inputs,'Staged sensor inputs changed.');
  const target=join(root,'seven-target'),job=runFiles(target);
  ensure(job.entry('src')?.isDirectory(),'Missing seven-program stage.');
  const plan=validateStage(target,model);
  ensure(plan.data.files.every((digest,i)=>digest===stack.files[i]),'Guest source differs from host.');
  result.phase='staged';
  const saved=job.entry('result.json'),log=job.entry('console.log');
  if(!saved&&!log&&!job.entry('build.sha256'))return result;
  job.read('build.sha256',1800);
  if(!saved&&!log){
    await seal(target,model);
    result.phase='built';
    return result;
  }
  const consoleText=job.read('console.log',1048576).toString('utf8');
  if(!saved&&!consoleText.includes('HUB-END '+plan.data.token)){
    await seal(target,model);
    result.phase='incomplete';
    return result;
  }
  // collect re-reads the build list and original boot log, checks both LCD
  // controls, boot identity and every row. A saved JSON alone cannot qualify.
  const packet=await collect(target,model);
  const boot=await inspectCheckout(packet,model,sha);
  ensure(boot.guest&&boot.source===stack.source&&boot.passed===stack.passed&&boot.apps.every((app,i)=>
    app.results.every((r,j)=>r.raw===stack.apps[i].results[j].raw)),'Guest outcomes differ from the passing host run.');
  if(!saved){result.phase='uncollected';return result}
  ensure(JSON.stringify(job.json('result.json'))===JSON.stringify(packet),'Saved guest result differs from the raw boot.');
  result.phase='verified';
  result.guest={target:boot.label,passed:boot.passed,observations:boot.apps.length*2,
    controls:model.controls.length,serial:sha(packet.data.serial),build:sha(packet.data.build),digest:packet.digest};
  return result;
}

export function describeSeven(r){
  const lines=[
    'Source '+r.source+' · '+r.host+' · '+r.passed+'/7 host checks',
    r.archived+'/7 match archived QNX builds'+(r.unmatched.length?' · unmatched '+r.unmatched.join(', '):''),
    'Separate sensor recording · '+r.sensor.cases+' repaired outputs match the host scan.'
  ];
  const note={host:'Host only.',staged:'Inputs staged. No QNX build manifest.',
    built:'Build manifest checked. No serial log.',incomplete:'Incomplete boot. No matching end marker.',
    uncollected:'Boot data present. No collected result.json.'};
  if(!r.guest)lines.push(note[r.phase]+' Combined QNX run pending.');
  else lines.push(r.guest.target+' · '+r.guest.passed+'/7 verified · '+r.guest.observations+
    ' observations and '+r.guest.controls+' control rows agree.','Serial SHA-256 '+r.guest.serial);
  lines.push('Checks file consistency. The machine and operator are not authenticated.');
  return lines.join('\n');
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{
    const [folder,format,...rest]=process.argv.slice(2);
    ensure(folder&&(!format||format==='--json')&&!rest.length,'Use node scripts/verify-seven.mjs RUN_DIR [--json]');
    const result=await verifySeven(folder);
    console.log(format?JSON.stringify(result,null,2):describeSeven(result));
    if(!result.guest)process.exitCode=1;
  }catch(error){console.error(error.message);process.exitCode=2}
}

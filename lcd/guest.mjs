import {randomBytes} from 'node:crypto';
import {existsSync,mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {commit,read,sha,strategies,source,demand} from './source.mjs';
import {contract} from './run.mjs';
import {lcdJob,caseMaterial,caseOrder,caseScript} from './check.mjs';
export const kernel='2026/10/30-09:10:05EDT';
export const compiler='qcc -Vgcc_ntox86_64 GCC 12.2.0';
export const positions=[1,2,3,4,5,6,37,43,44,45,46,47,48,49,144,145,152,3897,7790,7794];
export function cases(cpu){
  demand(cpu===2||cpu===4,'Use 2 or 4 virtual CPUs.');
  const slots=cpu===2?positions:[...positions,7,42,50,117,246,2650,7001,7788];
  const order=[];
  for(const [at,close] of [[0,0],...slots.map(x=>[x,0]),[0,1],[44,1],[7794,1]]){
    for(const policy of strategies)order.push([policy,at,close]);
  }
  return cpu===4?order.reverse():order;
}
export function plan(token,cpu){
  demand(/^[a-f0-9]{32}$/.test(token),'Expected a 128-bit boot ID.');
  const order=cases(cpu);
  const files={};
  for(const f of ['guest.c','service.c','env.c','image.sh'])files[f]=read(f);
  const cc='qcc -Vgcc_ntox86_64 -D_QNX_SOURCE -std=c11 -O2 -Wall -Werror=return-type ';
  const build=['set -eu','mkdir -p bin',cc+'service.c -o bin/hub-case-bus',cc+'env.c -o bin/hub-case-env'];
  const header=read('sources/rpi_i2c.h');
  demand(sha(header)==='d58e077b553f187ba939f71a65037a321a5703500bf91beeaffcef2b04be5cc6','Header changed.');
  files['public/rpi_i2c.h']=header;
  for(const policy of strategies){
    const {program,library}=source(policy);
    files[policy+'/program.c']=program;
    files['rpi_i2c.c']=library;
    build.push(cc+'-Ipublic -I'+policy+' guest.c -o bin/hub-case-'+policy);
  }
  files['build.sh']=build.join('\n')+'\n';
  const start=['echo "HUB-START @ID@ @PLAN@"','echo "$(uname -s) $(uname -r) $(uname -p)"','echo "KERNEL $(uname -v)"',
    '/system/bin/hub-case-env || exit 7',
    'take() {','  val=$("/system/bin/hub-case-$1" "$2" "$3" 2>&1 >/dev/null)','  rc=$?','  echo "$1 $2 $3 $val $rc"',
    '  if [ "$rc" -gt 1 ]; then exit 3; fi','}', ...order.map(t=>'take '+t.join(' ')),'echo "HUB-END @ID@"',''].join('\n');
  const manifest=()=>Object.keys(files).sort().map(f=>sha(files[f])+'  src/'+f+'\n').join('');
  const digest=sha(JSON.stringify([commit,kernel,compiler,cpu,manifest(),start]));
  files['observe.sh']=start.replaceAll('@ID@',token).replace('@PLAN@',digest);
  return {files,manifest:manifest(),digest,token,order,cpu};
}
const get=(root,f)=>readFileSync(join(root,f),'utf8');
export function requestedPlan(job,cpu){
  demand(job && JSON.stringify(job)===JSON.stringify(lcdJob(contract(),job.at,job.id)),'Use the matching downloaded case.');
  const p=plan(job.id,cpu);
  p.digest=sha(caseMaterial(p.digest,job));
  p.files['observe.sh']=caseScript(p.files['observe.sh'],job,p.digest);
  p.order=caseOrder(job);
  p.manifest=Object.keys(p.files).sort().map(n=>sha(p.files[n])+'  src/'+n+'\n').join('');
  return p;
}
export function staged(out){
  const cpu=Number(get(out,'cpus').trim()),token=get(out,'boot-id').trim();
  const p=existsSync(join(out,'case.json'))?requestedPlan(JSON.parse(get(out,'case.json')),cpu):plan(token,cpu);
  demand(p.token===token,'Wrong boot ID.');
  return p;
}
export function checkBuild(p,text){
  const expected=['bus','env',...strategies].map(n=>'src/bin/hub-case-'+n).concat(['src/observe.sh','output/ifs.bin','output/disk-qemu.vmdk']);
  const hashes={};
  for(const line of text.trim().split('\n')){
    const m=/^([a-f0-9]{64})  (\S+)$/.exec(line);
    demand(m && expected.includes(m[2]) && !hashes[m[2]],'Incorrect artifact list.');
    hashes[m[2]]=m[1];
  }
  demand(expected.every(k=>hashes[k]) && hashes['src/observe.sh']===sha(p.files['observe.sh']),'Missing artifacts or different observer.');
  return hashes;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [mode,out,count,kind]=process.argv.slice(2);
  if(mode==='stage'){
    demand(kind===undefined||kind==='--case','Use stage NEW_DIR 2|4 [--case].');
    const job=kind?JSON.parse(read('request.json')):null;
    if(kind)demand(job && read('change.patch')===read('sources/pair.patch')+read('sources/stop.patch'),'Downloaded patch differs.');
    const p=kind?requestedPlan(job,Number(count)):plan(randomBytes(16).toString('hex'),Number(count));
    mkdirSync(out,{mode:0o700});
    if(job)writeFileSync(join(out,'case.json'),JSON.stringify(job)+'\n');
    for(const [k,v] of Object.entries(p.files)){
      const path=join(out,'src',k);mkdirSync(dirname(path),{recursive:true});writeFileSync(path,v);
    }
    writeFileSync(join(out,'boot-id'),p.token+'\n');
    writeFileSync(join(out,'cpus'),p.cpu+'\n');
    writeFileSync(join(out,'inputs.sha256'),p.manifest);
    console.log(p.order.length+' runs staged. '+p.cpu+' vCPU.');
  }else if(mode==='seal'){
    const p=staged(out);
    demand(p.manifest===get(out,'inputs.sha256'),'Wrong input list.');
    for(const [k,v] of Object.entries(p.files))demand(get(out,'src/'+k)===v,'Source changed at '+k);
    checkBuild(p,get(out,'build.sha256'));console.log('5 executables and both guest artifacts registered.');
  }else throw Error('Use stage DIR 2|4 or seal DIR.');
}

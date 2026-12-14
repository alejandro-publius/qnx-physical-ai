import {randomBytes} from 'node:crypto';
import {mkdirSync,readFileSync,lstatSync,readdirSync} from 'node:fs';
import {join,relative,resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {home,sha,samples} from '../matrix.mjs';
import {rec,withRevision} from '../recovery/apps.mjs';
import {prepare} from '../recovery/stage.mjs';
import {keys} from '../selection/plan.mjs';
import {appFiles,put,checkoutModel,wrap,common} from './suite.mjs';
import {planHeader,observer,requireCheck,inspectCheckout,validateBuild} from './judge.mjs';

function assemble(src,model,token){
  requireCheck(typeof token==='string' && /^[a-f0-9]{32}$/.test(token),'Invalid run ID.');
  const data={...common(src,model),kind:'qnx',token};
  const id=sha(planHeader(model,data.files,token));
  const fixture=prepare(token).files;
  const files={'env.c':rec('env.c'),'application.c':rec('application.c'),'observe.sh':observer(token,id)};
  for(const k of ['bus.c','image.sh','probe.c'])files[k]=fixture[k];
  const cc='qcc -Vgcc_ntox86_64 -D_QNX_SOURCE -std=c11 -O2 -Wall ';
  const build=['set -eu','mkdir -p bin',cc+'bus.c -o bin/hub-case-bus',cc+'env.c -o bin/hub-case-env'];
  function add(n,sample,source){
    for(const [out,k] of Object.entries(appFiles(sample)))files['app'+n+'/'+out]=source[k];
    build.push(cc+'-DCLIENT='+sample.id+' -Iapp'+n+' -Iapp'+n+'/public application.c -o bin/hub-case'+n);
  }
  // A reproduced bad control prevents an always-successful virtual service
  // from certifying every candidate. All seven other clients come from src.
  [33,63].forEach((mask,i)=>withRevision(mask,(_,source)=>add(i,samples.find(s=>s.id===2),source)));
  samples.forEach((s,i)=>add(i+2,s,src));
  files['build.sh']=build.join('\n')+'\n';
  const manifest=Object.keys(files).sort().map(k=>sha(files[k])+'  src/'+k+'\n').join('');
  return {files,manifest,data};
}
export function stage(src,out,model=checkoutModel()){
  const job=assemble(src,model,randomBytes(16).toString('hex'));
  mkdirSync(out,{mode:0o700});
  for(const [name,body] of Object.entries(job.files))put(out,'src/'+name,body);
  put(out,'boot-id',job.data.token+'\n');put(out,'cpus','2\n');
  put(out,'inputs.sha256',job.manifest);
  put(out,'checkout.json',JSON.stringify(job.data)+'\n');
  return job;
}
export function validateStage(out,model=checkoutModel()){
  const get=name=>{
    const path=join(out,name),s=lstatSync(path);
    requireCheck(s.isFile()&&s.size<=262144,'Unexpected staged input '+name);
    return readFileSync(path,'utf8');
  };
  const src={};
  samples.forEach((s,i)=>{
    for(const [out,k] of Object.entries(appFiles(s)))src[k]=get('src/app'+(i+2)+'/'+out);
  });
  requireCheck(Object.keys(src).length===keys.length,'Missing application files.');
  const plan=assemble(src,model,get('boot-id').trim());
  requireCheck(get('cpus')==='2\n' && get('checkout.json')===JSON.stringify(plan.data)+'\n' &&
    get('inputs.sha256')===plan.manifest,'The checkout request changed.');
  const expected=new Set(Object.keys(plan.files));
  function walk(folder=''){
    for(const e of readdirSync(join(out,'src',folder),{withFileTypes:true})){
      const name=folder+e.name;
      if(e.isDirectory())walk(name+'/');
      else requireCheck(e.isFile() && expected.delete(name) && get('src/'+name)===plan.files[name],
        'Unexpected or changed guest input '+name);
    }
  }
  walk();
  requireCheck(expected.size===0,'The staged files are incomplete.');
  return plan;
}
export async function seal(out,model=checkoutModel()){
  const plan=validateStage(out,model);
  const build=readFileSync(join(out,'build.sha256'),'utf8');
  await validateBuild(build,plan.files['observe.sh'],sha);
  return {...plan.data,build};
}
export async function collect(out,model=checkoutModel()){
  const data=await seal(out,model);
  const path=join(out,'console.log');
  requireCheck(lstatSync(path).size<=1048576,'Choose a single boot log under 1 MiB.');
  const lines=readFileSync(path,'utf8').replaceAll('\r','').split('\n');
  const marks=lines.flatMap((s,i)=>/^HUB-(START|END)\b/.test(s)?[i]:[]);
  requireCheck(marks.length===2,'Expected one complete serial recording.');
  const packet=wrap({...data,serial:lines.slice(marks[0],marks[1]+1).join('\n')});
  await inspectCheckout(packet,model,sha);
  return packet;
}
export function boot(out){
  validateStage(out);
  const platform={darwin:'mac',linux:'linux'}[process.platform];
  requireCheck(platform,'Use the configured Mac or Linux runner.');
  execFileSync('bash',[join(home,'recovery',platform+'-guest.sh'),relative(home,resolve(out))],
    {stdio:'inherit',timeout:610000});
}

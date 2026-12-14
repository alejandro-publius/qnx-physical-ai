import {execFileSync,spawnSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,lstatSync,readFileSync,realpathSync,writeFileSync,rmSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {samples,sha,read} from '../matrix.mjs';
import {file,keys} from '../selection/plan.mjs';
import {withRevision,rec} from '../recovery/apps.mjs';
import {identity} from '../recovery/binding.mjs';
import {requireCheck,inspectRow} from './judge.mjs';

export const own=n=>read('checkout/'+n);
export const paths=keys.map(file);
export function appFiles(sample){
  return {'program.c':sample.file,'public/rpi_i2c.h':'rpi_i2c.h','rpi_i2c.c':'upstream.c',
    ...(sample.id===8?{'pca9685.c':'pca9685.c','pca9685.h':'pca9685.h'}:{})};
}
export function fileHashes(src){return keys.map(k=>sha(src[k]))}
export function readSource(root){
  const base=realpathSync(root),src={};
  for(const k of keys){
    const p=join(base,file(k)),s=lstatSync(p);
    requireCheck(realpathSync(p)===p && s.isFile()&&s.size>0&&s.size<=262144,'Expected a local regular file up to 256 KiB at '+file(k));
    const data=readFileSync(p);
    src[k]=data.toString('utf8');
    requireCheck(!src[k].includes('\0') && Buffer.from(src[k]).equals(data),'Expected UTF-8 source at '+file(k));
  }
  return src;
}
export function put(root,name,data){
  const p=join(root,name);
  mkdirSync(dirname(p),{recursive:true,mode:0o700});
  writeFileSync(p,data,{flag:'wx',mode:0o600});
}
export function seed(kind,out){
  const mask=new Map([['original',0],['library',33],['fixed',63]]).get(kind);
  requireCheck(mask!==undefined,'Choose original, library or fixed.');
  withRevision(mask,(_,src)=>{
    mkdirSync(out,{mode:0o700});
    for(const k of keys)put(out,file(k),src[k]);
    put(out,'LICENSE',read('Apache-2.0.txt'));
    put(out,'NOTICE.md',own('NOTICE.md'));
  });
}

const utilities=['host.c','suite.mjs','judge.mjs','native.mjs'];
export function checkoutModel(){
  const hashes=JSON.parse(rec('records.json'));
  for(const name of ['apps-inputs.sha256','apps-build.sha256','apps.txt','focused.txt']){
    requireCheck(hashes[name]===sha(rec(name)),'Changed QNX evidence at '+name);
  }
  const parse=name=>Object.fromEntries(rec(name).trimEnd().split('\n').map(line=>line.split('  ').reverse()));
  const inputs=parse('apps-inputs.sha256'),build=parse('apps-build.sha256');
  for(const f of ['probe.c','application.c'])requireCheck(sha(rec(f))===inputs['src/'+f],'Guest fixture changed.');
  const basis=sha(JSON.stringify([identity,hashes,paths,utilities.map(k=>sha(own(k))),sha(rec('env.c')),sha(rec('stage.mjs')),sha(read('selection/bus.c'))]));
  const apps=samples.map((s,i)=>({id:s.id,name:s.name,calls:[1,9,2,7794,2,4,9][i],
    deps:Object.values(appFiles(s)).map(k=>keys.indexOf(k))}));
  const reference=[];
  const lines=rec('focused.txt').trimEnd().split('\n').slice(2,-1);
  requireCheck(lines.length===88,'Incomplete reference.');
  const lookup=new Map();
  for(let i=0;i<lines.length;i+=2){
    const [,bin,,flag,id]=lines[i].split(' ');
    const sample=samples.find(s=>s.id===Number(id));
    requireCheck(sample && flag==='APP' && +bin===i/2,'Unexpected recorded client.');
    const app=apps.find(a=>a.id===sample.id);
    const parts=Object.keys(appFiles(sample)).map(k=>inputs['src/app'+bin+'/'+k]);
    const binary=build['src/bin/hub-case'+bin];
    requireCheck([...parts,binary].every(x=>/^[0-9a-f]{64}$/.test(x)),'Missing recorded input.');
    const rows=[0,1].map(f=>{
      const [,b,cond,...raw]=lines[i+f].split(' ');
      requireCheck(b===bin&&cond===String(f),'Unexpected recording order.');
      return inspectRow(raw.join(' '),app,f).raw;
    });
    const key=JSON.stringify([sample.id,...parts]);
    requireCheck(!lookup.has(key),'Duplicate reference build.');
    const entry={id:sample.id,bin:Number(bin),inputs:parts,rows,binary};
    reference.push(entry);lookup.set(key,entry);
  }
  const full=rec('apps.txt').trimEnd().split('\n').slice(2,-1);
  requireCheck(full.length===896,'Incomplete sweep.');
  full.forEach((line,i)=>{
    const [mask,bin,cond,...raw]=line.split(' '),r=reference[+bin];
    requireCheck(+mask===Math.floor(i/14) && r?.id===apps[Math.floor(i/2)%7].id && +cond===i%2 &&
      r.rows[i%2]===raw.join(' '),'Source-equivalent guest observations disagree.');
  });
  const controls=[33,63].flatMap(mask=>full.slice(mask*14+6,mask*14+8).map(s=>s.split(' ').slice(3).join(' ')));
  return {basis,apps,paths,reference,controls,target:identity.target,kernel:identity.kernel,compiler:identity.compiler};
}
export function wrap(data){return {data,digest:sha(JSON.stringify(data))}}
export function common(src,model){return {schema:'hub.checkout/1',basis:model.basis,files:fileHashes(src)}}

// Use the same application body in both environments. Host transfers return fixture
// data, but the real sample's open, close, mutex and error handling are exercised.
export function host(src,model=checkoutModel()){
  const lib=src['upstream.c'],start=lib.indexOf('#define I2C_FILENAME_FORMAT'),end=lib.indexOf('int smbus_read_byte_data');
  const cleanup=lib.match(/int smbus_cleanup\(unsigned bus_number\)\s*\{[^]*?\n\}/g);
  const defs=src['rpi_i2c.h'].match(/^#define I2C_(?:SUCCESS|ERROR_[A-Z_]+) -?\d+$/gm);
  const body=rec('application.c'),cut=body.indexOf('static int stop_first');
  requireCheck(start>=0&&end>start&&cleanup?.length===1&&defs?.length===5&&cut>0,
    'The host adapter expects the QNX sample helper layout and five public status codes.');
  const helper=lib.slice(start,end)+cleanup[0]+'\n';
  const mutex='static pthread_mutex_t smbus_fd_mutex;';
  const root=mkdtempSync(join(tmpdir(),'hub-checkout-'));
  const env={PATH:process.env.PATH,TMPDIR:root,LC_ALL:'C'};
  try {
    const rows=[];
    put(root,'helpers.inc',helper.replace(mutex,'static pthread_mutex_t smbus_fd_mutex = PTHREAD_MUTEX_INITIALIZER;'));
    put(root,'rpi_i2c.h','#pragma once\n'+defs.join('\n')+'\n');
    put(root,'sys/neutrino.h','/* Simulated transfers on the host. */\n');
    put(root,'application.inc',body.slice(cut));
    put(root,'host.c',own('host.c'));
    for(const k of ['pca9685.c','pca9685.h'])put(root,k,src[k]);
    for(const s of samples){
      writeFileSync(join(root,'program.c'),src[s.file]);
      execFileSync('cc',['-std=c11','-O2','-pthread','-Wall','-Werror=return-type','-DCLIENT='+s.id,'-I.','host.c','-o','client'],
        {cwd:root,env,timeout:20000,stdio:'pipe'});
      for(const f of [0,1]){
        const run=spawnSync('./client',[String(f)],{cwd:root,env,timeout:5000,maxBuffer:128*1024,encoding:'utf8'});
        requireCheck(!run.error && !run.signal && [0,1].includes(run.status) && /^APP [0-9 -]+\n$/.test(run.stderr),
          s.name+' did not return a complete observation. Check its API, timing loop and cleanup call.');
        rows.push(run.stderr.trimEnd()+' '+run.status);
      }
    }
    return wrap({...common(src,model),kind:'host',platform:process.platform+' '+process.arch,rows});
  }finally{rmSync(root,{recursive:true,force:true})}
}

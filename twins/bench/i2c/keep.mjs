// Run only on a trusted local checkout. No network, checkout edits or package install.
import {execFileSync,spawnSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {read,inputs,sha,pins,samples,patches} from './matrix.mjs';
import {reviewReturn} from './review-return.mjs';
import {recordedGuest} from './recording.mjs';

const files=Object.keys(pins).filter(k=>k!=='upstream.c').sort();
const name=k=>pins[k].raw.split('/').slice(3).join('/');
const write=(path,s)=>{mkdirSync(dirname(path),{recursive:true});writeFileSync(path,s)};
const options={encoding:'utf8',timeout:15000,maxBuffer:256*1024};
function scratch(fn) {
  const dir=mkdtempSync(join(tmpdir(),'hub-keep-'));
  try{return fn(dir)}finally{rmSync(dir,{recursive:true,force:true})}
}
export const contract=()=>sha(JSON.stringify([inputs().digest,sha(read('keep.mjs')),sha(read('review-return.mjs'))]));
export function measure(tree) {
  const contents=files.map(k=>[k,readFileSync(join(tree,name(k)),'utf8')]);
  const src=Object.fromEntries(contents);
  const source=sha(JSON.stringify(contents.map(([key,data])=>[name(key),sha(data)])));
  const lib=src['pr3.c'], beg=lib.indexOf('#define I2C_FILENAME_FORMAT'), end=lib.indexOf('int smbus_read_byte_data');
  const cleanup=lib.match(/int smbus_cleanup\(unsigned bus_number\)\n\{[^]*?\n\}/g);
  const defs=src['rpi_i2c.h'].match(/^#define I2C_(?:SUCCESS|ERROR_[A-Z_]+) -?\d+$/gm);
  if(beg<0 || end<=beg || cleanup?.length!==1 || defs?.length!==5 ||
     !defs.includes('#define I2C_ERROR_CLEANING_UP -4') || !defs.includes('#define I2C_SUCCESS 0'))
    throw Error('Unsupported sample layout or public return codes.');
  return scratch(dir=>{
    const put=(part,data)=>write(join(dir,part),data);
    put('helpers.inc',lib.slice(beg,end)+cleanup[0]+'\n');
    put('rpi_i2c.h','#pragma once\n'+defs.join('\n')+'\n');
    put('sys/neutrino.h','/* Host test double. */\n');
    put('bench.c',read('bench.c'));
    for(const k of ['pca9685.c','pca9685.h'])put(k,src[k]);
    const observations=[];
    for(const {id,file} of samples) {
      put('program.c',src[file]);
      execFileSync('cc',['-std=c11','-O2','-Wall','-DCLIENT='+id,'-I.','bench.c','-o','sample'],{...options,cwd:dir});
      for(const mode of ['mock','os'])for(const fault of [0,1]) {
        const r=spawnSync('./sample',[String(fault),mode==='os'?'1':'0'],{...options,cwd:dir,timeout:4000});
        const m=/^OBS (\d+) (\d+) ([01]) (-?\d+) (\d+)\n$/.exec(r.stderr??'');
        if(r.error || r.signal || !m || r.status!==Number(m[5])) throw Error('No valid process result for '+file);
        observations.push([id,mode,fault,...m.slice(1).map(Number)]);
      }
    }
    return {source,observations};
  });
}

export function rehearsal() {
  return scratch(dir=>{
    const tree=join(dir,'samples'),{sources}=inputs();
    for(const file of files)write(join(tree,name(file)),sources[file]);
    const apply=p=>execFileSync('git',['apply','--whitespace=nowarn','-'],
      {...options,input:read(p),cwd:tree,env:{PATH:process.env.PATH,GIT_CEILING_DIRECTORIES:dir}});
    apply(patches[0]);apply(patches[1]);
    const direct=measure(tree);
    apply(patches[2]);
    const fixed=measure(tree);
    // One new local change drops the exit status but retains the checked call.
    const app=join(tree,name('servo.c')), before=readFileSync(app,'utf8');
    const after=before.replace('return pwm_driver_pca9685_destroy_checked(&driver) != EOK;',
      '(void)pwm_driver_pca9685_destroy_checked(&driver);\n  return 0;');
    if(before===after)throw Error('Expected wrapper call changed.');
    write(app,after);
    return [direct,fixed,measure(tree)];
  });
}
export function runGuard(tree) {
  const reference=recordedGuest();
  const packet={format:'hub-i2c/1',target:process.platform+' '+process.arch,kind:tree?'checkout':'rehearsal',
    contract:contract(),runs:tree?[measure(tree)]:rehearsal()};
  const results=reviewReturn(packet,contract());
  if(!tree){
    for(const [i,v] of ['direct','checked'].entries()){
      const baseline=reference.rows.filter(r=>r.variant===v).map(r=>
        [r.id,r.mode,+(r.close==='failed'),r.calls,1,+(r.close==='failed'),r.cleanup,r.exit]);
      if(JSON.stringify(baseline)!==JSON.stringify(packet.runs[i].observations))
        throw Error('Fresh host result differs from guest for '+v);
    }
    if(results.map(r=>r.reported).join()!=='12,14,12'||results.some(r=>r.clean!==14)||
       results[2].misses.some(row=>row.id!==8||row.exit!==0||row.cleanup!==-4))
      throw Error('The expected regression was not reproduced.');
  }
  return {packet,results};
}

if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url))try{
  const args=process.argv.slice(2),demo=args[0]==='--demo';
  if((!demo && args[0]!=='--check')||args.length!==(demo?1:2))
    throw Error('Use node keep.mjs --demo or node keep.mjs --check PATH_TO_TRUSTED_SAMPLE_TREE');
  const {packet,results}=runGuard(demo?null:resolve(args[1]));
  for (const r of results){
    console.log(r.pass?'PASS':'FAIL',r.name,r.source.slice(0,12),'|',r.reported+'/14 failures visible |',r.clean+'/14 controls clean');
    for(const row of [...r.misses,...r.dirty])console.log(' ',samples.find(s=>s.id===row.id).name,row.mode,'cleanup',row.cleanup,'exit',row.exit);
  }
  writeFileSync('review.json',JSON.stringify(packet,null,2)+'\n',{flag:'wx'});
  console.log(demo?'Rehearsal reproduced. The check caught a later edit.':'Host check complete.');
  console.log('Open review.json in QNX Hub. Host execution only.');
  if(!demo&&!results[0].pass)process.exitCode=1;
}catch(e){console.error(e.code==='EEXIST'?'Keep review.json and run from a fresh directory.':e.message);process.exitCode=2}

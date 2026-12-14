import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {here,modules,data} from '../climate/check.mjs';
import {engine,suite,OUT,names,compareResult,checkReceipt,ensure} from '../climate/model.mjs';
import {recording} from '../climate/guest.mjs';
import {zip} from './archive.mjs';

export function sensorBundle(){
  const read=f=>readFileSync(join(here,f)),sha=b=>createHash('sha256').update(b).digest('hex');
  const model=modules(),capture=data(),run=engine(model.clients),{rows,bytes}=suite(capture);
  const results={};
  for(const name of names){
    const all=new Uint8Array(OUT*rows.length);
    rows.forEach(({input},i)=>all.set(run(name,input),i*OUT));
    const stats=compareResult(rows,all,name);
    ensure(!stats.mismatches,'Sensor client or oracle changed.');
    results[name]={digest:sha(all),stats};
  }
  const saved=['arm64','x86_64'].map(arch=>JSON.parse(read('verified/'+arch+'.json')));
  for(const [i,row] of saved.entries()){
    const platform=checkReceipt(model,row,sha(bytes),results);
    ensure(platform===['darwin arm64','darwin x86_64'][i],'Wrong host recording.');
  }
  const native=recording();
  ensure(checkReceipt(model,native.report,sha(bytes),results)==='qnx x86_64','Wrong QNX target.');
  const get=n=>readFileSync(new URL('../twins/bench/i2c/'+n,import.meta.url),'utf8');
  const full=get('recovery/pair.patch')+get('clients.patch').split('diff --git a/temp-humidity-sht3x')[0]+get('wrapper.patch')+read('complete.patch').toString();
  ensure(read('all-seven.patch').toString()===full&&get('sources/program7.c')===read('original.c').toString(),'Public sample or combined patch differs.');
  const list=['LICENSE','NOTICE.md','README.md','CMakeLists.txt','adapter.c','shim/rpi_i2c.h','check.mjs','model.mjs','replay.mjs','scan.mjs','handoff.mjs','review.mjs',
    'original.c','pr4.c','bounded.c','frames.json','extract.py','modules.json','crc.patch','complete.patch','after-pr4.patch','all-seven.patch',
    'build-qnx.sh','run-target.sh','verified/arm64.json','verified/x86_64.json','verified/qnx.json','example.json'];
  const files=Object.fromEntries(list.map(f=>[f,read(f)]));
  files.SHA256SUMS=list.slice().sort().map(f=>sha(files[f])+'  '+f+'\n').join('');
  return {model,capture,saved,native,patchHash:sha(files['complete.patch']),patch:files['complete.patch'].toString(),increment:files['after-pr4.patch'].toString(),full,kit:zip(files)};
}

import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {read,sha,source,commit,demand} from '../lcd/source.mjs';
export const local=f=>readFileSync(new URL(f,import.meta.url),'utf8');
export const keys=['stock','cleanup','deferred','stop','miss','guard','changed','shift'];
export const flags=['--target=wasm32-unknown-unknown','-O3','-std=c11','-ffreestanding','-nostdlib','-nostdinc',
  '-fno-builtin','-Wall','-Werror=return-type','-Wl,--no-entry','-Wl,--strip-all','-Wl,--export=run',
  '-Wl,--export=wire','-Wl,--initial-memory=131072','-Wl,--max-memory=131072','-I.'];
export function program(key){
  demand(keys.includes(key),'Invalid client.');
  if(key==='stock')return read('sources/lcd-1602.c');
  if(['miss','guard','changed','shift'].includes(key))return local('../contribute/examples/'+key+'.c');
  return source(key).program;
}
export function inputs(){
  const defs=read('sources/rpi_i2c.h').match(/^#define I2C_(?:SUCCESS|ERROR_[A-Z_]+) -?\d+$/gm);
  demand(defs?.length===5,'Driver header changed.');
  return {'device.c':local('device.c'),'rpi_i2c.h':defs.join('\n')+'\n',
    'stdio.h':'','stdint.h':'','string.h':'','unistd.h':''};
}
export function build(compiler){
  const files=inputs(),clients={};
  const cwd=mkdtempSync(join(tmpdir(),'hub-wasm-'));
  try{
    const options={cwd,timeout:30000,env:{PATH:process.env.PATH,LC_ALL:'C',TMPDIR:cwd}};
    const revision=execFileSync(compiler,['--version'],options).toString().split('\n')[0];
    for(const [f,s] of Object.entries(files))writeFileSync(join(cwd,f),s);
    for(const k of keys){
      const text=program(k);
      writeFileSync(join(cwd,'program.c'),text);
      execFileSync(compiler,[...flags,...k==='deferred'?['-DDEFERRED_CONTROL']:[],'device.c','-o','app.wasm'],options);
      const buf=readFileSync(join(cwd,'app.wasm'));
      checkModule(buf);
      clients[k]={source:sha(text),wasm:sha(buf),code:buf.toString('base64')};
    }
    return {format:'hub.playground/1',commit,revision,inputs:sha(JSON.stringify([flags,files])),clients};
  }finally{rmSync(cwd,{recursive:true,force:true})}
}
function checkModule(buf){
  const compiled=new WebAssembly.Module(buf);
  demand(!WebAssembly.Module.imports(compiled).length,'The device must run without imports.');
  demand(WebAssembly.Module.exports(compiled).map(x=>x.name).sort().join()==='memory,run,wire','Unexpected WebAssembly API.');
}
export function verifiedModules(){
  const model=JSON.parse(local('modules.json'));
  demand(model.format==='hub.playground/1' && model.commit===commit && model.inputs===sha(JSON.stringify([flags,inputs()])) &&
    Object.keys(model.clients).join()===keys.join(),'Rebuild the playground adapters.');
  for(const k of keys){
    const entry=model.clients[k],buf=Buffer.from(entry.code,'base64');
    demand(entry.source===sha(program(k)) && entry.wasm===sha(buf),'Rebuild the '+k+' client.');
    checkModule(buf);
  }
  return model;
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const mode=process.argv[2];
  demand(mode==='build'||mode==='check','Use build or check with WASM_CC pointing to Clang and wasm-ld on its path.');
  const model=build(process.env.WASM_CC||'clang');
  if(mode==='build')writeFileSync(new URL('modules.json',import.meta.url),JSON.stringify(model,null,2)+'\n');
  else demand(JSON.stringify(model)===JSON.stringify(verifiedModules()),'Compiler or binary bytes changed.');
  for(const [k,v] of Object.entries(model.clients))console.log(k,Buffer.from(v.code,'base64').length,v.wasm);
}

// An independent cross-build of the application-level double. Never identifies a physical device.
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {read,sha,source,strategies,demand} from './source.mjs';
import {kernel,compiler} from './guest.mjs';
import {getHost,serialBlock} from './verify.mjs';
export function bulkPlan(token){
  demand(/^[0-9a-f]{32}$/.test(token),'Wrong boot ID.');
  const header=read('sources/rpi_i2c.h').match(/^#define I2C_(?:SUCCESS|ERROR_[A-Z_]+) -?\d+$/gm);
  const files={'host.c':read('host.c'),'env.c':read('env.c'),'image.sh':read('image.sh'),
    'rpi_i2c.h':'#pragma once\n#include <stdint.h>\n'+header.join('\n')+'\n'};
  const cc='qcc -Vgcc_ntox86_64 -D_QNX_SOURCE -std=c11 -O2 -Wall -Werror=return-type ';
  const build=['set -eu','mkdir -p bin arm',cc+'env.c -o bin/hub-case-env'];
  const run=['echo "HUB-START @ID@ @PLAN@"','echo "$(uname -s) $(uname -r) $(uname -p)"','echo "KERNEL $(uname -v)"','/system/bin/hub-case-env || exit 7'];
  for(const p of strategies){
    files[p+'/program.c']=source(p).program;
    const cmd=cc+(p==='deferred'?'-DDEFERRED_CONTROL ':'')+'-I. -I'+p+' host.c -o bin/hub-case-'+p;
    build.push(cmd,cmd.replace('gcc_ntox86_64','gcc_ntoaarch64le').replace('bin/hub-','arm/hub-'),
       'file arm/hub-case-'+p+' | grep -Eq "ELF 64-bit.*(aarch64|ARM aarch64)"',
       'sha256sum arm/hub-case-'+p);
    run.push('echo "CLIENT '+p+'"','/system/bin/hub-case-'+p+' sweep || exit 9');
  }
  files['build.sh']=build.join('\n')+'\n';
  run.push('echo "HUB-END @ID@"','');
  const manifest=()=>Object.keys(files).sort().map(k=>sha(files[k])+'  src/'+k+'\n').join('');
  const digest=sha(JSON.stringify([manifest(),run,kernel,compiler,2]));
  files['observe.sh']=run.join('\n').replaceAll('@ID@',token).replace('@PLAN@',digest);
  return {token,files,manifest:manifest(),digest};
}
export function bulkBuild(p,text){
  const expected=new Set(['src/observe.sh','output/ifs.bin','output/disk-qemu.vmdk',...['env',...strategies].map(k=>'src/bin/hub-case-'+k)]);
  for(const line of text.trim().split('\n')){
    const m=/^([0-9a-f]{64})  (\S+)$/.exec(line);
    demand(m&&expected.delete(m[2])&&(m[2]!=='src/observe.sh'||m[1]===sha(p.files['observe.sh'])),'Unknown build artifact.');
  }
  demand(!expected.size,'Incomplete build.');
}
export function compareBulk(console,p,host){
  const lines=serialBlock(console).trimEnd().split('\n');
  demand(lines.shift()==='HUB-START '+p.token+' '+p.digest && lines.pop()==='HUB-END '+p.token,'Boot ID mismatch.');
  demand(lines.shift()==='QNX 8.0.0 x86_64'&&lines.shift()==='KERNEL '+kernel&&lines.shift()==='COMPILER '+compiler&&lines.shift()==='GUEST cpus=2 parent=10','Guest differs.');
  let i=0;
  for(const name of strategies){
    demand(lines[i++]==='CLIENT '+name,'Missing group '+name);
    for(const [j,line] of host[name].log.trimEnd().split('\n').entries()){
      demand(lines[i++]===line,'Different guest result for '+name+' row '+(j+1));
    }
  }
  demand(i===lines.length && i===23397,'Expected 23,394 application rows.');
  return i-3;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [mode,out]=process.argv.slice(2),get=f=>readFileSync(join(out,f),'utf8');
  if(mode==='stage'){
    const p=bulkPlan(randomBytes(16).toString('hex'));
    mkdirSync(out,{mode:0o700});
    for(const [file,data] of Object.entries(p.files)){
      const path=join(out,'src',file);mkdirSync(dirname(path),{recursive:true});writeFileSync(path,data);
    }
    for(const [k,v] of Object.entries({'boot-id':p.token+'\n','inputs.sha256':p.manifest,cpus:'2\n',bulk:'application\n'}))writeFileSync(join(out,k),v);
  }else if(mode==='seal'||mode==='check'){
    const p=bulkPlan(get('boot-id').trim());
    demand(get('inputs.sha256')===p.manifest,'Staging list differs.');
    for(const [file,data] of Object.entries(p.files))demand(get('src/'+file)===data,'Changed '+file);
    bulkBuild(p,get('build.sha256'));
    if(mode==='check')console.log(compareBulk(get('console.log'),p,getHost())+' app-level observations match.');
  }else throw Error('Use node bulk.mjs stage DIR or node bulk.mjs check DIR.');
}

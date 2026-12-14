import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {read,sha,demand,source,strategies} from './source.mjs';
import {lcdStream,parseHost,expectedWrite,firstDifference} from './stream.mjs';

export function compiled(program,deferred,run){
  const cwd=mkdtempSync(join(tmpdir(),'lcd-host-'));
  const opt={cwd,encoding:'utf8',timeout:15000,maxBuffer:2**20};
  const header=read('sources/rpi_i2c.h').match(/^#define I2C_(?:SUCCESS|ERROR_[A-Z_]+) -?\d+$/gm);
  demand(header.length===5,'Different driver codes.');
  try{
    writeFileSync(join(cwd,'rpi_i2c.h'),'#pragma once\n#include <stdint.h>\n'+header.join('\n')+'\n');
    writeFileSync(join(cwd,'host.c'),read('host.c'));
    writeFileSync(join(cwd,'program.c'),program);
    execFileSync('cc',['-O2','-std=c11','-Wall','-Werror=return-type',...(deferred?['-DDEFERRED_CONTROL']:[]),'-I.','host.c','-o','test'],opt);
    return run(args=>execFileSync(join(cwd,'test'),args,{...opt,timeout:args[0]==='sweep'?45000:4000}).trimEnd());
  }finally{rmSync(cwd,{recursive:true,force:true})}
}
export function verifySweep(data){
  const stream=lcdStream(),rows={};
  demand(data.schema==='hub.lcd.host/1' && data.harness===sha(read('host.c')),'Host fixture changed.');
  for(const policy of strategies){
    const {program}=source(policy),rec=data[policy];
    demand(rec.source===sha(program),'Host program differs.');
    const lines=rec.log.trimEnd().split('\n');
    demand(lines.length===7798,'Wrong host coverage.');
    rows[policy]=lines.map((line,i)=>{
      const {at,end,row}=parseHost(line);
      const [index,stop]=i<2?[0,i]:i<=7795?[i-1,0]:i===7796?[44,1]:[7794,1];
      demand(at===index && end===stop,'Reordered or duplicate trial.');
      const why=firstDifference(row,expectedWrite(stream,policy,at,end));
      demand(!why,policy+' at '+at+' '+why);
      return row;
    });
  }
  return rows;
}
export function fullSweep(){
  const data={schema:'hub.lcd.host/1',harness:sha(read('host.c'))};
  for(const policy of strategies){
    const {program}=source(policy);
    data[policy]={source:sha(program),log:compiled(program,policy==='deferred',exec=>exec(['sweep']))+'\n'};
  }
  verifySweep(data);
  return data;
}

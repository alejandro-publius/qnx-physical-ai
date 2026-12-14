import {execFileSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {read,sha} from '../lcd/source.mjs';
import {lcdStream} from '../lcd/stream.mjs';
import {own} from './prepare.mjs';
import {insist} from './protocol.mjs';

function scanFiles(){
  const codes=read('sources/rpi_i2c.h').match(/^#define I2C_(?:SUCCESS|ERROR_[A-Z_]+) -?\d+$/gm);
  insist(codes?.length===5,'Driver header changed.');
  return {
    'sweep.c':own('sweep.c'),
    'rpi_i2c.h':'#pragma once\n#include <stdint.h>\n'+codes.join('\n')+'\n',
    'expected.inc':lcdStream().writes.join(',')+'\n'
  };
}
export const scanBasis=()=>sha(JSON.stringify(scanFiles()));

// One compilation per scan. The submitted text is never evaluated by Node or the viewer.
export function scan(program,at=null){
  insist(at===null || (Number.isInteger(at)&&at>=0&&at<=7794),'Invalid focused position.');
  const cwd=mkdtempSync(join(tmpdir(),'hub-scan-'));
  try{
    for(const [name,data] of Object.entries({...scanFiles(),'submitted.c':program}))
      writeFileSync(join(cwd,name),data,{flag:'wx',mode:0o600});
    const env={PATH:process.env.PATH,TMPDIR:cwd,LC_ALL:'C'};
    execFileSync('cc',['-O2','-std=c11','-Wall','-Werror=return-type','-I.','sweep.c','-o','scan'],{cwd,env,timeout:15000});
    const log=execFileSync(join(cwd,'scan'),at===null?[]:[String(at)],{
      cwd,env,encoding:'utf8',maxBuffer:2200000,timeout:at===null?180000:8500
    });
    return {format:'hub.lcd.scan/1',basis:scanBasis(),source:sha(program),host:process.platform+' '+process.arch,at,log};
  }finally{rmSync(cwd,{recursive:true,force:true})}
}

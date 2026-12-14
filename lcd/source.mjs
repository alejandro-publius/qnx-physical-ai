import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtempSync,writeFileSync,readFileSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
export const read=f=>readFileSync(join(import.meta.dirname,f),'utf8');
export const sha=b=>createHash('sha256').update(b).digest('hex');
export const commit='4d3db29046f3a732508f976bcb94970326838aba';
export const client='lcd-1602/c/src/lcd-1602.c',lib='common/rpi_i2c/rpi_i2c.c';
export const strategies=['cleanup','deferred','stop'];
export function demand(test,why){if(!test)throw Error(why)}
export function patch(policy){
  demand(strategies.includes(policy),'Select a known implementation.');
  return read('sources/pair.patch')+read('sources/'+policy+'.patch');
}
export function source(policy){
  const root=mkdtempSync(join(tmpdir(),'lcd-'));
  try{
    const app=read('sources/lcd-1602.c'),driver=read('sources/upstream.c');
    demand(sha(app)==='394430752c2a8f6d52cb41b99809d88d035d32c8b7980d99102ca85ce55a5f3e'&&
      sha(driver)==='285bb7f32fbe5aaf8d9b6f2866a33319aeb91082c06af0680c336e6280ab10f9','Source revision changed.');
    for(const [n,s] of [[client,app],[lib,driver]]){
      const path=join(root,n);mkdirSync(dirname(path),{recursive:true});writeFileSync(path,s);
    }
    execFileSync('git',['apply','--whitespace=error','-'],{cwd:root,timeout:5000,input:patch(policy),
      env:{PATH:process.env.PATH,GIT_CEILING_DIRECTORIES:dirname(root),LC_ALL:'C'}});
    const library=readFileSync(join(root,lib),'utf8');
    demand(sha(library)==='bc99d0c6e5101d54e2a43c0e2e887403e0f5f47d5de037bccfce14edc1ae7cf7','Combined library differs.');
    return {program:readFileSync(join(root,client),'utf8'),library};
  }finally{rmSync(root,{recursive:true,force:true})}
}

import {mkdtempSync,writeFileSync,readFileSync,rmSync,mkdirSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {read,inputs,pins,sha,samples} from '../matrix.mjs';

export const local=n=>read('selection/'+n);
export const names=['Library return','LCD 1602','BH1750','SHT3x','PCA9685 wrapper'];
export const bits=[1,2,4,8,16];
export const edits=[local('library.patch'), ...read('clients.patch').split(/(?=^diff --git )/m), read('wrapper.patch')];
if (edits.length!==5 || edits.some(s=>!s.startsWith('diff --git '))) throw Error('Expected five changes');
export const patchFor=n=>edits.filter((s,i)=>n & bits[i]).join('');
export const file=k=>pins[k].raw.split('/').slice(3).join('/');
export const keys=Object.keys(pins).filter(k=>k!=='pr3.c').sort((a,b)=>{
  // Same ordering as the Hub checkout reader, which calls the library pr3.c.
  const key=s=>s==='upstream.c'?'pr3.c':s;
  return key(a)<key(b)?-1:key(a)>key(b)?1:0;
});
export const fingerprint=src=>sha(JSON.stringify(keys.map(k=>[file(k),sha(src[k])])));
export function withTree(mask,fn){
  if(!Number.isInteger(mask)||mask<0||mask>31)throw Error('Invalid combination.');
  const {sources}=inputs();
  const dir=mkdtempSync(join(tmpdir(),'qnx-hub-')),cwd=join(dir,'samples');
  try{
    for(const k of keys){
      const p=join(cwd,file(k));mkdirSync(dirname(p),{recursive:true});writeFileSync(p,sources[k]);
    }
    if(mask)execFileSync('git',['apply','--whitespace=error','-'],{cwd,input:patchFor(mask),
      env:{PATH:process.env.PATH,GIT_CEILING_DIRECTORIES:dir,LC_ALL:'C'},timeout:5000,stdio:['pipe','pipe','pipe']});
    const src=Object.fromEntries(keys.map(k=>[k,readFileSync(join(cwd,file(k)),'utf8')]));
    if(sha(src['upstream.c'])!==(mask&1?'b514e9e4ea4b608fcb079acb599f811752d5fbf4e4377dfcc71f2459157e9a80':pins['upstream.c'].sha256))
      throw Error('Different library from PR #13 or its parent.');
    return fn(cwd,src,fingerprint(src));
  }finally{rmSync(dir,{recursive:true,force:true})}
}
export function trees(){
  const builds=[],identical=new Map(),sets=[];
  for(let n=0;n<32;n++)withTree(n,(_,src,digest)=>{
    const binaries=samples.map(({id,file})=>{
      const files={'rpi_i2c.c':src['upstream.c'],'public/rpi_i2c.h':src['rpi_i2c.h'],'program.c':src[file]};
      if(id===8){files['pca9685.h']=src['pca9685.h'];files['pca9685.c']=src['pca9685.c']}
      const key=sha(JSON.stringify([id,files]));
      if(!identical.has(key)){identical.set(key,builds.length);builds.push({id,files,key})}
      return identical.get(key);
    });
    sets.push({mask:n,digest,binaries});
  });
  return {builds,sets};
}

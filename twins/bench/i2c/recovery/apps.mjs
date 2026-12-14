import {execFileSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {dirname,resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {sha,read,samples} from '../matrix.mjs';
import {withTree,patchFor,file,fingerprint,keys} from '../selection/plan.mjs';
import {prepare,versions} from './stage.mjs';

export const rec=n=>read('recovery/'+n);
export function diff(mask) {
  if(!Number.isInteger(mask)||mask<0||mask>63)throw Error('Unknown app patch');
  return mask&32 ? rec(mask&1?'pair.patch':'retry.patch')+patchFor(mask&30) : patchFor(mask);
}
const revisions=versions();
export function withRevision(mask,fn) {
  const edit=diff(mask);
  return withTree(0,(dir,initial)=>{
    if(edit)execFileSync('git',['apply','--whitespace=error','-'],{cwd:dir,input:edit,timeout:5000,
      env:{PATH:process.env.PATH,GIT_CEILING_DIRECTORIES:dirname(dir),LC_ALL:'C'},stdio:['pipe','pipe','pipe']});
    const src=Object.fromEntries(keys.map(k=>[k,readFileSync(join(dir,file(k)),'utf8')]));
    const library=(mask&1 ? 2 : 0)+(mask&32 ? 1 : 0);
    if(src['upstream.c']!==revisions[library])throw Error('Unexpected upstream revision.');
    return fn(dir,src,fingerprint(src));
  });
}

export function prepareApps(token) {
  const fixture=prepare(token).files;
  const files={'image.sh':fixture['image.sh'],'bus.c':fixture['bus.c'],'probe.c':fixture['probe.c'],
    'application.c':rec('application.c')};
  const compiler='qcc -Vgcc_ntox86_64 -D_QNX_SOURCE -std=c11 -O2 -Wall ';
  const build=['set -eu','mkdir -p bin',compiler+'bus.c -o bin/hub-case-bus'];
  const sets=[],binaries=new Map();
  for(let mask=0;mask<64;mask++)withRevision(mask,(_,s,digest)=>{
    const indices=samples.map(({id,file})=>{
      const inputs={'public/rpi_i2c.h':s['rpi_i2c.h'],'rpi_i2c.c':s['upstream.c'],'program.c':s[file]};
      if(id===8)for(const f of ['pca9685.h','pca9685.c'])inputs[f]=s[f];
      const key=sha(JSON.stringify([compiler,id,inputs]));
      if(!binaries.has(key)){
        const i=binaries.size,folder='app'+i;
        binaries.set(key,i);
        for(const [name,data] of Object.entries(inputs))files[folder+'/'+name]=data;
        build.push(compiler+'-DCLIENT='+id+' -I'+folder+' -I'+folder+'/public application.c -o bin/hub-case'+i);
      }
      return binaries.get(key);
    });
    sets.push({mask,digest,indices});
  });
  files['build.sh']=build.join('\n')+'\n';
  const id=sha(JSON.stringify([sets,Object.entries(files).map(([f,v])=>[f,sha(v)])]));
  const run=['echo "HUB-START '+token+' '+id+'"','echo "$(uname -s) $(uname -r) $(uname -p)"',
    'take() {','  val=$("/system/bin/hub-case$2" "$3" 2>&1 >/dev/null)','  rc=$?',
    '  echo "$1 $2 $3 $val $rc"','  if [ "$rc" -gt 1 ]; then exit 3; fi','}'];
  for(const {mask,indices} of sets)for(const i of indices)for(const f of [0,1])run.push('take '+mask+' '+i+' '+f);
  run.push('echo "HUB-END '+token+'"');
  files['observe.sh']=run.join('\n')+'\n';
  const manifest=Object.keys(files).sort().map(k=>sha(files[k])+'  src/'+k+'\n').join('');
  return {files,token,sets,id,manifest,builds:binaries.size};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  if(process.argv.length!==3)throw Error('Supply a new directory.');
  const stage=prepareApps(randomBytes(16).toString('hex')),out=resolve(process.argv[2]);
  mkdirSync(out,{mode:0o700});
  writeFileSync(join(out,'boot-id'),stage.token+'\n');
  for(const [name,data] of Object.entries(stage.files)){
    const path=join(out,'src',name);
    mkdirSync(dirname(path),{recursive:true});writeFileSync(path,data);
  }
  writeFileSync(join(out,'inputs.sha256'),stage.manifest);
  console.log(stage.builds+' client binaries. '+stage.sets.length+' candidate revisions.');
}

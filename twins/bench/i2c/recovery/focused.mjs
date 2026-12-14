// Plan from compile inputs alone. Do not consult any recorded observations.
import {randomBytes} from 'node:crypto';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join,dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {sha} from '../matrix.mjs';
import {prepareApps} from './apps.mjs';

export function focus(full,token) {
  if(!/^[0-9a-f]{32}$/.test(token))throw Error('Invalid boot ID');
  const seen=new Set(),order=[];
  for(const {mask,indices} of full.sets)for(const bin of indices){
    if(seen.has(bin))continue;
    seen.add(bin);
    for(const mode of [0,1])order.push([mask,bin,mode]);
  }
  if(seen.size!==full.builds)throw Error('Missing client');
  const id=sha(JSON.stringify([full.id,order]));
  const files={...full.files},run=files['observe.sh'].split('\n');
  const start=run.findIndex(s=>s.startsWith('take ')),end=run.findIndex(s=>s.startsWith('echo "HUB-END '));
  if(start<1||end-start!==full.sets.length*14)throw Error('Unexpected guest layout');
  run[0]='echo "HUB-START '+token+' '+id+'"';
  run[end]='echo "HUB-END '+token+'"';
  run.splice(start,end-start,...order.map(row=>'take '+row.join(' ')));
  files['observe.sh']=run.join('\n');
  const manifest=Object.keys(files).sort().map(k=>sha(files[k])+'  src/'+k+'\n').join('');
  return {files,token,id,order,manifest,builds:full.builds};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  if(process.argv.length!==3)throw Error('Supply a new directory.');
  const token=randomBytes(16).toString('hex'),stage=focus(prepareApps(token),token),out=resolve(process.argv[2]);
  mkdirSync(out,{mode:0o700});
  writeFileSync(join(out,'boot-id'),stage.token+'\n');
  for(const [name,data] of Object.entries(stage.files)){
    const path=join(out,'src',name);
    mkdirSync(dirname(path),{recursive:true});writeFileSync(path,data);
  }
  writeFileSync(join(out,'inputs.sha256'),stage.manifest);
  console.log('Planned '+stage.order.length+' runs without reading the guest recordings.');
}

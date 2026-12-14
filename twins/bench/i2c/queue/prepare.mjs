// Distributed at the root of the portable kit. Stage a new QNX boot only.
import {randomBytes,createHash} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
if(!process.argv[2])throw Error('Choose a new destination folder');
const out=resolve(process.argv[2]),token=randomBytes(16).toString('hex');
const root=import.meta.dirname;
const read=file=>readFileSync(join(root,file),'utf8');
const digest=v=>createHash('sha256').update(v).digest('hex');
const hashes=new Map(read('SHA256SUMS').trim().split('\n').map(s=>[s.slice(66),s.slice(0,64)]));
const files={};
for(const name of ['image.sh','service.c','client.c','policy.h','rpi_i2c.c','public/rpi_i2c.h','build.sh','observe.sh']){
  const path='native/'+name,body=read(path);
  if(digest(body)!==hashes.get(path))throw Error('Kit differs at '+path);
  files[name]=name==='observe.sh'?body.replaceAll('0'.repeat(32),token):body;
}
mkdirSync(out,{mode:0o700});
writeFileSync(join(out,'boot-id'),token+'\n');
for(const [k,v] of Object.entries(files)){
  const path=join(out,'src',k);mkdirSync(dirname(path),{recursive:true});writeFileSync(path,v);
}
writeFileSync(join(out,'inputs.sha256'),Object.keys(files).sort().map(k=>digest(files[k])+'  src/'+k+'\n').join(''));
console.log('Staged QNX x86_64 inputs for job 42. Follow README.md to run in a disposable guest.');

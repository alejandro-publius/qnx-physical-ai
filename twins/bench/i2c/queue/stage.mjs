import {realpathSync} from 'node:fs';
import {writeFileSync,mkdirSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomBytes} from 'node:crypto';
import {inputs,read,sha} from '../matrix.mjs';
import {versions} from '../recovery/stage.mjs';
import {schedules} from './judge.mjs';

export function makePlan(token,key=42,reverse=false){
  if(!/^[0-9a-f]{32}$/.test(token)||!Number.isInteger(key)||key<1||key>240)throw Error('Expected boot ID and job number 1–240');
  const files={
    'image.sh':read('image.sh'),'service.c':read('queue/service.c'),'client.c':read('queue/client.c'),
    'policy.h':read('queue/policy.h'),'rpi_i2c.c':versions()[3],'public/rpi_i2c.h':inputs().sources['rpi_i2c.h']};
  const cc='qcc -Vgcc_ntox86_64 -D_QNX_SOURCE -std=c11 -O2 -Wall -I. -Ipublic ';
  files['build.sh']=['set -eu','mkdir -p bin',cc+'service.c -o bin/hub-case-queue',
    cc+'client.c -o bin/hub-case-client',''].join('\n');
  const order=schedules.flatMap((path,i)=>Array.from({length:5},(_,j)=>[(i+j)%5,path]));
  if(reverse)order.reverse();
  const program=['echo "$(uname -s) $(uname -r) $(uname -p)"',
   'take() {','  /system/bin/hub-case-client "$1" "$2" "$3" 2>&1 || exit 3','}',
   ...order.map(([policy,path])=>'take '+policy+' '+path+' '+key)].join('\n');
  const id=sha(JSON.stringify([program,Object.entries(files).map(([k,v])=>[k,sha(v)])]));
  files['observe.sh']='echo "HUB-START '+token+' '+id+'"\n'+program+'\necho "HUB-END '+token+'"\n';
  const manifest=Object.keys(files).sort().map(k=>sha(files[k])+'  src/'+k+'\n').join('');
  return {token,key,reverse,order,id,files,manifest};
}
if(process.argv[1]&&realpathSync(process.argv[1])===fileURLToPath(import.meta.url)){
  if(!process.argv[2])throw Error('Supply an empty destination path');
  const dir=resolve(process.argv[2]),plan=makePlan(randomBytes(16).toString('hex'),Number(process.argv[3]||42),process.argv[4]==='reverse');
  mkdirSync(dir,{mode:0o700});
  writeFileSync(join(dir,'boot-id'),plan.token+'\n');
  for(const [k,v] of Object.entries(plan.files)){
    const path=join(dir,'src',k);
    mkdirSync(dirname(path),{recursive:true});
    writeFileSync(path,v);
  }
  writeFileSync(join(dir,'inputs.sha256'),plan.manifest);
  console.log('Staged',plan.order.length,'runs for job',plan.key,'in',dir);
}

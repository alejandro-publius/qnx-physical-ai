import {readFileSync} from 'node:fs';
import {zip} from './archive.mjs';
import {plan,kernel,compiler} from '../lcd/guest.mjs';
import {evidence} from '../lcd/evidence.mjs';
import {contract} from '../lcd/run.mjs';
import {read,sha,source,strategies,patch} from '../lcd/source.mjs';
export function writeLab(){
  const {guests,bulk}=evidence();
  const files={};
  const paths=['LICENSE','README.md','run.mjs','verify.mjs','evidence.mjs','evidence.sha256','mac-guest.sh','linux-guest.sh',
    'bulk.mjs','stream.mjs','source.mjs','check.mjs','guest.mjs','compile.mjs','host.c','service.c','guest.c','env.c','image.sh',
    'sources/Apache-2.0.txt','sources/upstream.c','sources/rpi_i2c.h','sources/lcd-1602.c','sources/pair.patch',
    ...strategies.map(p=>'sources/'+p+'.patch'),...read('evidence.sha256').trim().split('\n').map(r=>r.split('  ')[1])];
  for(const n of paths)files[n]=readFileSync(new URL('../lcd/'+n,import.meta.url));
  files['fixed.c']=source('stop').program;
  files['deferred.c']=source('deferred').program;
  files['cleanup.c']=source('cleanup').program;
  files.SHA256SUMS=Object.keys(files).sort().map(n=>sha(files[n])+'  '+n+'\n').join('');
  // The binary member is stored uncompressed in this deterministic ZIP. Share it with the offline viewer.
  const kit=zip(files),member=files['evidence/host.json.gz'],start=kit.indexOf(member);
  if(start<0)throw Error('The host log is missing from the kit.');
  for(const g of guests)g.observer=plan(g.token,g.cpu).files['observe.sh'];
  const model={kernel,compiler,contract:contract(),source:sha(files['fixed.c']),deferred:sha(files['deferred.c']),patch:patch('stop'),
    callerPatch:read('sources/stop.patch'),guests,bulk,compressed:[start,start+member.length]};
  return {model,kit};
}

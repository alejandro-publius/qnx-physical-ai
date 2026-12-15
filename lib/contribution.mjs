import {readFileSync} from 'node:fs';
import {zip} from './archive.mjs';
import {sha,strategies} from '../lcd/source.mjs';
import {settings,examples,boots} from '../contribute/records.mjs';

// Never include a developer's working copy, reports or runner state in downloads.
export function contributionKit(){
  const files={};
  const include=path=>{files[path]=readFileSync(new URL('../'+path,import.meta.url))};
  for(const path of ['LICENSE','contribute/README.md','contribute/CMakeLists.txt','contribute/examples/shift.c','contribute/examples/cleanup.c.NOTICE.txt','contribute/gate.mjs','contribute/delta.mjs'])include(path);
  for(const f of ['scan.mjs','sweep.c','prepare.mjs','protocol.mjs','probe.c','records.mjs','review.mjs','check.mjs'])
    include('contribute/'+f);
  for(const f of ['source.mjs','guest.mjs','check.mjs','run.mjs','compile.mjs','stream.mjs','guest.c','env.c','service.c',
    'host.c','image.sh','mac-guest.sh','linux-guest.sh','evidence/qnx2-build.sha256','sources/Apache-2.0.txt',
    'sources/rpi_i2c.h','sources/lcd-1602.c','sources/upstream.c','sources/pair.patch',...strategies.map(s=>'sources/'+s+'.patch')])
    include('lcd/'+f);
  for(const f of ['README.md','device.c','build.mjs','modules.json','engine.mjs','return.mjs','model.mjs','recheck.mjs','guard.patch'])
    include('playground/'+f);
  const sources={},reports={};
  for(const k of examples){
    const path='contribute/examples/'+k+'.c';
    include(path);
    sources[k]=sha(files[path]);
    include('contribute/records/'+k+'.json.gz');
  }
  for(const k of Object.keys(boots))include('contribute/records/'+k+'.json');
  files['START.md']='# LCD checks\n\nIf you have request.json and change.patch, start with [Playground](playground/README.md) and run `node playground/recheck.mjs`.\n\n'+files['contribute/README.md'];
  files.SHA256SUMS=Object.keys(files).sort().map(n=>sha(files[n])+'  '+n+'\n').join('');
  const kit=zip(files);
  const range=file=>{
    const start=kit.indexOf(file);
    if(start<0)throw Error('Record missing from kit.');
    return [start,start+file.length];
  };
  for(const [k,path] of Object.entries(files)){
    if(k.startsWith('contribute/records/'))reports[k.split('/').pop()]=range(path);
  }
  return {kit,model:{...settings(),sources,reports,boots}};
}

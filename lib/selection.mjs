import {zip} from './archive.mjs';
import {patchFiles} from './patch.mjs';
import {contract} from '../twins/bench/i2c/keep.mjs';
import {samples,sha} from '../twins/bench/i2c/matrix.mjs';
import {names,edits,local} from '../twins/bench/i2c/selection/plan.mjs';
import {recorded} from '../twins/bench/i2c/selection/verify.mjs';

import {restartEvidence} from '../twins/bench/i2c/recovery/verify.mjs';
import {readFileSync} from 'node:fs';
import {pins} from '../twins/bench/i2c/matrix.mjs';
import {plans} from '../twins/bench/i2c/recovery/challenge.mjs';
import {smallest} from '../twins/bench/i2c/recovery/binding.mjs';
import {rec,diff} from '../twins/bench/i2c/recovery/apps.mjs';

export function selectionData(){
  const {table}=recorded();
  const files=patchFiles();
  delete files.SHA256SUMS;
  for(const name of ['selection.md','arm.sha256','build.sha256','bus.c','check.mjs','client.c','guest.txt',
    'host.json','inputs.sha256','library.patch','plan.mjs','solve.mjs','stage.mjs','sweep.mjs','verify.mjs'])
    files['selection/'+name]=local(name);
  const recovery={...restartEvidence(table),retry:rec('retry.patch'),pair:rec('pair.patch')};
  for(const name of ['README.md','apps.mjs','stage.mjs','verify.mjs','focused.mjs','probe.c','application.c',
    'pair.patch','retry.patch','review.mjs','compare.mjs','pairs.mjs','challenge.mjs','binding.mjs','env.c','executables.sha256','evidence/two.json','evidence/four.json','mac-guest.sh','linux-guest.sh','records.json',...Object.keys(recovery.hashes)])
    files['recovery/'+name]=rec(name);
  for(const f of ['README.md','NOTICE.md','CMakeLists.txt','host.c','judge.mjs','report.mjs','suite.mjs','native.mjs','check.mjs','library.json','fixed.json'])
    files['checkout/'+f]=readFileSync(new URL('../twins/bench/i2c/checkout/'+f,import.meta.url));
  const guide=readFileSync(new URL('../docs/find-a-fix.md',import.meta.url),'utf8');
  files['find-a-fix.md']=guide;
  files['START.md']='For Compare, run node recovery/pairs.mjs --audit and see [the patch comparison](recovery/README.md).\n\nFor your own checkout, open [the seven-client guide](checkout/README.md). See [source credits](checkout/NOTICE.md).\n\nFor the service exit test (hub.samples.v1), open find-a-fix.md. For the host selection kit, continue below.\n\n'+local('selection.md');
  const refs=samples.map(s=>{
    const raw=pins[s.id===8?'pca9685.c':s.file].raw;
    const [o,r,c,...path]=raw.split('/'),line=s.id===8?119:s.line;
    return {name:path.at(-1)+' L'+line,href:'https://github.com/'+[o,r,'blob',c,...path].join('/')+'#L'+line};
  });
  const patches={};
  samples.forEach((s,i)=>{const m=smallest(recovery.table,i);patches[m]=diff(m)});
  const archives=[2,4].map(cpu=>JSON.parse(rec('evidence/'+(cpu===2?'two':'four')+'.json')));
  const field={archives,reference:rec('executables.sha256'),plans:plans(recovery.table),patches,refs,guide,apps:rec('apps.txt')};
  files.SHA256SUMS=Object.keys(files).sort().map(name=>sha(files[name])+'  '+name+'\n').join('');
  return {model:{table,names,edits,contract:contract(),samples,recovery,field},kit:zip(files)};
}

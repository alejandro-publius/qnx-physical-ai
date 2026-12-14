import {readFileSync} from 'node:fs';
import {zip} from './archive.mjs';
import {read,sha} from '../twins/bench/i2c/matrix.mjs';
import {queueEvidence} from '../twins/bench/i2c/queue/verify.mjs';
import {makePlan} from '../twins/bench/i2c/queue/stage.mjs';
import {gateContract} from '../twins/bench/i2c/queue/gate.mjs';
import {queueId} from '../twins/bench/i2c/queue/check.mjs';
export function queueBundle(){
  const boots=queueEvidence(),plan=makePlan('0'.repeat(32));
  const files={LICENSE:readFileSync(new URL('../LICENSE',import.meta.url),'utf8'),'Apache-2.0.txt':read('Apache-2.0.txt')};
  for(const n of ['README.md','check.mjs','judge.mjs','host.c','choice.h','change.patch','policy.h','prepare.mjs',
    'gate.mjs','gate-model.mjs','native.txt','repeat.txt','native.sha256','repeat.sha256'])files[n]=read('queue/'+n);
  for(const [n,v] of Object.entries(plan.files))files['native/'+n]=v;
  files.SHA256SUMS=Object.keys(files).sort().map(n=>sha(files[n])+'  '+n+'\n').join('');
  const code=files['policy.h'].split('static inline void accept_job')[1].split('static inline void forget')[0];
  return {model:{boots,gate:gateContract(),source:queueId(),code:'static inline void accept_job'+code.trimEnd()},kit:zip(files)};
}

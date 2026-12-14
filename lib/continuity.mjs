import {evidence} from '../continuity/verify.mjs';
import {load,sha} from '../continuity/stage.mjs';
import {pins} from '../continuity/check.mjs';
import {zip} from './archive.mjs';
export function recoveryBundle(){
 const files={LICENSE:load('../LICENSE')};
 for(const n of ['trial.c','queue.h','candidate.h','early.h','late.h','image.sh','stage.mjs','verify.mjs','check.mjs','review.mjs',
  'native.txt','native.sha256','reverse.txt','reverse.sha256','README.md'])files[n]=load(n);
 files.SHA256SUMS=Object.keys(files).sort().map(n=>sha(files[n])+'  '+n+'\n').join('');
 const pinned=evidence().map(({rows,stats,...info})=>info);
 return {model:{pinned,logs:[files['native.txt'],files['reverse.txt']],pins:pins(),code:files['candidate.h']},kit:zip(files)};
}

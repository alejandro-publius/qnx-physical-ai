import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {pulseKit,pulsePage} from '../lib/pulse.mjs';
import {compareCapture,checksums} from '../web/pulse/evidence.mjs';
const [dir,...paths]=process.argv.slice(2);
if(!dir)throw Error('Use node scripts/pulse-review.mjs NEW_FOLDER [capture files]');
for(const path of paths){
  const data=readFileSync(path,'utf8');
  const hash=createHash('sha256').update(data).digest('hex');
  const record=Object.keys(checksums).find(k=>checksums[k]===hash);
  const proof=compareCapture(data);
  if(!record)throw Error('Unrecognized revision of capture');
  console.log('Verified upstream',record,proof);
}
const {html}=pulsePage();
const kit=pulseKit();
mkdirSync(dir);
writeFileSync(join(dir,'QNX-Pulse-Review.html'),html,{flag:'wx'});
writeFileSync(join(dir,'QNX-Pulse-Workspace.zip'),kit,{flag:'wx'});

import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { receiverPage } from '../lib/receiver.mjs';

const [dir, ...rest] = process.argv.slice(2);
if (!dir || rest.length) throw Error('Use node scripts/receiver-demo.mjs new-output-folder');
const {html,kit} = receiverPage();
mkdirSync(dir);
for (const [filename,body] of [['QNX-Hub-Receiver.html',html],['QNX-Receiver-Kit.zip',kit]]) {
  writeFileSync(join(dir,filename),body,{flag:'wx'});
  console.log(join(dir,filename));
}

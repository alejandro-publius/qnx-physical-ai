import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {archive} from '../native/verify.mjs';
import {archive as sweepArchive} from '../../../../tools/pulse-guard/target/verify.mjs';
const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
const hash=text=>createHash('sha256').update(text).digest('hex');
const c=read('src/replay.c'),host=read('evidence/host.txt'),source=hash(c);
Hub.verify(host,source,'HOST');
const boots=archive().map(({rows,...boot})=>boot);
const sweeps=sweepArchive().map(({rows,trials,observer,digest,...meta})=>meta);
const pulse=name=>read('../../../tools/pulse-guard/'+name);
const data={c,host,source,hostHash:hash(host),archive:JSON.parse(read('evidence/compare.json')),priority:read('priority/host-all.txt'),boots,bridge:read('src/bridge.c'),sweeps};
const inline=[read('src/model.js'),read('src/pairs.js'),pulse('sweep.js'),pulse('portable.js'),
  'const data='+JSON.stringify(data).replaceAll('<','\\u003c')+';',
  read('src/ui.js'),read('src/review.js'),read('src/lab.js')].join('\n');
const html=read('src/view.html').replace('<!--LAB-->',()=>read('src/review.html')+read('src/lab.html'))
  .replace('/*CSS*/',()=>['style','lab','review'].map(file=>read('src/'+file+'.css')).join('\n'))
  .replace('/*JS*/',()=>inline);
writeFileSync(new URL('../QNX-Hub-Replay.html',import.meta.url),html);

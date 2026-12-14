import {readFileSync,writeFileSync} from 'node:fs';
import {pulseLab,pulseReport} from './hub-priority.mjs';
const [source,nonce,digest,output]=process.argv.slice(2);
if(!/^[a-f0-9]{32}$/.test(nonce)||!/^[a-f0-9]{64}$/.test(digest))throw Error('Invalid run ID or manifest');
const lines=readFileSync(source,'utf8').replaceAll('\r','').split('\n');
const markers=['HUB-SERIAL-ONLY-v1','HUB-PROGRAM-'+digest,'PRIORITY-'+nonce+'-BEGIN','PRIORITY-'+nonce+'-END'];
let last=-1;
for(const m of markers){
  const n=lines.indexOf(m);
  if(n<=last||n!==lines.lastIndexOf(m))throw Error('Missing, duplicated or unordered marker '+m);
  last=n;
}
const begin=lines.indexOf(markers[2]);
if(lines.includes('PRIORITY-'+nonce+'-FAILED')||lines.slice(begin+1,begin+4).join(' ')!=='QNX 8.0.0 x86_64')throw Error('Unexpected target or failed run');
const body=lines.slice(begin+4,last).join('\n')+'\n';
if(!body.startsWith('HUBP1 QUICK QNX 8.0.0 x86_64\n'))throw Error('Not a QNX 8.0.0 x86_64 quick return');
const result=pulseReport(pulseLab()).verify(body,[]);
writeFileSync(output,body,{flag:'wx',mode:0o600});
console.log(output,result.checks,'pulse decisions matched');

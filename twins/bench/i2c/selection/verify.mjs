import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readFileSync} from 'node:fs';
import {sha,samples} from '../matrix.mjs';
import {prepare} from './stage.mjs';
import {local} from './plan.mjs';
import {choose,covered} from './solve.mjs';

const check=(ok,what)=>{if(!ok)throw Error(what)};
const hashes={
  'guest.txt':'7ff1ed14d4ed69b357032d6928df4f17313187e8331036f0b8ec6dd5cd562961',
  'host.json':'43ae549ffa914f86141caff8df19a749aa47c5cf0098d033807cf2b9efd0f14c',
  'inputs.sha256':'84c8bb4673c6738f9f35dd9536dce883c93de2628d3815a149cf95f1080182b8',
  'build.sha256':'f34bbc10d189dff562d130636a5318dc5a5528c8ea7d061a379b6c9a350a45f0',
  'arm.sha256':'271de19e8a12341d6b3b6f6fe76a079ab53895d67508f150a725af84b64cb61e'
};
export function compare(guest,host,stage) {
  const lines=guest.replaceAll('\r','').trim().split('\n');
  const header=lines.shift().split(' ');
  check(header.length===3&&header[0]==='HUB-START'&&header[2]===stage.ids&&
    header[1]===stage.token&&lines.pop()==='HUB-END '+header[1],'Unexpected QNX run.');
  check(lines.shift()==='QNX 8.0.0 x86_64'&&lines.length===448,'Missing QNX process results.');
  check(host.runs?.length===32 && /^(linux|darwin) [\w-]+$/.test(host.host),'Missing host sweep.');
  let transfers=0;
  const table=stage.sets.map(({mask,digest,binaries})=>{
    const {source,observations}=host.runs[mask];
    check(digest===source&&observations?.length===28,'Missing or mismatched host source.');
    const rows=samples.map(({id},j)=>{
      const pair=[0,1].map(f=>{
        const line=lines.shift();
        check(/^\d+ \d+ [01] ROW \d+ [1-9]\d* [1-9]\d* [01] (-4|0) [01] [01]$/.test(line),'Malformed observation');
        const [m,bin,mode,,client,calls,server,bad,status,rc,exit]=line.split(' ').map(Number);
        check(m===mask&&bin===binaries[j]&&client===id&&mode===f&&bad===f&&calls===server&&
          calls<1000000&&rc===exit,'Unexpected device or exit observation at '+line);
        for(const i of [0,1]) {
          const expected=[id,i?'os':'mock',f,calls,1,bad,status,exit];
          check(JSON.stringify(observations[j*4+i*2+f])===JSON.stringify(expected),'Host and guest differ at '+line);
        }
        transfers+=server;
        return {calls,status,exit,line};
      });
      const [ok,error]=pair;
      check(ok.calls===error.calls,'Changed transfer count');
      return {id,calls:ok.calls,normal:ok.status,clean:ok.exit,error:error.status,
        failure:error.exit,raw:pair.map(x=>x.line)};
    });
    return {mask,digest,rows};
  });
  return {table,transfers};
}
export function recorded(hostFile) {
  for(const [name,digest] of Object.entries(hashes))check(sha(local(name))===digest,'Recording changed: '+name);
  const guest=local('guest.txt'),token=guest.split(' ')[1];
  const stage={token,...prepare(token)};
  check(stage.manifest===local('inputs.sha256'),'The QNX inputs changed.');
  const arm=local('arm.sha256'),x86=local('build.sha256');
  check(arm.includes(sha(stage.files['build.sh'].replaceAll('gcc_ntox86_64','gcc_ntoaarch64le'))+'  build-arm.sh\n')&&
    x86.includes(sha(stage.files['observe.sh'])+'  src/observe.sh\n'),'Build script mismatch.');
  for(const n of ['-bus',...Array.from({length:stage.builds},(_,i)=>i)])
    check(arm.includes('  bin/hub-case'+n+'\n')&&x86.includes('  src/bin/hub-case'+n+'\n'),'Missing binary hash.');
  const host=JSON.parse(hostFile?readFileSync(hostFile,'utf8'):local('host.json'));
  return {...compare(guest,host,stage),token,host:host.host,builds:stage.builds,hashes};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const result=recorded(process.argv[2]);
  console.log('QNX 8.0.0 x86_64 | 448 application runs | '+result.transfers+' transfers acknowledged by the service.');
  console.log('Matched both close modes for '+result.host+' (896 rows). ARM64 build hashes only.');
  const masks=new Set();
  for(let wanted=1;wanted<128;wanted++)masks.add(choose(result.table,wanted).best.mask);
  console.log('127 nonempty app selections, '+masks.size+' distinct minimum patches.');
  console.log('Programs passing both cases at masks 0, 1 and 31:',...[0,1,31].map(m=>covered(result.table[m].rows).toString(2).split('1').length-1));
}

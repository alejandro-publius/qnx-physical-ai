import {realpathSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import {readFileSync,writeFileSync,mkdtempSync,rmSync,statSync} from 'node:fs';
import {reviewGate} from './gate-model.mjs';
import {schedules} from './judge.mjs';
const read=name=>readFileSync(join(import.meta.dirname,name),'utf8');
const sha=value=>createHash('sha256').update(value).digest('hex');
export function gateContract(){
  const names=['gate.mjs','gate-model.mjs','host.c','judge.mjs'];
  return {id:sha(JSON.stringify(names.map(n=>[n,sha(read(n))]))),original:sha(read('policy.h'))};
}
function run(){
  const args=process.argv.slice(2),contract=gateContract();
  if(args.length===2&&args[0]==='--verify'){
    if(statSync(args[1]).size>32768)throw Error('Unexpected report size');
    return reviewGate(JSON.parse(readFileSync(args[1],'utf8')),contract,schedules);
  }
  if(args.length>1)throw Error('Use node gate.mjs [trusted-header.h] or --verify result.json');
  // Like a unit test, this compiles and runs trusted developer code. The web
  // viewer never runs headers or accepts paths in a result.
  const source=args[0]?readFileSync(args[0],'utf8'):read('policy.h');
  if(Buffer.byteLength(source)>128*1024)throw Error('Expected a small self-contained policy header');
  const cwd=mkdtempSync(join(tmpdir(),'hub-candidate-'));
  let observed='';
  try{
    const opts={cwd,encoding:'utf8',timeout:30000,maxBuffer:1024*1024,
      env:{PATH:process.env.PATH,LC_ALL:'C',TMPDIR:cwd}};
    writeFileSync(join(cwd,'policy.h'),source);
    writeFileSync(join(cwd,'choice.h'),'#define HUB_POLICY KEEP\n');
    writeFileSync(join(cwd,'host.c'),read('host.c'));
    execFileSync('cc',['-std=c11','-O2','-Wall','-Wextra','-Werror','host.c','-o','probe'],opts);
    const lines=execFileSync(join(cwd,'probe'),schedules,opts).trimEnd().split('\n');
    if(lines.length!==3600)throw Error('Incomplete C output');
    for(const [i,line] of lines.entries()){
      const [path,key,...digits]=line.split(' ');
      if(path!==schedules[Math.floor(i/240)]||key!==String(i%240+1)||digits.length!==7||
        digits.some(v=>!/^[0-9]$/.test(v)))throw Error('Bad observation at '+i);
      observed+=digits.join('');
    }
  }finally{rmSync(cwd,{recursive:true,force:true})}
  const obj={schema:'hub-queue-gate/1',contract:contract.id,platform:process.platform,candidate:sha(source),observed};
  const verdict=reviewGate(obj,contract,schedules);
  writeFileSync('review-gate.json',JSON.stringify(obj)+'\n',{flag:'wx'});
  console.log('Header SHA-256',obj.candidate);
  console.log('Portable C · review-gate.json');
  return verdict;
}
if(process.argv[1]&&realpathSync(process.argv[1])===fileURLToPath(import.meta.url)){
  try{
    const {first,failing,dupes}=run();
    console.log((3600-failing)+'/3600 passed · '+dupes+' duplicate cases');
    if(first){
      console.log(first.reason+' at job '+first.key+', sequence '+first.path+', '+first.queued+' queued.');
      process.exitCode=1;
    }
  }catch(err){console.error(err.message);process.exitCode=2}
}

import {realpathSync} from 'node:fs';
// Usage: node check.mjs [--id 1..240] or node check.mjs --verify review.json
import {execFileSync} from 'node:child_process';
import {createHash,randomBytes} from 'node:crypto';
import {readFileSync,writeFileSync,rmSync,mkdtempSync,statSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import {schedules,queueExpected,validateQueueReturn} from './judge.mjs';

const read=name=>readFileSync(join(import.meta.dirname,name),'utf8');
const args=process.argv.slice(2);
const digest=s=>createHash('sha256').update(s).digest('hex');
const inputs=['choice.h','change.patch','host.c','policy.h','judge.mjs','check.mjs'];
export const queueId=()=>digest(JSON.stringify(inputs.map(n=>[n,digest(read(n))])));
function run(){
  const source=queueId();
  if(args.length===2&&args[0]==='--verify'){
    if(statSync(args[1]).size>32768)throw Error('Return too large');
    validateQueueReturn(JSON.parse(readFileSync(args[1],'utf8')),source);
    console.log('Confirmed expected host outcomes for the same kit. Origin is unverified.');
    return;
  }
  if(args.length&&(args.length!==2||args[0]!=='--id'))throw Error('Try --id 42 or --verify review.json');
  const key=Number(args[1]??42);
  if(!Number.isInteger(key)||key<1||key>240)throw Error('Choose an ID from 1 to 240');
  const results=[],dir=mkdtempSync(join(tmpdir(),'hub-job-'));
  try{
    const run=(command,parts)=>execFileSync(command,parts,{cwd:dir,encoding:'utf8',timeout:30000,
      maxBuffer:1024*1024,env:{PATH:process.env.PATH,TMPDIR:dir,LC_ALL:'C',GIT_CEILING_DIRECTORIES:dir}});
    for(const name of ['host.c','choice.h','change.patch','policy.h'])writeFileSync(join(dir,name),read(name));
    for(const policy of [1,3]){
      if(policy===3){
        run('git',['apply','--check','change.patch']);
        run('git',['apply','change.patch']);
      }
      run('cc',['-std=c11','-O2','-Wall','-Wextra','-Werror','host.c','-o','exercise']);
      const rows=run(join(dir,'exercise'),schedules).trimEnd().split('\n');
      if(rows.length!==schedules.length*240)throw Error('Incomplete host run');
      let repeated=0;
      const samples=schedules.map((path,p)=>{
        let values;
        for(let i=1;i<=240;i++){
          const r=queueExpected(policy,path,i);
          const want=[path,i,r.attempts.length,Number(r.ack),...r.counts].join(' ');
          const actual=rows[p*240+i-1];
          if(actual!==want)throw Error('Different behavior at job '+i+', path '+path+'. Saw '+actual);
          if(r.queued>1)repeated++;
          if(i===key)values=actual.split(' ').slice(2).map(Number);
        }
        return [path,240,...values];
      });
      console.log((policy===1?'Before':'After')+'   '+rows.length+' host cases    '+repeated+' with duplicate jobs');
      results.push({policy,samples});
    }
  }finally{rmSync(dir,{recursive:true,force:true})}
  const report={schema:'hub-queue/1',source,nonce:randomBytes(16).toString('hex'),
    platform:process.platform,key,path:'ACC',results};
  validateQueueReturn(report,source);
  writeFileSync('review.json',JSON.stringify(report,null,2)+'\n',{flag:'wx'});
  console.log('Return review.json to QNX Hub. Portable C check only. No QNX guest used.');
}
if(process.argv[1]&&realpathSync(process.argv[1])===fileURLToPath(import.meta.url)){
  try{run()}catch(err){console.error(err.message);process.exitCode=1}
}

import {readFileSync,writeFileSync,mkdirSync,existsSync,statSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {sha,demand} from '../lcd/source.mjs';
import {compiled} from '../lcd/compile.mjs';
import {settings,runGuest} from '../contribute/records.mjs';
import {candidate,stage} from '../contribute/prepare.mjs';
import {program} from './build.mjs';
import {clientModel} from './model.mjs';
import {makeEngine,verifyCase,scenarios} from './engine.mjs';
import {verifyReply,bootJobs} from './return.mjs';

const json=path=>{
  demand(statSync(path).size<=65536,'Choose a JSON record under 64 KiB.');
  return JSON.parse(readFileSync(path,'utf8'));
};
const save=(path,data)=>writeFileSync(path,JSON.stringify(data,null,2)+'\n',{flag:'wx',mode:0o600});
export function validateFiles(engine,dir){
  const req=verifyCase(engine,json(join(dir,'request.json')));
  const after=req.clients[1],file=join(dir,'change.patch');
  demand(statSync(file).size<65536 && sha(readFileSync(file))===req.patch,'The repair patch has changed.');
  // candidate applies only the LCD hunk after checking the constant library prefix.
  demand(sha(candidate(file))===after.source,'Patch yielded a different LCD program.');
  return req;
}
export function hostReturn(request){
  const rows=request.clients.map(client=>{
    const text=program(client.name);
    demand(sha(text)===client.source,'The client source changed.');
    return compiled(text,client.name==='deferred',run=>scenarios(request.at).map(p=>run(p.map(String))));
  });
  return {schema:'hub.playground.host/1',request,platform:process.platform+' '+process.arch,rows};
}
export async function guestReturn(request,out,stageOnly=false){
  mkdirSync(out,{mode:0o700});
  const guest=[],jobs=await bootJobs(request,settings(),sha);
  for(const [i,job] of jobs.entries()){
    const dir=join(out,i?'after':'before'),client=program(request.clients[i].name);
    demand(sha(client)===job.source,'Different client.');
    if(stageOnly)stage(dir,client,job);
    else guest.push(await runGuest(client,dir,job));
  }
  if(!stageOnly)return {schema:'hub.playground.qnx/1',request,guest};
}
async function main(){
  const engine=makeEngine(clientModel()),args=process.argv.slice(2);
  const checked=existsSync('request.json')?validateFiles(engine,'.'):null;
  if(args[0]==='--verify'&&args.length===2){
    const result=await verifyReply(engine,json(args[1]),settings(),sha,checked);
    console.log(result.summary+'. Authorship is unverified.');return;
  }
  demand(checked,'Run from a downloaded Playground kit containing request.json and change.patch.');
  const qnx=args[0]==='--qnx',stageOnly=args[0]==='--stage';
  demand(!args.length||((qnx||stageOnly)&&args.length===2),'Use no options, --verify RETURN.json, --stage NEW_DIR or --qnx NEW_DIR.');
  const out=qnx?join(args[1],'qnx-return.json'):'host-return.json';
  if(!stageOnly)demand(!existsSync(out),'Result already exists. Use a fresh directory.');
  const result=(qnx||stageOnly)?await guestReturn(checked,args[1],stageOnly):hostReturn(checked);
  if(stageOnly){console.log('Two QNX jobs staged. No guest has run.');return}
  const verified=await verifyReply(engine,result,settings(),sha,checked);
  save(out,result);
  console.log(verified.summary+'. Write '+checked.at+'.');
  for(const c of checked.clients)console.log(c.name+' · '+c.source.slice(0,12)+' · '+c.rows[checked.end?3:1]);
  console.log('Open '+out+' in Playground to check these measurements.');
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  main().catch(e=>{console.error(e.message);process.exitCode=2});
}

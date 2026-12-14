import {realpathSync} from 'node:fs';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {read,sha} from '../matrix.mjs';
import {makePlan} from './stage.mjs';
import {queueStats,policies,checkQueueLog} from './judge.mjs';

const runs=[
 ['native',42,false,'bbac93d1cb9e72b4397bf84a144dbbd46c95874eb505e5917a102fb491ec1feb','a74b5994663082e6cda478fdd2ef5a988b23759362b9cdc96aad64a88265d520'],
 ['repeat',137,true,'d7b5e4fb63f4ea7de51110fed4fe173b8cabe3ffd1d5cab4743f9748c2894be7','19e9b2ebc49ba1882541d299e9e224354a94f875b2d1ea59fee168c91b06b459']
];
export function queueEvidence(){
  const boots=runs.map(([name,key,reverse,digest,build])=>{
    const raw=read('queue/'+name+'.txt'),hashes=read('queue/'+name+'.sha256');
    if(sha(raw)!==digest||sha(hashes)!==build)throw Error('Queue recording changed');
    const token=raw.split(' ')[1],{id,order,files}=makePlan(token,key,reverse);
    const plan={token,id,key,order};
    const lines=hashes.trimEnd().split('\n');
    if(lines.length!==3||lines[2]!==sha(files['observe.sh'])+'  src/observe.sh')throw Error('Observer mismatch');
    return {...checkQueueLog(raw,plan),plan,builds:lines.slice(0,2),digest,raw};
  });
  if(boots[0].token===boots[1].token||boots[0].builds.join()!==boots[1].builds.join())throw Error('Boot or binary mismatch');
  for(const a of boots[0].rows){
    const b=boots[1].rows.find(r=>r.path===a.path&&r.policy===a.policy);
    const norm=r=>JSON.stringify([r.counts,r.attempts.map(([k,...o])=>[k-r.key,...o])]);
    if(!b||norm(a)!==norm(b))throw Error('Second boot disagrees');
  }
  return boots;
}
if(process.argv[1]&&realpathSync(process.argv[1])===fileURLToPath(import.meta.url)){
  const boots=queueEvidence();
  console.log('Two QNX 8.0.0 x86_64 recordings agree after normalizing job IDs and order. 75 cases each.');
  for(const [i,name] of policies.entries())console.log(name,queueStats(boots[0].rows,i));
  if(process.argv[2]){
    const key=Number(process.argv[3]||42),reverse=process.argv[4]==='reverse';
    const plan=makePlan('0'.repeat(32),key,reverse);
    const {token,rows}=checkQueueLog(readFileSync(process.argv[2],'utf8'),plan);
    console.log(rows.length+' matching observations.',boots.some(b=>b.token===token)?'Included boot ID.':'Different boot ID.');
  }
}

import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {sha,read} from '../lcd/source.mjs';
import {boots} from '../contribute/records.mjs';
import {clientModel} from '../playground/model.mjs';
import {archiveIndex,makeEngine,serviceRow} from '../playground/engine.mjs';
export function playgroundData(lab,contribution){
  const model=clientModel(),service=[];
  const add=(key,cpu,path,line,raw)=>{
    const {at,end,compact}=serviceRow(raw);
    const live=engine.run(key,at,end);
    if(live.raw!==compact)throw Error('Browser and service disagree at '+path+' L'+line);
    service.push({key,cpu,path,line,raw});
  };
  const engine=makeEngine(model);
  for(const g of lab.guests)for(const row of g.rows)add(row.policy,g.cpu,'qnx'+g.cpu+'.txt',row.line,row.raw);
  for(const [name,key] of Object.entries(boots)){
    const packet=JSON.parse(readFileSync(new URL('../contribute/records/'+name+'.json',import.meta.url)));
    if(sha(JSON.stringify(packet.data))!==packet.digest||model.clients[key].source!==packet.data.job.source||
       model.clients[key].source!==contribution.sources[key])throw Error('Changed test source or recorded LCD cases.');
    const rows=packet.data.serial.split('\n');
    for(let j=0;j<8;j++){
      // A contribution boot includes the original sample and four other clients.
      const pos=5+j*5;
      for(const [i,k] of [[0,'stock'],[4,key]])add(k,packet.data.job.cpu,name+'.json · serial',pos+i+1,rows[pos+i]);
    }
  }
  const bytes=readFileSync(new URL('../lcd/evidence/application.txt.gz',import.meta.url));
  const source=gunzipSync(bytes).toString('utf8');
  const compiled=read('evidence/application-inputs.sha256');
  for(const k of ['cleanup','deferred','stop'])if(!compiled.includes(model.clients[k].source+'  src/'+k+'/program.c\n'))
    throw Error('Recorded source changed for '+k);
  const bound={...model,bulk:lab.bulk,service,record:sha(source)};
  const archive=archiveIndex(source,bound);
  let n=0;
  for(const [name,rows] of Object.entries(archive.app)){
    for(const [index,r] of rows){
      if(engine.run(name,index>>1,index%2).raw!==r.raw)throw Error('Application result differs at line '+r.line);
      n++;
    }
  }
  if(n!==23394||service.length!==264)throw Error('The Playground needs complete evidence.');
  return {model:bound,compressed:bytes.toString('base64')};
}

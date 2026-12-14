import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {getHost,nativeEvidence,compareHost} from './verify.mjs';
import {bulkPlan,bulkBuild,compareBulk} from './bulk.mjs';
import {read,sha,demand} from './source.mjs';
export function evidence(){
  const hashes=read('evidence.sha256').trim().split('\n');
  const valid=['application-build.sha256','application-inputs.sha256','application.txt.gz','arm.sha256',
    'host.json.gz',...['2','4'].flatMap(n=>['-build.sha256','-inputs.sha256','.txt'].map(t=>'qnx'+n+t))];
  const names=new Set(valid.map(s=>'evidence/'+s));
  for(const row of hashes){
    const pair=/^([0-9a-f]{64})  (\S+)$/.exec(row);
    demand(pair && names.delete(pair[2]) && sha(readFileSync(new URL(pair[2],import.meta.url)))===pair[1],'Recording changed.');
  }
  demand(!names.size,'Missing record.');
  const guests=nativeEvidence(),host=getHost(),services=compareHost(guests,host);
  const text=gunzipSync(readFileSync(new URL('evidence/application.txt.gz',import.meta.url)),{maxOutputLength:1048576}).toString();
  const p=bulkPlan(text.split(' ')[1]);
  demand(guests.every(g=>g.token!==p.token),'Repeated guest ID.');
  demand(read('evidence/application-inputs.sha256')===p.manifest,'Input list changed.');
  bulkBuild(p,read('evidence/application-build.sha256'));
  const count=compareBulk(text,p,host);
  return {guests,host,services,count,bulk:p.token};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const e=evidence();
  console.log(e.services+' QNX service records in two boots. '+e.count+' application-level rows match between QNX and the host.');
}

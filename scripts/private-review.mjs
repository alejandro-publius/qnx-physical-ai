// Prepare a fresh private request without contacting a reviewer or writing results.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {engine,ensure} from '../climate/model.mjs';
import {requestFor,inspectRequest} from '../climate/handoff.mjs';
import {sensorBundle} from '../lib/climate.mjs';
import {appendSelection} from '../web/append.mjs';
import {reviewTemplate} from './build-sensor-review.mjs';

export async function prepare(folder,casePath){
  const {kit,...bundle}=sensorBundle();
  const {model,patchHash,patch}=bundle;
  const text=file=>readFileSync(file,'utf8');
  const replay=JSON.parse(text(casePath??new URL('../climate/example.json',import.meta.url)));
  const request=requestFor(randomBytes(16).toString('hex'),patchHash,replay);
  inspectRequest(model,engine(model.clients),patchHash,request);
  const encoded=btoa(JSON.stringify(request));
  const page=reviewTemplate(bundle).replace('@@REQUEST@@',encoded);
  const host=text(new URL('../QNX-Hub-Review.html',import.meta.url));
  const slot='name="hub-sensor-request" content=""';
  ensure(host.includes(slot)&&host.includes('name="hub-home" content=""'),'Rebuild the offline reviewer first.');
  const owner=host.replace(slot,'name="hub-sensor-request" content="'+encoded+'"')
    .replace('name="hub-home" content=""','name="hub-home" content="sensor"')
    .replace('<title>QNX Hub · Sample fixes','<title>QNX Hub · Review '+request.id.slice(0,8));
  const zip=await appendSelection(kit,request,patch,page).arrayBuffer();
  mkdirSync(folder,{mode:0o700});
  const write=(path,data)=>writeFileSync(join(folder,path),data,{flag:'wx',mode:0o600});
  write('Start-Here.html',page);
  write('QNX-Review-Desk.html',owner);
  write('QNX-Sensor-Kit.zip',new Uint8Array(zip));
  write('request.json',JSON.stringify(request,null,2)+'\n');
  return request.id;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{
    const [path,scenario,...rest]=process.argv.slice(2);
    ensure(path&&!rest.length,'Use node scripts/private-review.mjs NEW_FOLDER [case.json]');
    const id=await prepare(path,scenario);
    console.log('Prepared review '+id.slice(0,8)+'. Nothing sent.');
    console.log('For a tester · Start-Here.html or the optional C kit. For the sender · QNX-Review-Desk.html and request.json.');
  }catch(err){console.error(err.message);process.exitCode=2}
}

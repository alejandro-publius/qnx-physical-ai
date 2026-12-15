// The project in this catalogue is pinned. A release adds a patch and its
// checks to THIS checkout. It never edits an upstream tree or invokes Git.
import {dirname,join} from 'node:path';
import {lstatSync,linkSync,mkdirSync,readdirSync,unlinkSync,writeFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {readSmall} from './files.mjs';
import {inputs,sha} from '../twins/bench/i2c/matrix.mjs';
import {keys,file,edits} from '../twins/bench/i2c/selection/plan.mjs';
import {identity} from '../twins/bench/i2c/recovery/binding.mjs';
import {rec} from '../twins/bench/i2c/recovery/apps.mjs';
import {checkoutModel} from '../twins/bench/i2c/checkout/suite.mjs';
import {emptyHead,advance,verifyRepair,proposalFor} from '../web/repair-model.mjs';

function pinned(file,hash) {
  const text=readSmall(fileURLToPath(new URL('../climate/'+file,import.meta.url))).replaceAll('\r\n','\n');
  if (sha(text)!==hash) throw Error('The saved sensor comparison changed at '+file);
  return text;
}

export function repairLibrary() {
  const {sources}=inputs();
  return {
    project:'qnx/Raspberry-Pi-Hardware-Component-Samples',upstream:identity.commit,
    model:checkoutModel(), original:Object.fromEntries(keys.map(k=>[file(k),sources[k]])),
    edits:[...edits],pair:rec('pair.patch'),retry:rec('retry.patch'),
    sensor:pinned('all-seven.patch','a631439c088890b0945daa312314ae65f80f8df46c0351f8164c793ca6db24cf'),
    host:JSON.parse(pinned('verified/seven-host.json','09235d3b74a4d6f54dc353df8a6dc702a02210d96624ec6b76c9311ee809984d')),
    qnx:JSON.parse(pinned('verified/seven-qnx.json','92a4bfca772fae8d2ac79f4ea912a672fdf17c57b256b045284ee4e82c44f9fb')),
  };
}

export const repairLimit=512*1024;
const filename=n=>'raspberry-pi-'+String(n).padStart(4,'0')+'.json';
function entry(dir,create=false) {
  if(create) {
    try { mkdirSync(dir); } catch(e) { if(e.code!=='EEXIST')throw e; }
  }
  const info=lstatSync(dir,{throwIfNoEntry:false});
  if(!info)return false;
  if(!info.isDirectory())throw Error('Expected a local sample-releases directory.');
  return true;
}

export function repairStore(hub) {
  const dir=join(dirname(hub.registry),'sample-releases');
  function paths() {
    if(!entry(dir))return [];
    const paths=readdirSync(dir).filter(f=>f!=='README.md' && !/^\.pending-[a-f0-9-]+$/.test(f)).sort();
    if(paths.length>9999 || paths.some((name,i)=>name!==filename(i+1)))
      throw Error('Unexpected file or missing revision in sample-releases.');
    return paths;
  }
  async function read(library=repairLibrary()) {
    let head=emptyHead();
    const releases=[];
    for(const path of paths()) {
      const saved=JSON.parse(readSmall(join(dir,path),repairLimit));
      // Local Git history is the authority for previously accepted guest
      // records. New proposals do not get that trust until explicit review.
      const release=await verifyRepair(library,head,saved,saved.data?.record);
      releases.push(release);
      head=advance(head,release);
    }
    return {head,releases};
  }
  async function inspect(proposal,localRun=null,write=false) {
    const library=repairLibrary();
    const {head}=await read(library);
    const verified=await verifyRepair(library,head,proposal,localRun);
    if(write) {
      const text=JSON.stringify(verified,null,2)+'\n';
      if(Buffer.byteLength(text)>repairLimit || head.count>=9999)throw Error('Repair outside the local release limits.');
      entry(dir,true);
      const tmp=join(dir,'.pending-'+randomUUID());
      const dest=join(dir,filename(head.count+1));
      writeFileSync(tmp,text,{flag:'wx',mode:0o600});
      // Create once. A simultaneous acceptance cannot replace a version,
      // nor can another reader observe a partially written release.
      try { linkSync(tmp,dest); }
      catch(e) {
        if(e.code==='EEXIST') throw Error('Another maintainer saved this revision. Reload and review the new version.');
        throw e;
      } finally { unlinkSync(tmp); }
    }
    return verified;
  }
  async function acceptKnown(request) {
    // The browser sends only a public example name and the hash the user
    // reviewed. No uploaded patch, report, path or source crosses this API.
    if(!request || Object.keys(request).sort().join(' ')!=='digest kind')
      throw Error('Expected the name and digest of a reviewed repair.');
    const library=repairLibrary();
    const {head}=await read(library);
    const proposal=await proposalFor(library,head,request.kind);
    if(request.digest!==proposal.digest)throw Error('The proposed repair or release history has changed.');
    return inspect(proposal,null,true);
  }
  return {read,inspect,acceptKnown,hasReleases:()=>paths().length>0};
}

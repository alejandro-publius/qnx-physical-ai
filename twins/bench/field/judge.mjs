import {fieldCallers} from '../i2c/checkout/copies.mjs';
import {inspectCheckout,requireCheck} from '../i2c/checkout/judge.mjs';

// Independent of the source reader, compiler and patch planner. This module
// also runs inside the offline review page with a Web Crypto hash function.
export const fieldExperiment=Object.freeze({
  schema:'hub.field/1',
  repo:'VActTechnologies/QNX_Projects',
  commit:'31485c4f5e2939fa5c1baa7792ef25aeddae86b5',
  patchSha256:'0ec38163a165ec80b1a040a6c4165140743338a9fac8b0e4d23cf5690eb60b01',
  patchedLibrarySha256:'bc99d0c6e5101d54e2a43c0e2e887403e0f5f47d5de037bccfce14edc1ae7cf7'
});
export const fieldInputs=Object.freeze(Object.fromEntries(fieldCallers.flatMap(p=>[
  [p.caller,p.sha256],[p.library,p.librarySha256],[p.header,p.headerSha256],[p.publicHeader,p.headerSha256]
])));
export const fieldStages=Object.freeze(['original','libraryOnly','checked']);

export const fieldQnx={...fieldExperiment,schema:'hub.field.qnx/1'};

export async function inspectField(packet,model,original,hash){
  return inspectPlatform(packet,model,original,hash,false);
}

export async function inspectQnxField(packet,model,original,hash){
  return inspectPlatform(packet,model,original,hash,true);
}

async function inspectPlatform(packet,model,original,hash,guest){
  const experiment=guest?fieldQnx:fieldExperiment;
  const data=packet?.data;
  requireCheck(data&&Object.keys(packet).sort().join(' ')==='data digest'&&
    packet.digest===await hash(JSON.stringify(data)),'The field receipt checksum differs.');
  const {runs,...metadata}=data;
  requireCheck(JSON.stringify(metadata)===JSON.stringify({...experiment,inputs:fieldInputs}),
    'Different field sources, paths or patch.');
  requireCheck(runs&&JSON.stringify(Object.keys(runs))===JSON.stringify(fieldStages),
    'Expected original, library-only and checked runs in order.');
  if(guest)requireCheck(new Set(fieldStages.map(k=>runs[k]?.data?.token)).size===fieldStages.length,
    'Use a separate QNX boot for each version.');

  // Each run uses the existing seven-client fixture. Four unchanged Hub
  // clients serve as controls. Only the three pinned downstream clients count.
  const base=await Promise.all(model.paths.map(path=>hash(original[path])));
  const apps=fieldCallers.map(pin=>{
    const spec=model.apps.find(a=>a.name===pin.name);
    requireCheck(spec?.deps.length===3&&base[spec.deps[1]]===pin.headerSha256&&
      base[spec.deps[2]]===pin.librarySha256,'Different fixture for '+pin.name+'.');
    return {...pin,calls:spec.calls};
  });
  let platform,observations=0,cleanPassed=0;
  for(const stage of fieldStages){
    const run=await inspectCheckout(runs[stage],model,hash);
    platform??=run.label;
    requireCheck(run.guest===guest&&run.label===platform&&run.known===4&&!run.disagreements,
      'Expected three '+(guest?'QNX':'host')+' runs with matching reference controls.');
    const expected=base.slice();
    for(const app of apps){
      const i=model.apps.findIndex(a=>a.name===app.name);
      const [caller,,library]=model.apps[i].deps;
      expected[caller]=stage==='checked'?app.patchedSha256:app.sha256;
      if(stage!=='original')expected[library]=fieldExperiment.patchedLibrarySha256;
      const {results:[clean,failed],ref}=run.apps[i];
      requireCheck(!ref&&clean.pass&&failed.calls===app.calls&&
        failed.cleanup===(stage==='original'?0:-4)&&failed.exit===Number(stage==='checked')&&
        failed.cached===Number(stage==='original')&&failed.lock===(stage==='original'?16:0)&&
        failed.next===(stage==='original'?0:73),
        'Unexpected '+stage+' observation for '+app.name+'.');
      app[stage]={clean,failed};
      observations+=2;
      cleanPassed++;
    }
    requireCheck(expected.every((sum,i)=>sum===run.files[i]),'Different '+stage+' build inputs.');
  }
  return {...experiment,digest:packet.digest,platform,observations,cleanPassed,apps};
}

// Require two separately checked receipts, including the controls and exact
// caller and library hashes, before comparing any of the 18 observations.
export async function compareField(host,guest,model,original,hash){
  const a=await inspectField(host,model,original,hash);
  const b=await inspectQnxField(guest,model,original,hash);
  let matched=0;
  for(const [i,app] of b.apps.entries())for(const stage of fieldStages){
    for(const key of ['clean','failed']){
      requireCheck(a.apps[i][stage][key].raw===app[stage][key].raw,'Host and QNX disagree for '+app.name+'.');
      matched++;
    }
  }
  return {host:a,guest:b,matched};
}

// A public review only needs these outcomes. Keep the build manifests, console,
// guest IDs and staged source on the machine that ran the experiment.
const fieldNumbers = ['calls','cleanup','exit','cached','lock','next'];
function fieldTable(verified){
  return Object.fromEntries(fieldStages.map(stage=>[stage,verified.apps.map(app=>{
    const pair=app[stage];
    return {name:app.name,...Object.fromEntries(['clean','failed'].map(condition=>
      [condition,fieldNumbers.map(key=>pair[condition][key])]))};
  })]));
}
export async function summarizeField(host,guest,model,original,hash){
  const checked=await compareField(host,guest,model,original,hash);
  const data={
    schema:'hub.field.outcomes/1',repo:fieldExperiment.repo,commit:fieldExperiment.commit,
    patchSha256:fieldExperiment.patchSha256,platform:model.target,vcpus:2,
    compiler:model.compiler,fixture:model.basis,
    receipts:fieldStages.map(key=>guest.data.runs[key].digest),
    columns:fieldNumbers,outcomes:fieldTable(checked.guest)
  };
  return {data,digest:await hash(JSON.stringify(data))};
}

// Compare a limited result table with two independently verified host records.
// This is not a verifier for raw QNX logs. collect performs that check locally.
export async function inspectOutcomes(summary,mac,linux,model,original,hash){
  const a=await inspectField(mac,model,original,hash);
  const b=await inspectField(linux,model,original,hash);
  requireCheck(a.platform==='darwin arm64'&&b.platform==='linux x64','Choose the Mac and Linux controls.');
  requireCheck(summary?.data&&Object.keys(summary).sort().join(' ')==='data digest'&&
    await hash(JSON.stringify(summary.data))===summary.digest,'Outcome checksum differs.');
  const {receipts}=summary.data;
  requireCheck(Array.isArray(receipts)&&receipts.length===3&&new Set(receipts).size===3&&
    receipts.every(x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x)),'Expected three guest receipt digests.');
  const expected={
    schema:'hub.field.outcomes/1',repo:fieldExperiment.repo,commit:fieldExperiment.commit,
    patchSha256:fieldExperiment.patchSha256,platform:model.target,vcpus:2,
    compiler:model.compiler,fixture:model.basis,receipts,
    columns:fieldNumbers,outcomes:fieldTable(a)
  };
  requireCheck(JSON.stringify(expected)===JSON.stringify(summary.data)&&
    JSON.stringify(expected.outcomes)===JSON.stringify(fieldTable(b)),
    'QNX summary differs from the two host runs.');
  return {mac:a,linux:b,matched:a.observations,summary};
}

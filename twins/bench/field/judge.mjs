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

export async function inspectField(packet,model,original,hash){
  const data=packet?.data;
  requireCheck(data&&Object.keys(packet).sort().join(' ')==='data digest'&&
    packet.digest===await hash(JSON.stringify(data)),'The field receipt checksum differs.');
  const {runs,...metadata}=data;
  requireCheck(JSON.stringify(metadata)===JSON.stringify({...fieldExperiment,inputs:fieldInputs}),
    'Different field sources, paths or patch.');
  requireCheck(runs&&JSON.stringify(Object.keys(runs))===JSON.stringify(fieldStages),
    'Expected original, library-only and checked runs in order.');

  // Each run uses the existing seven-client fixture. Four unchanged Hub
  // clients serve as controls. Only the three pinned downstream clients count.
  const base=await Promise.all(model.paths.map(path=>hash(original[path])));
  const apps=fieldCallers.map(pin=>{
    const spec=model.apps.find(a=>a.name===pin.name);
    requireCheck(spec?.deps.length===3&&base[spec.deps[1]]===pin.headerSha256&&
      base[spec.deps[2]]===pin.librarySha256,'Different host fixture for '+pin.name+'.');
    return {...pin,calls:spec.calls};
  });
  let platform,observations=0,cleanPassed=0;
  for(const stage of fieldStages){
    const run=await inspectCheckout(runs[stage],model,hash);
    platform??=run.label;
    requireCheck(!run.guest&&run.label===platform&&run.known===4&&!run.disagreements,
      'Expected three host runs with matching reference controls.');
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
  return {...fieldExperiment,digest:packet.digest,platform,observations,cleanPassed,apps};
}

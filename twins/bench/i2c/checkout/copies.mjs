import {applySampleDiff} from './diff.mjs';

// Rebase only patches supplied by Hub. The candidate map is read-only. The
// result names only matched paths; no input source is copied into a patch.
const libraryPath='common/rpi_i2c/rpi_i2c.c';
const editedClients=new Map([[2,2],[4,4],[7,8],[8,16]]);
export function copyPath(path){
  if(typeof path!=='string'||path.length>240||!/^[\w/-][\w./-]*$/.test(path)
     ||path.split('/').some(s=>!s||s.startsWith('.')||s.startsWith('-')||s.endsWith('.')))return false;
  return /^(rpi_i2c\.[ch]|pca9685\.[ch]|pca9685-servo-controller\.c|pcf8591-(?:10kpot|ggboard|10kpot-led-control)\.c|lcd-1602\.c|light-sensor-bh-1750\.c|temp-humidity-sht3x\.c|llight_sensor\.c|tempraturehumidity\.c)$/.test(path.split('/').pop());
}

function rebaseCopyPatch(diff,rename){
  return diff.split('\n').map(line=>{
    if(line.startsWith('diff --git ')||line.startsWith('--- a/')||line.startsWith('+++ b/'))
      return line.replace(/\b([ab])\/([\w./-]+)/g,(_,side,old)=>side+'/'+rename(old));
    return line;
  }).join('\n');
}

export function planCopies(model,original,diff,files){
  if(!(files instanceof Map)||files.size>128)throw Error('Check at most 128 sample files at once.');
  const matches=[],unmatched=[],paths=new Set();
  let patch='';
  const fixed=applySampleDiff(original,diff(63));
  for(const path of [...files.keys()].sort()){
    if(!copyPath(path))throw Error('Use simple relative sample paths without spaces.');
    if(paths.has(path.toLowerCase()))throw Error('The selected paths collide on a case-insensitive filesystem.');
    paths.add(path.toLowerCase());
    if(path.split('/').pop()!=='rpi_i2c.c')continue;
    if(files.get(path)!==original[libraryPath]){unmatched.push(path);continue}
    const canonical=path===libraryPath||path.endsWith('/'+libraryPath);
    const prefix=canonical?path.slice(0,-libraryPath.length):'';
    const clients=[],fixes=[];
    let mask=33;
    if(canonical)for(const app of model.apps){
      const deps=app.deps.map(i=>model.paths[i]);
      if(deps.every(p=>files.get(prefix+p)===original[p])){
        clients.push(app.name);
        const group=editedClients.get(app.id);
        if(group){mask|=group;fixes.push(app.name)}
      }
    }
    const inputs={},targets={};
    const part=rebaseCopyPatch(diff(mask),old=>{
      const name=old===libraryPath?path:prefix+old;
      if(!copyPath(name)||!Object.hasOwn(original,old)||files.get(name)!==original[old])
        throw Error('The sample inputs changed. No patch was generated.');
      inputs[name]=files.get(name);targets[name]=fixed[old];
      return name;
    });
    const applied=applySampleDiff(inputs,part);
    if(Object.keys(targets).some(path=>applied[path]!==targets[path]))
      throw Error('The proposed patch did not reproduce the recorded source.');
    matches.push({path,clients,fixes});
    patch+=part;
  }
  return {matches,unmatched,patch};
}

// VActTechnologies/QNX_Projects at 31485c4. Each caller includes the local
// header. Each library includes a second copy under public/. No caller source
// is bundled. The byte identities below also cover the original CRLF endings.
export const fieldCallers=Object.freeze([
  ['lcd-1602','LCD 1602',50,'7c07e5c5fb7481a8f541c59ebd2e468aa171a158',
    '034d8b4a7383e3f09f67ae57871fcae2c62987cc4ff524036ef328dd2832c1f3',
    '16a55a6678c87f98e1426edb63b6f5d6cbba124f95d6eaf93f3f0845b44c8964'],
  ['llight_sensor','BH1750 light sensor',77,'75268b309c7f2968e96482af965e207b7f8d6804',
    '87a03fd79ed14b2572a3cf3416ee978f7d21af030786bad3cd446f20126e4e4a',
    '4a3cf434179a20b71f3213b001ffb748ead13da6e55e6ad931c11a00535af5f5'],
  ['tempraturehumidity','SHT3x sensor',142,'e9f87e325eaf1925b82945168e1e90c48dc01190',
    '72b3ecd856a087776fcdb14194bed7896d472d7141693cd0651042a03086b3db',
    '3af87b71682416c1d1f012fef4e3c346990a7a7e4caa1e624712d63ac36bbeb3']
].map(([dir,name,line,blob,sha256,patchedSha256])=>{
  const src=dir+'/src/';
  return Object.freeze({name,line,blob,sha256,patchedSha256,caller:src+dir+'.c',library:src+'rpi_i2c.c',
    header:src+'rpi_i2c.h',publicHeader:src+'public/rpi_i2c.h',
    headerSha256:'d58e077b553f187ba939f71a65037a321a5703500bf91beeaffcef2b04be5cc6',
    librarySha256:'285bb7f32fbe5aaf8d9b6f2866a33319aeb91082c06af0680c336e6280ab10f9'});
}));

// Git frames a diff with LF, but its hunk payload retains source terminators.
// Check the exact position and context using the existing LF-only parser, then
// restore CRLF and verify the complete result before releasing any proposal.
function fieldEdit({caller,line},source){
  const label={50:'Clean up I2C',77:'Cleanup I2C resources',142:'Clean up I2C resources'}[line];
  const head='diff --git a/'+caller+' b/'+caller+'\n--- a/'+caller+'\n+++ b/'+caller+
    '\n@@ -'+(line-1)+',3 +'+(line-1)+',3 @@\n';
  const hunk='     // '+label+'\n-    smbus_cleanup(BUS);\n+    if (smbus_cleanup(BUS)) return 1;\n     return 0;\n';
  const input=source.replaceAll('\r\n','\n');
  const next=applySampleDiff({[caller]:input},head+hunk)[caller];
  return {patch:head+hunk.replaceAll('\n','\r\n'),patched:next.replaceAll('\n','\r\n')};
}

// The same planner supports Node's SHA-256 and the browser's Web Crypto.
// A caller can never borrow the library or either header from a sibling tree.
export async function planFieldCopies(model,original,diff,files,hash){
  const result=planCopies(model,original,diff,files);
  const variants=[],withheld=[];
  const pair=diff(33),expected=original['common/rpi_i2c/public/rpi_i2c.h'];
  let libraryPatch='';
  for(const match of result.matches){
    libraryPatch+=rebaseCopyPatch(pair,()=>match.path);
    const pin=fieldCallers.find(p=>match.path===p.library||match.path.endsWith('/'+p.library));
    if(!pin)continue;
    const base=match.path.slice(0,-pin.library.length);
    const row={...pin,library:match.path,caller:base+pin.caller,header:base+pin.header,publicHeader:base+pin.publicHeader};
    const {library,caller,header,publicHeader}=row;
    const source=files.get(caller);
    let reason='';
    if(typeof source!=='string'||await hash(source)!==pin.sha256)reason='Caller missing or changed';
    else if(files.get(header)!==expected)reason='Caller header missing or changed';
    else if(files.get(publicHeader)!==expected)reason='Library header missing or changed';
    if(reason){withheld.push({library,caller,reason});continue}
    // planCopies already compared each library with the same bundled bytes.
    // Check the shared input and repair identities once for all exact copies.
    if(!variants.length){
      const repaired=applySampleDiff({[libraryPath]:original[libraryPath]},pair)[libraryPath];
      if(await hash(original[libraryPath])!==pin.librarySha256||await hash(expected)!==pin.headerSha256||
         await hash(repaired)!=='bc99d0c6e5101d54e2a43c0e2e887403e0f5f47d5de037bccfce14edc1ae7cf7')
        throw Error('The pinned library, header or repair differs.');
    }
    const {patch,patched}=fieldEdit(row,source);
    if(await hash(patched)!==pin.patchedSha256)throw Error('The proposed caller differs from the pinned repair.');
    variants.push({...row,patched});
    match.fixes.push(pin.name);
    result.patch+=patch;
  }
  return {...result,libraryPatch,variants,withheld};
}

// Reconstruct just the matching files, never an external checkout. Every
// manifest entry has a pinned Git blob verified in lib/reuse.mjs at build time.
export function copyExample(project,original){
  const entries=project.paths.map(p=>[p,original[libraryPath]]);
  for(const {path,source} of project.samples||[])entries.push([path,original[source]]);
  return new Map(entries);
}

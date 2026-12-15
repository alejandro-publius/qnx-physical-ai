import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {join} from 'node:path';
import {readFileSync,lstatSync,realpathSync} from 'node:fs';
import {alarmProject,runAlarms,read as fixture} from '../tools/reproduce/phila.mjs';
import {read,sha} from '../twins/bench/i2c/matrix.mjs';
import {keys,file} from '../twins/bench/i2c/selection/plan.mjs';
import {host} from '../twins/bench/i2c/checkout/suite.mjs';
import {applySampleDiff} from '../twins/bench/i2c/checkout/diff.mjs';
import {reviewRepair,samplePatch} from '../web/repair-model.mjs';
import {repairLibrary} from './repairs.mjs';

export async function displayProject(library=repairLibrary()) {
  const {project:repo,upstream:ref,original,model}=library;
  const cases=[];
  // The intermediate QNX recording isolates the two library changes. A
  // caller may still hide an error after the library starts returning it.
  for(const mask of [0,63,33]) {
    const patch=samplePatch(library,mask);
    const review=await reviewRepair(library,patch);
    if(review.known!==7)throw Error('Missing QNX sample records.');
    cases.push({ref,source:review.impact.after.source,patch,
      files:mask===33?undefined:mask?applySampleDiff(original,patch):original,
      binaries:review.checks.map(a=>a.binary),rows:review.checks.flatMap(a=>a.rows.map(r=>r.raw))});
  }
  const libraryOnly=cases.pop();
  return {id:'display',repo,cases,libraryOnly,basis:model.basis,apps:model.apps,compiler:model.compiler,
    kernel:model.kernel,target:model.target,driver:read('recovery/application.c'),
    license:read('Apache-2.0.txt'),notice:read('checkout/NOTICE.md')};
}

// Both the offline page and the server use the same inputs. The external
// application stays separate from our probe and carries its original licence.
export async function comparisons() {
  return {phila:alarmProject(),display:await displayProject(),
    kit:{'record.json':fixture('record.json'),'phila.mjs':fixture('phila.mjs'),
      'LICENSE':fixture('../../LICENSE')}};
}

function checked(expected,bytes,path) {
  if(!bytes.equals(Buffer.from(expected)))throw Error('Unrecognised source at '+path+'. No build started.');
  return bytes.toString('utf8');
}

// Only called on explicit request. Never run a downloaded build script.
// A display candidate is derived locally from the checked upstream files.
async function fromUpstream(project) {
  for(const side of project.cases) {
    if(side.patch) {
      side.files=applySampleDiff(project.cases[0].files,side.patch);
      continue;
    }
    for(const [path,expected] of Object.entries(side.files)) {
      const url='https://raw.githubusercontent.com/'+project.repo+'/'+side.ref+'/'+path;
      const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(20000)});
      if(!response.ok)throw Error('Cannot read '+path+' at '+side.ref+' (HTTP '+response.status+').');
      const size=Buffer.byteLength(expected);
      const chunks=[];
      let length=0;
      for await(const part of response.body){
        length+=part.byteLength;
        if(length>size)throw Error('Unexpected file length at '+path);
        chunks.push(part);
      }
      side.files[path]=checked(expected,Buffer.concat(chunks),path);
    }
  }
}

// The folder may match either version. Any different byte, even whitespace,
// leaves the result unverified. The compiler sees only the reviewed files.
export function readCopy(project,folder) {
  const root=realpathSync(folder);
  const files={};
  for(const path of Object.keys(project.cases[0].files)) {
    const filename=join(root,path),stat=lstatSync(filename,{throwIfNoEntry:false});
    if(!stat?.isFile() || stat.size>262144 || realpathSync(filename)!==filename)
      throw Error('Expected a regular source file at '+path);
    files[path]=readFileSync(filename);
  }
  const match=project.cases.findIndex(s=>Object.entries(s.files).every(([p,v])=>files[p].equals(Buffer.from(v))));
  if(match<0)throw Error('This copy has no matching recording. No build started.');
  const side=project.cases[match];
  for(const path of Object.keys(files))side.files[path]=checked(side.files[path],files[path],path);
  return match;
}

export async function reproduce(id,{folder,upstream=false}={}) {
  if(!['display','phila'].includes(id) || (folder && upstream))throw Error('Choose one supported project and source.');
  const library=id==='display'?repairLibrary():null;
  const project=library?await displayProject(library):alarmProject();
  if(upstream)await fromUpstream(project);
  const copy=folder?readCopy(project,folder):null;
  const actual=library?project.cases.map(s=>{
    const src=Object.fromEntries(keys.map(k=>[k,s.files[file(k)]]));
    return host(src,library.model).data.rows;
  }):runAlarms(project);
  const cases=project.cases.map(({source,ref,rows},i)=>({
    ref,source,rows:actual[i],agrees:JSON.stringify(rows)===JSON.stringify(actual[i])
  }));
  return {schema:'hub.reproduction/1',project:id,repository:project.repo,basis:project.basis,
    target:'host',system:process.platform+' '+process.arch,origin:upstream?'github':folder?'folder':'included',
    copy,cases};
}

// No paths, URLs, commands or user-supplied bytes are accepted by the server.
let running=false;
export async function repeatComparison(body) {
  if(!body || !['phila','display'].includes(body.project) ||
    Object.keys(body).sort().join()!==(body.fetch===true?'fetch,project':'project'))
    throw Error('Choose a supported test.');
  if(running)throw Error('Another comparison is running. Try again in a moment.');
  running=true;
  try {
    const args=[join(import.meta.dirname,'../scripts/reproduce.mjs'),body.project];
    if(body.fetch)args.push('--fetch');
    const {stdout}=await promisify(execFile)(process.execPath,[...args,'--json'],
      {encoding:'utf8',maxBuffer:65536,timeout:90000});
    return JSON.parse(stdout);
  } catch {
    if(body.fetch)throw Error('Could not fetch, verify and compile the GitHub files. Run both versions with the included files or inspect the output of node scripts/reproduce.mjs '+body.project+' --fetch.');
    throw Error('Could not run the C test. Check cc and the source files with node scripts/reproduce.mjs '+body.project+'.');
  } finally { running=false; }
}

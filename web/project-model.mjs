import {digest} from './repair-model.mjs';
import {matchSources, SOURCE_LIMITS} from './match.mjs';
import {sourceGraph} from './source-graph.mjs';
import pins from '../tools/probe-matrix/sources.json' with {type:'json'};
import cockpit from './cockpit.json' with {type:'json'};
import {appendFiles} from './append.mjs';
import {inspectRow} from '../twins/bench/i2c/checkout/judge.mjs';
import {applySampleDiff} from '../twins/bench/i2c/checkout/diff.mjs';

export const lcd='lcd-1602/c/src/lcd-1602.c';
export const light='light-sensor-bh-1750/c/src/light-sensor-bh-1750.c';
export const lib='common/rpi_i2c/rpi_i2c.c';
export const beds='src/core/beds.c';
export const sensor='src/core/scenario.c';
export const score='src/core/news2.c';
export const baseName=p=>p.split('/').at(-1);
export const versions=['Before','After'];
export const label=id=>id==='display'?'LCD display':id==='phila'?'Bedside monitor':'Local project';
export const operation={ipc:'Messages',pulse:'Pulses',clock:'Clock',mutex:'Mutex',shm:'Shared memory',pipe:'Pipe'};
export const cockpitFiles=cockpit.files.map(f=>({...f,project:cockpit.project,revision:cockpit.revision}));
const layoutPath=pin=>pin.folder+'/'+pin.path;
const publicFiles=[...pins,...cockpitFiles];

export function changedPaths(project) {
  if(project.cases.length!==2)return [];
  const [a,b]=project.cases.map(c=>c.files);
  return [...new Set([...Object.keys(a),...Object.keys(b)])].filter(p=>a[p]!==b[p]);
}

// A recording answers a precise question. Parse actual event rows rather than
// deriving a success label from the selected button or project description.
export function monitorFrames(rows,silent=false) {
  const mode=silent?'silence':'disconnect';
  const times=silent?[0,1000,3999,4000,5000]:[0,1000,2000,3000,5000];
  const sample=rows.filter(r=>r.startsWith(mode+' '));
  if(sample.length!==5)throw Error('Missing monitor observation.');
  return sample.map((raw,i)=>{
    const [,ms,value,on,fault,complete,...events]=raw.split(' ');
    if(+ms!==times[i] || ![on,fault,complete].every(v=>v==='0'||v==='1') ||
      !['-1','89','97'].includes(value) || events.some(e=>!['alarm','clear','technical','technical-clear'].includes(e)))
      throw Error('Unexpected monitor event.');
    const lost=silent?i===3:i===2||i===3;
    const expected=silent?[[],['alarm'],[],['technical'],['technical-clear','clear']]:
      [[],['alarm'],['technical'],[],['technical-clear','clear']];
    const pass=(+on===+(i>0 && i<4)) && +fault===+lost && +complete===+!lost &&
      +value===(lost?-1:i===0 || i===4?97:89) && events.join()===expected[i].join();
    return {ms:+ms,value:+value,alarm:on==='1',fault:fault==='1',complete:complete==='1',events,raw,pass};
  });
}

export function devices(project,side,fault) {
  const snapshot=side==='library'?project.libraryOnly:project.cases[side];
  if(snapshot.rows.length!==project.apps.length*2)throw Error('Incomplete program comparison.');
  const paths=Object.keys(project.cases[0].files);
  return project.apps.map((app,i)=>({...app,path:paths[app.deps[0]],inputs:app.deps.map(j=>paths[j]),
    ...inspectRow(snapshot.rows[2*i+Number(fault)],app,Number(fault))}));
}

export function callerImpact(project,path,fault) {
  const [original,library,patched]=[0,'library',1].map(side=>devices(project,side,fault));
  return original.map((client,i)=>({
    id:client.id,name:client.name,path:client.path,affected:client.inputs.includes(path),
    outcomes:[client,library[i],patched[i]],
  }));
}

export async function verifyPair(project) {
  const cases=[...project.cases];
  if(project.id==='display')cases.push({...project.libraryOnly,
    files:applySampleDiff(project.cases[0].files,project.libraryOnly.patch)});
  for(const c of cases) {
    const inputs=await Promise.all(Object.entries(c.files).map(async ([path,text])=>[path,await digest(text)]));
    if(c.source!==await digest(JSON.stringify(inputs)))throw Error('The project sources no longer match this comparison.');
    if(project.id==='phila') {
      if(await digest(project.driver)!==project.basis)throw Error('The C test changed.');
      for(const silent of [false,true])monitorFrames(c.rows,silent);
    }
  }
  if(project.id==='display')for(const side of [0,'library',1])for(const fault of [0,1])devices(project,side,fault);
}

export function checkReturn(project,run) {
  const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  if(run?.schema!=='hub.reproduction/1' || run.project!==project.id || run.repository!==project.repo ||
    run.basis!==project.basis || run.target!=='host' || typeof run.system!=='string' ||
    !Array.isArray(run.cases) || run.cases.length!==2)throw Error('These results belong to another test or project.');
  return project.cases.map((c,i)=>{
    const actual=run.cases[i];
    if(actual?.source!==c.source || actual.ref!==c.ref || !Array.isArray(actual.rows))
      throw Error('Wrong version in the host report.');
    return equal(actual.rows,c.rows);
  });
}

// A selected folder never leaves the browser. For a known suite only the
// listed inputs count. Unknown folders can still use the source inspector.
function relativePath(f) {
  const path=(f.webkitRelativePath || f.name).split('/');
  if(f.webkitRelativePath)path.shift();
  if(!path.length || path.some(s=>!s || s==='..' || s==='.' || /[\\\0-\x1f]/.test(s)))
    throw Error('Invalid project path.');
  return path.join('/');
}
export async function openFolder(files,data,{forceSource=false}={}) {
  const index=new Map();
  for(const file of files) {
    const p=relativePath(file);
    if(!/\.(?:c|h|cc|cpp|cxx|hpp|hh|hxx|ipp|inl|tpp|inc|ixx|cppm)$/i.test(p) || /(^|\/)(?:\.git|node_modules)\//.test(p))continue;
    if(index.has(p))throw Error('Duplicate path in the selected folder.');
    index.set(p,file);
  }
  const read=async p=>{
    const f=index.get(p);
    if(f.size>SOURCE_LIMITS.fileBytes)throw Error('Choose source files of up to 1 MiB each.');
    const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await f.arrayBuffer());
    if(text.includes('\0'))throw Error('Expected UTF-8 source text.');
    return text;
  };
  const known=[];
  for(const project of forceSource?[]:[data.phila,data.display]) {
    const paths=Object.keys(project.cases[0].files);
    if(!paths.every(p=>index.has(p)))continue;
    const contents=await Promise.all(paths.map(read));
    const side=project.cases.findIndex(c=>paths.every((p,i)=>contents[i]===c.files[p]));
    if(side!==-1)known.push({project,side,count:paths.length});
  }
  if(known.length>1)throw Error('Multiple sample sets found. Choose a single project folder.');
  if(known.length)return known[0];
  if(!index.size)throw Error('Choose an extracted project folder containing C or C++ files.');
  if(index.size>SOURCE_LIMITS.files || [...index.values()].reduce((n,f)=>n+f.size,0)>SOURCE_LIMITS.totalBytes)
    throw Error('No exact sample match. Choose a smaller source folder with up to 100 files and 4 MiB total.');
  const sources=Object.create(null);
  for(const p of [...index.keys()].sort())sources[p]=await read(p);
  const scan=inspectFiles(sources);
  const graph=sourceGraph(sources);
  const verified=[],hashes=[];
  for(const path of Object.keys(sources)) {
    const hash=await digest(sources[path]);
    hashes.push([path,hash]);
    for(const pin of publicFiles)if(baseName(pin.path)===baseName(path) && hash===pin.sha256)verified.push({path,pin});
  }
  const name=files[0]?.webkitRelativePath?.split('/')[0] || 'Selected files';
  const source=await digest(JSON.stringify(Object.entries(sources)));
  const skipped=files.length-index.size;
  const cases=[{name,source,files:sources,scan,graph,verified,hashes,skipped}];
  const project={id:'local',cases};
  // The author's Momentics instructions put the same files in folders.
  // Never propose this layout for a partial, edited or unrelated checkout.
  const byPath=new Map(hashes);
  if(byPath.size===cockpitFiles.length && cockpitFiles.every(f=>byPath.get(f.path)===f.sha256)){
    const sorted=cockpitFiles.map(f=>[layoutPath(f),f]).sort(([a],[b])=>a<b?-1:1);
    const files=Object.fromEntries(sorted.map(([path,f])=>[path,sources[f.path]]));
    project.layout='cockpit';
    cases.push({name:'Momentics folder preview',files,graph:sourceGraph(files),scan:inspectFiles(files),skipped,
      hashes:sorted.map(([path,f])=>[path,f.sha256]),verified:sorted.map(([path,pin])=>({path,pin})),
      source:await digest(JSON.stringify(Object.entries(files)))});
  }
  return {project,side:0,count:index.size};
}

// A handoff carries a location and file fingerprints only. All graph edges,
// source excerpts and probe suggestions come from the recipient's own files.
const mapSchema='qnx-hub.source-map/1';
export function mapNote(snapshot,path,line) {
  const text=snapshot.files[path];
  if(typeof text!=='string' || !snapshot.hashes)throw Error('Select a file on a source map.');
  return {schema:mapSchema,files:snapshot.hashes,path,line:Math.min(line,text.split('\n').length)};
}

export function readMapNote(note) {
  const invalid=()=>{throw Error('Choose a source map saved by QNX Hub.');};
  if(note?.schema!==mapSchema || Object.keys(note).sort().join()!=='files,line,path,schema' ||
    !Number.isSafeInteger(note.line) || note.line<1 || note.line>SOURCE_LIMITS.fileBytes+1 ||
    !Array.isArray(note.files) || !note.files.length || note.files.length>SOURCE_LIMITS.files)invalid();
  const seen=new Set(),matches=[];
  for(const item of note.files) {
    if(!Array.isArray(item) || item.length!==2)invalid();
    const [path,hash]=item;
    if(typeof path!=='string'||path.length>SOURCE_LIMITS.pathLength||seen.has(path)||
       path.split('/').some(s=>!s || s==='.' || s==='..' || /[\\\0-\x1f\x7f]/.test(s))||
       typeof hash!=='string'||!/^[a-f0-9]{64}$/.test(hash))invalid();
    seen.add(path);
    const pin=publicFiles.find(p=>p.path===path && p.sha256===hash)||
      cockpitFiles.find(p=>layoutPath(p)===path && p.sha256===hash);
    if(pin)matches.push(pin);
  }
  if(!seen.has(note.path))invalid();
  const first=matches[0];
  // No URL, command, repository name or revision is taken from the input.
  const upstream=matches.length===seen.size && matches.every(pin=>
    pin.project===first.project && pin.revision===first.revision)?
    {name:first.project,revision:first.revision,files:matches}:null;
  return {note,upstream};
}

export function compareMap(snapshot,note) {
  const local=new Map(snapshot.hashes),changed=[],missing=[];
  for(const [path,hash] of note.files) {
    if(!local.has(path))missing.push(path);
    else if(local.get(path)!==hash)changed.push(path);
    local.delete(path);
  }
  const added=[...local.keys()];
  const exact=!added.length && !missing.length && !changed.length;
  if(exact && note.line>snapshot.files[note.path].split('\n').length)throw Error('The marked line is outside this source file.');
  return {exact,changed,missing,added};
}

export function inspectFiles(files,recipes=[]) {
  return matchSources(Object.entries(files).map(([path,text])=>({path,text})),recipes);
}
export async function editorIndex(project) {
  const table=new Map();
  for(const [side,c] of project.cases.entries())for(const [path,text] of Object.entries(c.files)){
    const key=await digest(path);
    if(!table.has(key))table.set(key,{path,hashes:[]});
    table.get(key).hashes[side]=c.hashes?.find(([name])=>path===name)?.[1] ?? await digest(text);
  }
  return table;
}

export function editorMatch(table,focus,side) {
  if(!focus)return {message:'Open a C or C++ file in the paired folder.'};
  const entry=table.get(focus.path);
  if(!entry)return {message:'Outside the mapped files. Showing the last selection.'};
  const match=entry.hashes[side]===focus.source?side:entry.hashes.indexOf(focus.source);
  if(match<0 || focus.dirty)return {path:entry.path,changed:true,message:'File changed · no matching run.'};
  return {path:entry.path,side:match,line:focus.line};
}

const emptyZip=Uint8Array.from([80,75,5,6,...Array(18).fill(0)]);
export function snapshot(project,side) {
  const c=project.cases[side];
  const entries=Object.entries(c.files);
  entries.push(['LICENSE',project.license],['HUB-NOTES.md',
    [project.repo+' at '+c.ref,'', 'Only the files used by this comparison are included.',
      'Source set SHA-256 '+c.source,project.notice||'Ebenworks Systems · MIT · simulated inputs only.',
      c.patch?'Hub’s local changes are applied to these files. See hub.patch.':'Unmodified upstream files.'].join('\n')]);
  if(c.patch)entries.push(['hub.patch',c.patch]);
  return appendFiles(emptyZip,entries);
}

// Rebuild only from the pinned snapshots. Local files or editor metadata
// never enter a shared archive.
export function reproductionKit(project,kit,base=emptyZip) {
  const entries=[];
  if(project.id==='phila'){
    entries.push(...Object.entries(kit),['probe.c',project.driver],['phila/LICENSE',project.license]);
    for(const [i,c] of project.cases.entries())for(const [path,text] of Object.entries(c.files)){
      if(i===0 || text!==project.cases[0].files[path])entries.push(['phila/'+(i?'after':'before')+'/'+path,text]);
    }
    entries.push(['START-HERE.md',[
      '# Does the alarm stay on when the sensor disconnects?', '',
      'Run node phila.mjs with Node 22.14+ and cc on macOS or Linux. No network is needed.',
      'Columns are scenario, simulated milliseconds, sample (−1 for missing), active alarm, sensor warning, all inputs present and events.',
      'At 2000 ms in disconnect, look for technical clear before and technical after.',
      'At 4000 ms in silence the same difference appears. A normal reading returns at 5000 ms.',
      'Ebenworks Systems wrote both versions. Only their six portable C inputs per revision are in scope.',
      'Files identical across both revisions are stored once in phila/before. See record.json for their hashes.',
      'Hub supplies the test and saved Linux output. No QNX scheduling or physical device was tested here.',
      'Simulated data only. For software testing only. No clinical use.',
      ...project.cases.map(c=>'https://github.com/'+project.repo+'/tree/'+c.ref)
    ].join('\n')]);
  } else {
    for(const [i,c] of project.cases.entries())for(const [path,text] of Object.entries(c.files))
      entries.push([(i?'after/':'before/')+path,text]);
    entries.push(['hub.patch',project.cases[1].patch],['library-only.patch',project.libraryOnly.patch],['START-HERE.md',[
      '# Does a display report a failed close?', '',
      'Use Node 22.14+, Git and cc on macOS or Linux. Run these separately.',
      '    node checkout/check.mjs test before before.json',
      '    node checkout/check.mjs test after after.json',
      '    node checkout/check.mjs compare before.json after.json',
      'The first command exits 1 on purpose. The second should pass all seven. The checks run on your host.',
      'To isolate the two library fixes, run node scripts/review-patch.mjs library-only.patch --brief',
      'That comparison uses saved QNX runs. Three programs pass. Four still hide the error.',
      'See checkout/README.md for a fresh QNX 8 guest build and checkout/NOTICE.md for credits.',
      'The QNX service is real and the bus is simulated. Compare the LCD exit and the separate follow-up read.',
      'https://github.com/'+project.repo+'/tree/'+project.cases[0].ref
    ].join('\n')]);
  }
  return appendFiles(base,entries);
}

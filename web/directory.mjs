// The eight markets follow QNX's Industries menu. The problem mappings are
// editorial. A related test is never evidence that we ran a linked project.
import community from './projects.json' with {type:'json'};
import samplesBySource from '../tools/probe-matrix/sources.json' with {type:'json'};
import { tutorials } from './qnx-resources.mjs';

const github = 'https://github.com/';
const samples = github + 'qnx/Raspberry-Pi-Hardware-Component-Samples';
const ports = github + 'qnx-ports/build-files/issues/';
const qnx = 'https://qnx.software/en/';
const blog = qnx + 'blog/2026/';
const list = text => text.split(' ');

export const problems = [
  ['restart', 'A service stopped', 'restart disconnect reconnect failed close cleanup hang deadlock recovery'],
  ['stale', 'An old value came back', 'old stale data wrong reading duplicate source sequence outdated message'],
  ['loss', 'A reading went missing', 'missing data lost packet corrupt checksum sensor dropout timeout'],
  ['timing', 'A deadline slipped', 'timing slow response delay late deadline jitter latency budget'],
  ['repeat', 'A request ran twice', 'duplicate request retry repeated twice idempotency'],
  ['regression', 'A change broke a test', 'regression lost pass test failure failed tests patch upgrade'],
  ['target', 'A build needs verification', 'versions hardware target compatibility missing evidence build compiler port'],
].map(([id, name, keywords]) => ({id, name, keywords}));

// Use real project names for the first result. Every column is optional
// except the industry, its question, and the links that answer it locally.
export const industries = [
  ['automotive', 'Automotive', 'Digital cockpits and in-car software', 'car cars vehicle ivi dashboard infotainment adas cockpit hmi audio',
    'Can a late dashboard update overwrite a newer one?', 'pulse', 'cockpit', 'qpp'],
  ['commercial-vehicles', 'Commercial vehicles', 'Fleet data and vehicle updates', 'fleet truck trucks bus buses transport telematics ota off highway',
    'Can a fleet logger retry a write without recording the same event twice?', 'sqlite', 'fleet', 'mender'],
  ['defense', 'Defense', 'Offline review and software reuse', 'defence offline software maintenance portability procurement',
    'Which library change has a matching test on this target?', 'xml', 'build-files', 'catalogue'],
  ['heavy-machinery', 'Heavy machinery', 'Equipment displays and sensors', 'construction agriculture mining equipment machinery diagnostics operator display vibration',
    'Does an operator panel report a failed disconnect?', 'repair', 'rig', 'read-error'],
  ['industrial-automation', 'Industrial automation', 'Controllers and factory panels', 'factory plc industrial controls hmi production assembly manufacturing machinery',
    'The device service stopped. Why does the display program still say it succeeded?', 'repair', 'cleanup', 'downstream'],
  ['medical-devices', 'Medical devices', 'Monitors, imaging and rehabilitation', 'medical medtech healthcare hospital patient bedside monitoring clinical rehabilitation diagnostic imaging life sciences',
    'How do you keep a reading from the wrong source off a monitor?', 'bedside', 'praxis', 'gait'],
  ['rail-systems', 'Rail systems', 'Passenger information and stations', 'railway railroad passenger platform station train transit metro signage',
    'A station sign showed the right platform at the end. Was it right the whole time?', 'sign', 'medha', 'qpp'],
  ['robotics', 'Robotics', 'Mobile robots and lab automation', 'robots robot arm ros2 ros robot operating system robotic cobot lab automation',
    'If a reply goes missing, can a retry repeat a command?', 'queue', 'ros', 'echo'],
].map(([id, name, subtitle, aliases, question, ...start]) => ({
  id, name, subtitle, aliases, question, start, source:qnx+'industries/'+id, url:'#industry/'+id,
}));

// Questions we would ask when reusing a sample. Neither the source issue
// nor its author is being attributed to a particular industry deployment.
export const industryReports = {
  automotive: ['runtime','When an in-car application loads an inference library, which C++ runtime handles the first exception?'],
  'commercial-vehicles': ['read-error','Should a single missed reading stop a fleet logger for the rest of a trip?'],
  defense: ['startup','Can a new library prevent an offline application from reaching its first line of code?'],
  'heavy-machinery': ['cleanup','Can an operator panel report the loss of a display connection to its supervisor?'],
  'industrial-automation': ['cleanup','The factory display lost its connection. Did the program tell its supervisor?'],
  'medical-devices': ['checksum','Would a monitor reject a damaged reading before showing it to someone?'],
  'rail-systems': ['lock','Can a passenger display accept the next update after its device service restarts?'],
  robotics: ['echo','What happens to the next measurement if a distance sensor never replies?'],
};

// These phrases are specific enough to take someone to an industry.
// "Bus", "arm", "display" and "platform" also name unrelated QNX concepts.
const sectorNames = {
  automotive: ['auto','car','cars','cockpit','digital cockpit','in vehicle infotainment','adas','sdv'],
  'commercial-vehicles': ['commercial vehicle','fleet','fleet management','trucking','truck','trucks','commercial buses','telematics'],
  defense: ['defence','defense software','defence software'],
  'heavy-machinery': ['machinery','heavy equipment','construction equipment','off highway','agriculture','mining','tractor','excavator'],
  'industrial-automation': ['industrial','factory','factory automation','manufacturing','industrial controls','plc'],
  'medical-devices': ['medical device','medical','healthcare','health care','medtech','hospital','patient monitoring','rehabilitation','medical imaging'],
  'rail-systems': ['rail','railway','railways','railroad','rail system','train','trains','metro','transit','passenger information'],
  robotics: ['robot','robots','robotic','ros','ros 2','ros2','warehouse robotics','mobile robots','cobot','lab automation'],
};

// Match whole phrases only. A filename, an issue number or extra search
// terms must still go to the ordinary source and project search.
const byName=new Map(industries.flatMap(field=>[field.name.toLowerCase(),...sectorNames[field.id]]
  .map(name=>[name,field])));
const kinds=[
  ['Issues','open',['open issue','open issues']],
  ['Issues','closed',['closed issue','closed issues']],
  ['Issues','pull',['pull request','pull requests','pr','prs']],
  ['Issues','',['issue','issues','bugs']],
  ['Tests','',['test','tests']],
  ['Projects','',['project','projects']],
  ['Guides','',['guide','guides','tutorial','tutorials','codelab','codelabs']],
  ['Workflows','',['workflow','workflows']],
];
export function industryIntent(term,within) {
  if (!term) return;
  const text=term.replace(/\s+/g,' ').replace(/^qnx (?:8 )?/,'');
  const field=byName.get(text);
  if(field)return {field,type:'',report:''};
  for(const [type,report,words] of kinds)for(const word of words){
    if(text===word && (within || type==='Issues'))return {field:within,type,report};
    let name;
    if(text.endsWith(' '+word))name=text.slice(0,-word.length-1);
    else if(text.startsWith(word+' '))name=text.slice(word.length+1).replace(/^(?:for|in|on) /,'');
    const match=byName.get(name);
    if(match)return {field:match,type,report};
  }
}

// Associations point to the existing tools and their actual evidence.
// Record target flags only for Hub runs, never for external references.
export const localProjects = [
  { name:'Phila bedside monitor', url:'#reproduce/phila', host:true, browser:true,
    label:'Ebenworks Systems · Host C test · Synthetic input',
    description:'Disconnect the simulated probe and see which version keeps the alarm on. Follow the code in a floating map.',
    keywords:'project map before after vs code editor medical devices alarm warning hospital phila sensor tests open source' },
  { name:'LCD project map', url:'#reproduce/display', host:true, browser:true, native:true, qemu:true,
    label:'QNX 8 · x86-64 QEMU recording · Simulated bus',
    description:'Stop the device service and follow the error from QNX’s library to the display and light sensor.',
    keywords:'project map before after vs code editor open folder source qnx lcd raspberry pi display' },
  { name:'Bedside monitor replay', url:'/release.html#monitor', browser:true,
    label:'Synthetic playback · Browser and C test',
    description:'Switch between clean and interrupted streams. Inspect which updates the receiver withholds and why.',
    keywords:'medical patient monitor bedside vital signs instrument lab scanner display lost update simulated data no patient records' },
  { name:'Lab robot replay', url:'/twins.html#robot', browser:true,
    label:'Synthetic playback · 3D model',
    description:'Follow a repeated position update and check whether the receiver keeps the previous value.',
    keywords:'robot sequence source order duplicate position' },
  { name:'Message timing', url:'/release.html#ipc', native:true, qemu:true,
    label:'QNX 8 · x86_64 QEMU · Two recordings',
    description:'Set a time budget for messages and pulses. See which measurements exceeded it and export the workflow.',
    keywords:'delivery latency missed deadline real time budget timing ipc pulse' },
  { name:'Light sensor trace', url:'/release.html#light', browser:true,
    label:'Recorded bus traffic · Browser replay',
    description:'Check how measurement settings change the brightness calculated from the same sensor bytes.',
    keywords:'signal capture sigrok light bus trace' },
  { name:'Compare two display fixes', url:'/challenge.html#59-61', native:true, qemu:true,
    label:'QNX 8 · x86_64 QEMU · Recorded comparison',
    description:'Both versions pass six checks. Find the program that stopped reporting an error and keep both repairs.',
    keywords:'equal totals display two repairs lost pass caller failing review' },
];

// Internal IDs stay stable when a title or the order of a list changes.
const localLinks = {
  phila:'#reproduce/phila',lcdmap:'#reproduce/display',
  repair:'#project/raspberry-pi', review:'/select.html#impact', rerun:'/select.html#combined',
  downstream:'/select.html#field', pulse:'/select.html#pulse-patch', sensor:'/select.html#sensor',
  compare:'/select.html#compare', queue:'/select.html#queue', sign:'/release.html',
  finder:'/select.html', genome:'#genome', play:'/select.html#play', suite:'/select.html#samples',
  retry:'/select.html#restart', sqlite:'#project/sqlite', zlib:'#project/zlib',
  curl:'#project/curl', png:'#project/libpng', xml:'#port-review/libxml2',
  jpeg:'#port-review/libjpeg-turbo', bedside:'/release.html#monitor', robot:'/twins.html#robot', timing:'/release.html#ipc',
  light:'/release.html#light', equal:'/challenge.html#59-61', address:'#address',
};

const sources = [
  ['gait', 'GaitGuard', 'Student project · Raspberry Pi 5', 'Two wearable sensors stream movement data to a Pi running QNX. Read how the team coordinated the two streams.',
    'https://devpost.com/software/gaitguard', 'bedside', 'rehabilitation wearable gait IMU physical therapy'],
  ['kinova', 'Kinova KIMA', 'QNX case study', 'Read how Kinova uses QNX in its medical robotics platform and which parts of the platform equipment makers can reuse.',
    blog+'how-kinova-kima-and-qnx-are-accelerating-medical-robotics-time-to-market', 'timing', 'medical robotic arm surgical'],
  ['medha', 'Medha rail systems', 'QNX case study · India', 'Explore the QNX rail deployment described by Medha. Hub’s station sign is an independent teaching example.',
    blog+'how-qnx-tech-powers-advanced-rail-safety-systems', 'sign', 'metro train railway deployment'],
  ['catalogue', 'QNX open-source catalogue', 'Official catalogue', 'Look up a package by architecture, QNX version and build status. Compare the listed version with the release a test actually used.',
    'https://oss.qnx.com/', 'xml', 'oss packages architecture license catalogue catalog'],
];

// A snapshot of the source discussion, not a live tracker. The PR links
// deliberately retain the distinction between a proposed change and a merge.
const reports = [
  ['cleanup', 'A failed close looks successful', 'Sample PR 13', 'open', samples+'/pull/13',
    'The cleanup function discards an error. See what happens when the library returns it but the display program ignores the result.', 'repair', 'cleanup close error caller status', true],
  ['lock', 'A device restart leaves a lock held', 'Sample PR 3', 'open', samples+'/pull/3',
    'The proposal releases the bus lock and clears an old handle. Hub exercises the I²C changes with a replacement service.', 'review', 'stale descriptor mutex deadlock recovery', true],
  ['checksum', 'The temperature reader skips its checksum', 'Sample PR 4', 'open', samples+'/pull/4',
    'The proposed check catches corrupted readings. Hub also tests repeated failures and an old frame whose checksum is still valid.', 'sensor', 'crc humidity old frame', true],
  ['read-error', 'One failed read stops a sample', 'Sample issue 7', 'open', samples+'/issues/7',
    'The light and potentiometer examples stop after a failed read. Compare how a separate temperature client handles consecutive failures.', 'sensor', 'light sensor missing data retry'],
  ['echo', 'The distance sample waits for a missing echo', 'Sample issue 8', 'open', samples+'/issues/8',
    'The ultrasonic example can wait indefinitely. Check which part of the request has a time limit.', 'timing', 'ultrasonic hc sr04 echo hang timeout'],
  ['motor', 'The motor samples disagree in reverse', 'Sample issue 9', 'open', samples+'/issues/9',
    'The report compares the C motor samples with their Python counterparts. Check the input and output for each direction.', 'equal', 'motor driver reverse direction stepper'],
  ['runtime', 'Two C++ runtimes load together', 'Build files issue 361', 'open', ports+'361',
    'A report for the x86-64 ONNX Runtime port describes a crash on the first exception when two C++ libraries load.', 'xml', 'onnxruntime linker libc++ packaging'],
  ['startup', 'A threaded library hangs at startup', 'Build files issue 344', 'open', ports+'344',
    'The report describes a startup hang involving oneTBB allocation inside a library constructor on QNX 8.', 'timing', 'onetbb constructor hang deadlock startup'],
  ['values', 'A port builds but matrix results differ', 'Build files issue 355', 'closed', ports+'355',
    'An ONNX Runtime report traces incorrect matrix output on x86-64 to assembly parsing. Compare output values as well as build status.', 'jpeg', 'onnx machine learning inference math matrix assembler'],
  ['ros-build', 'ROS 2 build fails at the regex library', 'Build files issue 172', 'closed', ports+'172',
    'A developer reported a library error building ROS 2 for x86-64. Read the discussion before choosing a build environment.', 'xml', 'ros2 toolchain cross compilation'],
];

const reporters = {
  cleanup:'alejandro-publius', lock:'Mohit242-bit', checksum:'Mohit242-bit',
  'read-error':'Mohit242-bit', echo:'Mohit242-bit', motor:'Mohit242-bit',
  startup:'helenkwok', runtime:'AbrahamPaulJ', values:'KINGAURAV', 'ros-build':'MichaelHannalla',
};

// Listing a repository cannot attach a test result. That requires an
// independent, pinned comparison maintained with the recordings.
const testedSource = 'VActTechnologies/QNX_Projects/tree/31485c4f5e2939fa5c1baa7792ef25aeddae86b5';
export function projectListings(records) {
  const allowed=['id','name','label','description','keywords','repository','revision','industries','problems','exercise'];
  const reserved=new Set([...Object.keys(localLinks),...tutorials.map(t=>t.id),...sources.map(x=>x[0]),...reports.map(x=>x[0])]);
  const seen=new Set();
  const subset=(values,known)=>Array.isArray(values) && values.length>0 &&
    values.length===new Set(values).size && values.every(value=>known.some(x=>x.id===value));
  if(!Array.isArray(records))throw Error('Expected a list of projects in projects.json');
  return records.map((row,index)=>{
    const fail=reason=>{throw Error('projects.json entry '+(index+1)+': '+reason);};
    if(!row || typeof row!=='object' || Object.keys(row).some(k=>!allowed.includes(k)))fail('unexpected field');
    for(const [key,limit] of Object.entries({id:64,name:90,label:96,description:420,keywords:250,repository:150,revision:40})) {
      const value=row[key];
      if(typeof value!=='string'||!value.trim()||value!==value.trim()||value.length>limit||/[<>\x00-\x1f]/.test(value))fail('invalid '+key);
    }
    const {id,name,label,description,keywords,repository,revision,industries:sectors,problems:tags,exercise:related}=row;
    if(!/^[a-z][a-z0-9-]*$/.test(id)||reserved.has(id))fail('use a unique, lowercase id');
    reserved.add(id);
    if(!/^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9_.-]+$/.test(repository)||/\/\.{1,2}$/.test(repository))fail('expected owner/repository');
    if(!/^[0-9a-f]{40}$/.test(revision))fail('pin the full commit');
    if(!subset(sectors,industries)||!subset(tags,problems))fail('choose known industries and problems without duplicates');
    if(related!==undefined && (typeof related!=='string'||!Object.hasOwn(localLinks,related)))fail('unknown exercise');
    const path=repository+'/tree/'+revision;
    if(seen.has(path.toLowerCase()))fail('this source revision is already listed');
    seen.add(path.toLowerCase());
    const files=samplesBySource.filter(f=>f.project===repository && f.revision===revision);
    const terms=files.flatMap(f=>[f.path,...f.examples.map(x=>x.api)]);
    return {id,name,label,description,keywords:[keywords,repository,revision,...terms].join(' '),source:github+path,
      revision,related,sectors,tags,files,kind:'Projects',
      relationship:path===testedSource && related==='downstream' ? 'Direct comparison' : 'Related exercise'};
  });
}

export const references = [
  ...tutorials,
  ...projectListings(community),
  ...sources.map(([id,name,label,description,source,related,keywords,relationship]) =>
    ({id,name,label,description,source,related,keywords,relationship,kind:label==='Official catalogue' ? 'Guides':'Projects'})),
  ...reports.map(([id,name,ref,state,source,description,related,keywords,direct]) =>
    ({id,name,label:ref.replace(/ (\d+)$/, ' #$1')+' · '+(state==='open'?'Open':'Closed')+' on Dec 15, 2026',
      description,source,related,state,author:reporters[id],
      keywords:[keywords,ref,reporters[id],source.includes('/pull/')?'pull request':'issue',
        source.includes('/build-files/')?'QNX Ports build files':'QNX Raspberry Pi samples'].join(' '),
      relationship:direct?'Tested change':'Related exercise',kind:'Issues'})),
].map(entry => ({...entry,url:'#reference/'+entry.id}));

const byIndustry = {
  automotive:'pulse sign timing repair rerun review queue lock cleanup xml jpeg png values runtime mender',
  'commercial-vehicles':'mender sqlite curl zlib repair read-error sensor checksum pulse retry queue cleanup catalogue',
  defense:'catalogue contribution xml jpeg zlib curl sqlite rerun equal runtime startup values',
  'heavy-machinery':'repair lcdmap downstream light sensor review retry queue equal read-error motor echo lock cleanup',
  'industrial-automation':'repair lcdmap review downstream play suite retry finder queue sensor rerun compare timing lock cleanup read-error checksum startup',
  'medical-devices':'phila bedside gait kinova genome pulse sensor timing jpeg png read-error checksum cleanup startup values repair',
  'rail-systems':'sign medha pulse repair timing review equal retry sqlite lock cleanup startup',
  robotics:'queue echo motor robot retry timing kinova address sensor review suite lock read-error checksum ros-build startup',
};

const byProblem = {
  restart:'lcdmap repair review downstream compare retry finder suite equal play sign lock cleanup startup',
  stale:'pulse bedside robot sensor sign gait medha checksum',
  loss:'phila bedside robot sensor genome zlib png light downstream read-error checksum echo',
  timing:'timing bedside genome kinova echo startup pulse',
  repeat:'queue retry sqlite robot motor',
  regression:'equal compare review repair downstream pulse jpeg xml sqlite zlib curl png values motor cleanup',
  target:'rerun review suite finder xml jpeg png sqlite zlib curl ros-build mender catalogue contribution runtime address',
};

const workflowFields = {
  automotive:'message-reply pulse-delivery mailbox-pair clock-check',
  'commercial-vehicles':'pipe-check shared-memory posix-baseline',
  defense:'posix-baseline board-bringup',
  'heavy-machinery':'lock-path board-bringup pipe-check',
  'industrial-automation':'lock-path board-bringup mailbox-pair clock-check posix-baseline',
  'medical-devices':'clock-check message-reply pulse-delivery shared-memory',
  'rail-systems':'mailbox-pair message-reply pulse-delivery',
  robotics:'clock-check message-reply lock-path board-bringup',
};

const workflows = {
  timing:'clock-check posix-baseline message-reply pulse-delivery mailbox-pair board-bringup',
  restart:'lock-path pipe-check shared-memory', stale:'pulse-delivery mailbox-pair', loss:'pipe-check shared-memory',
  repeat:'message-reply', target:'posix-baseline board-bringup', regression:'posix-baseline',
};

export function directory(projects) {
  const byUrl = new Map(Object.entries(localLinks).map(([id,url]) => [url,id]));
  const all = [...projects,...localProjects,...references].map(project => {
    const id = byUrl.get(project.url) ?? project.id;
    const fields = industries.filter(field => project.sectors?.includes(field.id) || list(byIndustry[field.id]).includes(id));
    const issues = problems.filter(problem => project.tags?.includes(problem.id) || list(byProblem[problem.id]).includes(id));
    const kind = project.source ? project.kind : ['repair','phila','lcdmap'].includes(id) || project.library ? 'Projects' : 'Tests';
    return {...project, id, fields, issues, type:kind,
      browser: Boolean(project.browser || id==='genome' || id==='sensor' || id==='play'),
      terms:[
      ...fields.flatMap(x=>[x.name,x.aliases]), ...issues.flatMap(x=>[x.name,x.keywords]), kind
    ].join(' ')};
  });
  return all;
}

export function previewListing(listing,index) {
  const [project]=projectListings([listing]);
  const entry=directory([{...project,url:'#reference/'+project.id}])[0];
  if(index.some(x=>x.id===entry.id))throw Error('This project ID is already in use. Choose a different ID.');
  if(index.some(x=>x.source?.toLowerCase()===entry.source.toLowerCase()))throw Error('This source revision is already listed.');
  return {...entry,preview:true,relationship:'Related exercise'};
}

export function fitsWorkflow(recipe, field, problem) {
  const issues = problems.filter(p=>list(workflows[p.id]).includes(recipe.id));
  return (!problem || issues.includes(problem)) && (!field || list(workflowFields[field.id]).includes(recipe.id));
}

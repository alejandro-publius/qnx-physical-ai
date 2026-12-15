import {icon as I} from './icons.mjs';
import {mapWindow,editorSession} from './map-window.mjs';
import {dependentFiles} from './source-graph.mjs';
import {digest} from './repair-model.mjs';
import {lcd,light,lib,beds,score,sensor,operation,baseName,versions,label,changedPaths,
  monitorFrames,devices,callerImpact,verifyPair,checkReturn,openFolder,editorIndex,editorMatch,
  snapshot,reproductionKit,mapNote,readMapNote,compareMap,cockpitFiles} from './project-model.mjs';

const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const link=(to,name)=>`<a href="${esc(to)}" target="_blank" rel="noopener noreferrer">${esc(name)} ${I('external',13)}</a>`;
const git=p=>'https://github.com/'+p.repo;
const btn=(act,name,icon='',cls='',more='')=>`<button type="button" class="${cls}" data-map="${act}" ${more}>${icon?I(icon,16):''}${name}</button>`;
const smallName=path=>path===light?'BH1750.c':baseName(path);
const shortDevice={1:'10K pot',2:'LCD display',4:'Light sensor',5:'GG board',6:'LED control',7:'SHT3x',8:'PCA9685'};
const diagramIcons={
  screen:'M3 4h18v13H3zM12 17v4m-5 0h10',
  sun:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2',
  bell:'M4 18h16l-2-4V9a6 6 0 0 0-12 0v5l-2 4M10 21c1 1 3 1 4 0M12 3V1',
  layers:'M12 2 2 7l10 5 10-5-10-5M2 12l10 5 10-5M2 17l10 5 10-5',
  pop:'M3 4h18v16H3zM11 11h8v7h-8zM6 7l3 3m-3 0h3V7',
  minus:'M5 12h14', pause:'M8 5v14M16 5v14',
};
const symbol=(name,size=22)=>diagramIcons[name]
  ?`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${diagramIcons[name]}"/></svg>`:I(name,size);

function versionControls(project,side,original) {
  if(project.cases.length<2)return '<span class="pm-static">Source inspection · no run attached</span>';
  return `<div class="pm-segment" role="group" aria-label="Working copy">
    ${versions.map((v,i)=>btn('side-'+i,v,'','',`aria-pressed="${side===i}"`)).join('')}</div>
    ${btn('undo','Revert','back','pm-undo',`title="Restore the copy you opened" ${side===original?'disabled':''}`)}`;
}

function stateFor(p,side,mode,index,selected) {
  if(p.id==='phila') {
    const frames=monitorFrames(p.cases[side].rows,!!mode);
    const f=frames[index],waiting=mode && index===2;
    const time=(f.ms/1000).toFixed(waiting?3:1)+' s';
    const verdict=f.fault ? f.alarm?'Alarm held':'Alarm cleared':f.alarm?'Alarm on':'Alarm off';
    const note=f.fault ? f.alarm?'The monitor keeps the alarm on while the reading is missing.':
      'The sensor went missing. The monitor cleared the alarm.':
      waiting?'One millisecond before the timeout, the last reading still counts.':
      index===4?'A normal sample is back. Both warnings are off.':
      index?'The simulated reading fell to 89%. The monitor raised an alarm.':'The first reading is normal. No alarm is active.';
    return {time,raw:f.raw,pass:f.pass,note,verdict,frames,
      labels:mode?['Start','Drop','2.999 s','Timeout','Return']:['Start','Drop','Unplug','Still off','Return'],
      condition:mode?'Probe goes silent':'Probe disconnects',
      nodes:[
        ['Probe',f.value<0?'No reading':(waiting?'Last ':'SpO₂ ')+f.value+'%',sensor,'pulse',f.fault?'warn':''],
        ['Scoring',f.complete?'Complete':'Missing input',score,'activity',f.complete?'':'warn'],
        ['Alarm logic',f.fault?'Sensor warning':'Monitoring',beds,'chip',f.fault?'warn':''],
        ['Alarm',verdict,'include/phila/beds.h','bell',f.pass?'ok':'bad']
      ],selected:0};
  }
  if(p.id==='display') {
    const all=devices(p,side,index),lcdApp=all.find(x=>x.id===2),lightApp=all.find(x=>x.id===4);
    const affected=all.filter(x=>x.inputs.includes(selected));
    const current=affected.length===1?affected[0]:lcdApp;
    const a=current.id===4?lcdApp:current,b=lightApp;
    const verdict=index?(current.exit?'Error reported':'False success'):'Normal close';
    const note=index?(current.exit?'The program reported the error. The test read 73 from the replacement.':
      'The service stopped. The program still reported success. The test skipped the next read.'):
      'The service stayed up. Both programs exited normally. The test read 73 from the replacement.';
    const shared=affected.length===all.length;
    const highlight=shared?lib:affected.length===1?current.path:selected;
    return {raw:current.raw,pass:current.pass,verdict,note,all,affected,highlight,
      time:index?'Failure':'Control',labels:['Normal close','Stop service'],condition:'I²C service',
      nodes:[
        [shortDevice[a.id],'Exit '+a.exit,a.path,a.id===2?'screen':'chip',a.pass?'ok':'bad'],
        ['Light sensor','Exit '+b.exit,light,'sun',b.pass?'ok':'bad'],
        ['I²C library','Returns '+String(current.cleanup).replace('-','−'),lib,'chip',index&&!current.cleanup?'bad':''],
        ['QNX service',index?'Stopped':'Running','application.c','stack',index?'warn':'ok']
      ]};
  }
  const entry=p.cases[side].graph.get(selected);
  const count=entry.usedBy.length;
  const gaps=entry.unresolved.length;
  const note=gaps?`${gaps} include path${gaps===1?' needs':'s need'} review. Check the build’s search paths before relying on this map.`:
    count?`${count} file${count===1?' includes':'s include'} this header. Select one to see its include line.`:
    entry.resources.length?'Select a named resource or another file that mentions it. Matching names suggest a connection.':
    entry.calls.length?'Select an operation to see its source line.':
    entry.headers.length?'Choose a header to follow its dependencies.':
    entry.libraries.length?'Select a library header to see the source line.':
    'No recognized calls or local headers for this file. Try another source tab.';
  return {entry,note,verdict:'Source only',pass:null};
}

const jump=(path,line,caption,cls='')=>btn('navigate',esc(caption),'',cls,
  `data-path="${esc(path)}" data-line="${line}" title="${esc(path)} · line ${line}"`);

function resourceList(entry,path) {
  const visible=entry.resources.slice(0,12);
  return visible.map(({name,kind,role,line,sites})=>{
    const peers=sites.filter(s=>s.path!==path);
    return `<section class="pm-resource">
      <small>${kind} · ${role.toLowerCase()} · line ${line}</small>
      ${jump(path,line,name,'pm-resource-name')}
      ${peers.length?`<small>Same name in</small><div>${peers.slice(0,10).map(s=>jump(s.path,s.line,s.path+' · '+s.role.toLowerCase())).join('')}</div>`:
        '<small>No other file names this resource</small>'}
      ${peers.length>10?'<small>Showing 10 of '+peers.length+' other sites</small>':''}
    </section>`;
  }).join('')+(entry.resources.length>12?'<small>Showing 12 of '+entry.resources.length+' resource references</small>':'');
}

function includeWarnings(entry,path) {
  if(!entry.unresolved.length)return '';
  return `<section class="pm-resource pm-path-warning">
    <small>Check include paths · ${entry.unresolved.length}</small>
    ${entry.unresolved.slice(0,8).map(({name,line,possible,ambiguous})=>
      `<div>${jump(path,line,name+' · '+line)}<small>${ambiguous?'Multiple matches':possible?'Possible file':'Unresolved'}</small>${possible?jump(possible,1,possible):''}</div>`
    ).join('')}
    ${entry.unresolved.length>8?'<small>Showing first 8</small>':''}
  </section>`;
}

function callers(project,path,fault) {
  const rows=callerImpact(project,path,fault);
  const missed=rows.filter(r=>!r.outcomes[1].pass).length;
  const affected=rows.filter(r=>r.affected).length;
  const summary=fault?`${missed} programs still report success with both library fixes.`:
    'With the service running, all seven programs should exit 0.';
  return `<div class="pm-callers">
    <div class="pm-call-head"><span>${affected?'Uses file · '+affected:'Test harness'}</span><span>Before</span><span>Library</span><span>After</span></div>
    ${rows.map(r=>`<button type="button" data-map="caller" data-path="${esc(r.path)}"
      aria-label="${esc(r.name)}. Exit codes before ${r.outcomes[0].exit}, library only ${r.outcomes[1].exit}, after ${r.outcomes[2].exit}. Open source."
      class="${r.affected?'uses':''}" title="${esc(r.path)}"><span>${shortDevice[r.id]}</span>
      ${r.outcomes.map(d=>`<b class="${d.pass?'ok':'bad'}">${d.exit}</b>`).join('')}</button>`).join('')}
    <p>0 = success · 1 = error. ${summary}</p></div>`;
}

function diagram(state,focus) {
  if(!state.nodes) {
    const {calls,libraries,headers,usedBy,omitted}=state.entry;
    const source=(hit,up=false)=>btn('navigate',esc(hit.path)+(hit.exact?'':' · suffix match'), 'file','',
      `data-path="${esc(hit.path)}" data-line="${up?hit.line:1}" title="${esc(hit.path)}"`);
    const group=(name,items)=>items.length?`<small>${name}</small><div>${items.join('')}</div>`:'';
    return `<div class="pm-local">
      ${group('Included by',usedBy.map(hit=>source(hit,true)))}
      ${usedBy.length?'<i aria-hidden="true">↓</i>':''}
      <span title="${esc(focus)}">${I('file',19)} ${esc(focus)}</span>
      ${resourceList(state.entry,focus)}
      ${includeWarnings(state.entry,focus)}
      ${headers.length+calls.length+libraries.length?'<i aria-hidden="true">↓</i>':''}
      ${group('Local includes',headers.map(hit=>source(hit)))}
      ${group('Library headers',libraries.map(hit=>btn('line-'+hit.line,esc(hit.name)+' · '+hit.line,'repo')))}
      ${group('Calls · first occurrence',calls.map(hit=>btn('line-'+hit.line,esc(hit.api)+' · '+hit.line,operation[hit.step]?hit.step:'chip')))}
      ${omitted?'<small>Skipped ambiguous header names</small>':''}
      ${!calls.length&&!headers.length&&!libraries.length&&!usedBy.length&&!state.entry.unresolved.length?'<p>No matching operation in this file.</p>':''}</div>`;
  }
  const node=([name,value,path,icon,tone],i)=>`<button type="button" class="pm-node n${i} ${tone}" data-map="file" data-path="${path}"
    aria-pressed="${path===focus}" title="${path}">${symbol(icon,26)}<span><strong>${name}</strong><small>${esc(value)}</small></span></button>`;
  const [a,b,c,d]=state.nodes.map(node);
  return `<div class="pm-diagram" data-active="${state.nodes.findIndex(n=>n[2]===focus)}">
    <div class="pm-top-nodes">${a}${b}</div>
    <div class="pm-join" aria-hidden="true"><i></i><i></i></div>
    ${c}<div class="pm-wire" aria-hidden="true"></div>${d}</div>`;
}

function sourceLine(p,side,path,mode,step) {
  const c=p.cases[side],source=c.files[path]??p.driver;
  const lines=source.split('\n');
  const find=(s,start=0)=>Math.max(0,lines.findIndex((l,i)=>i>=start && l.includes(s)));
  if(p.id==='local'){
    const entry=c.graph.get(path);
    return entry.unresolved[0]?.line||entry.calls[0]?.line||entry.libraries[0]?.line||entry.headers[0]?.line||1;
  }
  if(path===lcd || path===light)return find('smbus_cleanup(BUS)')+1;
  if(path===lib)return find(side?'return status;':'return I2C_SUCCESS;',find('int smbus_cleanup('))+1;
  if(path.endsWith('/pca9685.c'))return find('smbus_cleanup(driver->i2c_bus)')+1;
  if(path.endsWith('/pca9685.h'))return find(side?'destroy_checked(':'pwm_driver_pca9685_destroy(')+1;
  if(path.endsWith('/pca9685-servo-controller.c'))return find('pwm_driver_pca9685_destroy',130)+1;
  if(path==='application.c')return find('if (stop_first) finish')+1;
  if(path===beds) {
    if(step===0)return find('bed->complete = true;')+1;
    if(step===1)return find('e.kind = bed->alarm_level')+1;
    if(step===4)return find('e.kind = BEV_ALARM_CLEAR;')+1;
    return find(side?'bed->complete || last_known_risk':'e.kind = BEV_ALARM_CLEAR;')+1;
  }
  if(path==='include/phila/beds.h')return find('BEV_TECH_ON')+1;
  if(path===score)return find('if (spo2 <= 91)')+1;
  if(path===sensor)return find('case SENSOR_PULSE_OX: return 1000;')+1;
  if(path==='probe.c')return find(mode?'report(name, 4000':'report(name, 2000')+1;
  return find('smbus_cleanup(')+1;
}

function relatedSource(p,side,path,line,mode,index) {
  const row=(why,url,text)=>`<div class="pm-related"><span>${esc(why)}</span>${link(url,text)}</div>`;
  if(p.id==='local'){
    const ref=p.cases[side].verified.find(x=>x.path===path)?.pin;
    return ref?row(ref.revision.slice(0,10),'https://github.com/'+ref.project+'/blob/'+ref.revision+'/'+ref.path+'#L'+line,'View on GitHub'):'';
  }
  if(p.id==='phila'){
    if(path!==beds || index===0 || index===1 || index===4 || (mode && index===2))return '';
    return row(side?'The last low reading still counts.':'The lost reading clears the alarm.',
      git(p)+'/compare/'+p.cases[0].ref+'...'+p.cases[1].ref,'Compare revisions');
  }
  if(!index)return '';
  const at=sourceLine(p,side,path,mode,index);
  if(path===lib)return row(side?'Cleanup returns the error.':'Cleanup hides the error.',git(p)+'/pull/13','Library PR #13');
  if(path===lcd || path===light || path.endsWith('/temp-humidity-sht3x.c'))
    return row('Line '+at+(side?' checks cleanup.':' ignores the cleanup result.'),git(p)+'/pull/13','Library PR #13');
  return '';
}

// Keep the code view fast on large projects. Tokenize plain text only after
// splitting into a small window and escape every token, including comments.
function highlight(line) {
  const tokens=/\/\/.*|\/\*.*?\*\/|"(?:[^"\\]|\\.)*"|\b(?:void|if|int|int64_t|static|const|bool|else|true|false|return|for|unsigned|typedef|enum|char|double|sizeof)\b|\b(?:\d+|[A-Z_]{2,})\b|[A-Za-z_]\w*(?=\()/g;
  let html='',last=0;
  for(const m of line.matchAll(tokens)){
    const t=m[0],cls=t[0]==='/'?'cm':t[0]==='"'?'str':/^[A-Z_0-9]/.test(t)?'num':line[m.index+t.length]==='('?'fn':'kw';
    html+=esc(line.slice(last,m.index))+'<span class="'+cls+'">'+esc(t)+'</span>';
    last=m.index+t.length;
  }
  return html+esc(line.slice(last));
}

function editor(project,side,path,line) {
  const current=project.cases[side];
  const driver=project.id==='phila'?'probe.c':'application.c';
  const available=Object.keys(current.files);
  const tabs=project.id==='phila'?[beds,sensor,score]:project.id==='display'?[lcd,light,lib]:available.slice(0,3);
  if(project.driver)available.push(driver);
  if(!tabs.includes(path))tabs[project.id==='display'?0:2]=path;
  const lines=(current.files[path]??project.driver).split('\n');
  const at=Math.min(Math.max(line,1),lines.length);
  const start=Math.max(0,Math.min(at-7,lines.length-12));
  const selected=lines[at-1].trim();
  const remote=project.repo && Object.hasOwn(current.files,path) && (!current.patch || project.cases[0].files[path]===current.files[path]);
  return `<div class="pm-tabs">
    ${tabs.map(name=>btn('file',esc(smallName(name)),'file','',`data-path="${esc(name)}" title="${esc(name)}" aria-pressed="${name===path}"`)).join('')}
    <label class="pm-more" title="All source files">${I('folder',17)}<select aria-label="All source files" data-map-input="file">
      ${available.map(file=>`<option ${file===path?'selected':''} value="${esc(file)}">${esc(file)}</option>`).join('')}</select></label>
    </div>
    <div class="pm-filepath"><span title="${esc(path)}">${esc(path)}</span>
      ${remote?link(git(project)+'/blob/'+current.ref+'/'+path+'#L'+at,'Line '+at):'Line '+at}</div>
    <div class="pm-source" role="region" aria-label="Source excerpt" tabindex="0">
    ${lines.slice(start,start+12).map((t,i)=>`<div class="${start+i+1===at?'pm-highlight':''}"><span>${start+i+1}</span><code>${highlight(t.slice(0,1500))}${t.length>1500?'…':''}</code></div>`).join('')}</div>
    <div class="pm-code-foot">${btn('up','Earlier','up','',start?'':'disabled')}${btn('down','Later','down','',start+12<lines.length?'':'disabled')}
    <span>${esc(selected?'Ln '+at:at+' / '+lines.length)} · ${project.id==='local'?'Local file':path===driver?'Hub test':current.patch?'Local patch':current.ref.slice(0,8)}</span></div>`;
}

function sourceOverview(c) {
  const files=[...c.graph],warn=files.filter(([,x])=>x.unresolved.length);
  const named=new Map();
  for(const [,entry] of files)for(const r of entry.resources)named.set(r.kind+'\0'+r.name,r);
  const rows=[...named.values()].sort((a,b)=>b.sites.length-a.sites.length);
  return `${warn.length?`<aside class="pm-unresolved">
      <strong>Check include paths in ${warn.length} file${warn.length===1?'':'s'}</strong>
      <p>Quoted headers are missing or names are ambiguous. Possible files are shown separately and do not count as dependencies.</p>
      ${warn.map(([path,x])=>jump(path,x.unresolved[0].line,path+' · '+x.unresolved.length)).join('')}
    </aside>`:''}
    ${rows.length?`<section class="pm-connections"><h3>Named resources · ${rows.length}</h3>
      <p>Literal names in the source can link files for review. A match cannot confirm a running service or message delivery.</p>
      ${rows.slice(0,24).map(({kind,name,sites})=>`<div><strong>${kind} <code>${esc(name)}</code></strong>
        ${sites.map(s=>jump(s.path,s.line,s.path+' · '+s.api+' · '+s.line)).join('')}</div>`).join('')}
      ${rows.length>24?'<p>Showing the 24 most referenced names.</p>':''}</section>`:''}
    <details class="pm-inventory"><summary>Source files and operations · ${files.length}</summary>
    ${files.map(([path,e])=>`<div>${jump(path,e.calls[0]?.line||e.headers[0]?.line||1,path)}
      <span>${e.calls.length?esc(e.calls.map(h=>h.api).join(', ')):'No recognized calls'}${e.unresolved.length?' · Check includes':''}</span></div>`).join('')}</details>`;
}

function proof(project,side,state,mode,index) {
  const c=project.cases[side],medical=project.id==='phila';
  if(project.id==='local') {
    const changes=changedPaths(project);
    const near=dependentFiles(project.cases.map(c=>c.graph),changes);
    const changedPath=path=>btn('changed',esc(path),'file','',`data-path="${esc(path)}"`);
    const libraries=new Map([...c.graph.values()].flatMap(entry=>entry.libraries).map(lib=>[lib.id,lib]));
    const total=Object.keys(c.files).length;
    return `<h2>${esc(c.name)}</h2><p>Hub inspected ${total} source file${total===1?'':'s'} in this tab. Arrows follow literal includes, with a unique path suffix as a fallback. The build may resolve headers differently. The code has not run.</p>
      ${c.skipped?`<p>${c.skipped} other file${c.skipped===1?' was':'s were'} outside the C and C++ scan.</p>`:''}
      ${project.layout?`<section class="pm-connections"><h3>Same files, different paths</h3>
        <p>The published files sit together. The author’s ${link('https://github.com/'+cockpitFiles[0].project+'/blob/'+cockpitFiles[0].revision+'/README.md#folder-structure','Momentics setup')} puts four programs in separate folders and their headers in common. This preview moves no files on disk.</p>
        <p>${project.cases.map((copy,i)=>versions[i]+' · '+[...copy.graph.values()].reduce((n,e)=>n+e.unresolved.length,0)+' unresolved includes').join(' → ')}. Only the nine listed C and header files are in scope. No build or vehicle run.</p>
        <div>${c.verified.filter(({pin})=>pin.folder!=='common').map(({path})=>jump(path,c.graph.get(path).calls[0]?.line||1,path)).join('')}</div>
        <p>${link('https://github.com/'+cockpitFiles[0].project+'/tree/'+cockpitFiles[0].revision,'Nine files matched · '+cockpitFiles[0].revision.slice(0,10))}</p></section>`:
      c.verified.map(({path,pin})=>`<p>${esc(path)} matches the bytes in ${link('https://github.com/'+pin.project+'/blob/'+pin.revision+'/'+pin.path,pin.project+' · '+pin.revision.slice(0,8))}. This match covers one file.</p>`).join('')}
      ${libraries.size?`<p>Look up packages for the headers in this folder · ${[...libraries.values()].map(lib=>`<a href="#packages?name=${lib.packageName}">${esc(lib.name)}</a>`).join(' · ')}</p>`:''}
      ${project.cases.length>1&&!project.layout?`<details open><summary>${changes.length} changed file${changes.length===1?'':'s'} · ${near.length} possible dependent${near.length===1?'':'s'}</summary>
        ${changes.map(path=>`<p>${changedPath(path)} ${!Object.hasOwn(project.cases[1].files,path)?'Removed':!Object.hasOwn(project.cases[0].files,path)?'Added':'Modified'}</p>`).join('')}
        ${near.length?`<p>Unchanged files that include a changed header, directly or indirectly, in either version</p>${near.map(changedPath).join('')}`:''}</details>`:''}
      ${sourceOverview(c)}
      ${c.scan.hits.some(x=>x.step==='pulse')?'<p>Explore this failure mode in a separate program. <a href="#mutations">Can an old pulse be mistaken for a new one? →</a></p>':''}
      <details><summary>Source fingerprints</summary>
        ${project.cases.map((s,i)=>`<p>${project.cases.length>1?versions[i]:'This folder'} · SHA-256 <code>${s.source}</code></p>`).join('')}
        <p>Computed from the sorted relative paths and file contents. Compare the same folder with another copy of Hub.</p></details>
      <div class="pm-links">${btn('tests','Find tests for these files','match')} ${btn('junit','Compare JUnit reports','branch')}</div>`;
  }
  const first=project.cases[0],last=project.cases[1];
  const a=stateFor(project,0,mode,index,lcd),b=stateFor(project,1,mode,index,lcd);
  const outcome=x=>{
    if(medical)return x.frames[index].events.join(' + ')||'No new event';
    const {exit,next}=x.all.find(d=>d.id===2);
    return 'LCD exit '+exit+' · '+(next?'Read '+next:'Read skipped');
  };
  const audit=medical?
    `<p>Each row comes from the same test of the portable C code. The clock and readings are synthetic. The test does not exercise QNX scheduling, hardware or clinical performance.</p>
      <p>Columns show the scenario, time in milliseconds, sample (−1 means missing), alarm state, sensor warning, completeness and events.</p>
      <pre>${esc(c.rows.join('\n'))}</pre>
      <p>${link(git(project)+'/blob/'+last.ref+'/tests/test_beds.c#L172-L206','Authors’ tests')} · ${link(git(project)+'/compare/'+first.ref+'...'+last.ref,'Upstream changes')}</p>`:
    `<p>Each program ran separately. The test harness performs the follow-up read. A skipped read means the handle or lock was still in use.</p>
     <p>Columns show program ID, transfers, close error, cleanup result, return code, cached handle, lock, next byte, two retry results and process exit.</p>
     <pre>${esc(c.rows.join('\n'))}</pre><p>${esc(project.target)} · ${esc(project.kernel)} · ${esc(project.compiler)}</p>
     <p>LCD binary SHA-256 <code>${c.binaries[project.apps.findIndex(a=>a.id===2)]}</code></p>
     <p>Local changes combine the I²C parts of ${link(git(project)+'/pull/3','Mohit242-bit’s PR #3')} and ${link(git(project)+'/pull/13','alejandro-publius’s PR #13')} with four caller repairs. The recorded programs used a simulated bus.</p>`;
  const expected=medical?
    'An alarm should stay on when the probe stops reporting and clear when a normal reading returns.':
    'A failed close should reach the supervisor. A clean close should still succeed. The test should reach the replacement service.';
  return `<h2>What should happen?</h2><p>${expected}</p>
    <div class="pm-pair">${[a,b].map((x,i)=>`<section aria-label="${versions[i]} outcome" class="${i===side?'chosen':''}">
      <b>${versions[i]} · ${medical?project.cases[i].ref.slice(0,8):i?'Hub patch':'QNX sample'}</b>
      <strong>${esc(x.verdict)}</strong>
      <small>${esc(outcome(x))}</small>
      </section>`).join('')}</div>
    ${medical?'':`<p class="pm-between">${btn('impact','Compare all 7 programs','branch')} The two library fixes let the test reach the replacement, but four programs still ignore the error. <a href="#project/raspberry-pi">Inspect the fixes separately →</a></p>`}
    <details><summary>Run details and raw output</summary>${audit}
      ${medical?'':`<p>Library column · PR #3 and PR #13 together, before the four caller repairs. Input SHA-256 <code>${project.libraryOnly.source}</code></p>
        <pre>${esc(project.libraryOnly.rows.join('\n'))}</pre>`}
      <p>Input SHA-256 <code>${c.source}</code></p><p>Test SHA-256 <code>${project.basis}</code></p>
      <p>Run both versions in a clean directory with <code>node scripts/reproduce.mjs ${project.id} --fetch</code> from Hub’s source checkout.</p>
    </details>
    <details><summary>${changedPaths(project).length} changed test inputs · ${medical?'MIT':'Apache 2.0'}</summary>
      ${changedPaths(project).map(p=>btn('file',esc(p),'file','',`data-path="${esc(p)}"`)).join('')}
      <p>${link(git(project)+'/tree/'+c.ref,'Upstream project')} · ${link(git(project)+'/blob/'+c.ref+'/LICENSE','License')}</p>
      <p>${medical?'Both versions are by Ebenworks Systems. Hub supplies the independent comparison.':'Before uses QNX’s published sample. After is a proposal in Hub.'}</p>
    </details>`;
}

function sourceMenu(p,data){
  return `${!data.portable && p.id!=='local'?`<p>Fetch the pinned files for <b>${label(p.id)}</b> from GitHub. Hub compares every input with the reviewed copy before compiling both versions on this computer.</p>
    ${btn('run-fetch','Fetch and test from GitHub','play','blue')}`:''}
    <p>To use a checkout, extract a project ZIP and open its root folder. Hub checks the files used by the test. Extra files stay outside the comparison.</p>
    <div class="pm-menu">${[data.phila,data.display].map(project=>`<section>
      <h3>${label(project.id)}</h3>
      <p>${esc(project.repo)}</p><div>${project.cases.filter(c=>!c.patch).map((c,i)=>link(git(project)+'/archive/'+c.ref+'.zip',(project.id==='display'?'QNX sample':versions[i])+' · '+c.ref.slice(0,8))).join(' ')}</div>
      <a href="#reproduce/${project.id}" data-map="switch-${project.id}">Open included comparison ${I('arrow',14)}</a>
    </section>`).join('')}
    <section><h3>QNX open source</h3><p>Look up package builds and tests, follow a recipe, or find the right place for a change.</p>
    <div>${link('https://oss.qnx.com/','QNX catalogue')} ${link('https://github.com/qnx-ports/build-files','Build files')}
    ${link('https://github.com/qnx-ports/aports','Package recipes')} ${link('https://qnx.github.io/codelabs/qnx-oss-self-hosted-contribution-guidelines/index.html','Contribute a port')}</div>
    <div><a href="#packages">Search QNX packages ${I('arrow',14)}</a><a href="#libraries">Try library tests ${I('arrow',14)}</a><a href="#registry?type=Issues">Find an issue ${I('arrow',14)}</a></div>
    </section></div>
    <p>Other C and C++ folders get a source map and suggested tests. Files stay on this computer. Hub never runs a project’s own build scripts.</p>
    <div class="pm-links">${btn('folder','Open folder','folder','blue')}${btn('read-map','Open shared map','fileup')}</div>`;
}

const mapHead=`<div class="pm-map-head">
  <div class="pm-grip" tabindex="0" role="group" aria-label="Move project map with arrow keys. Escape docks.">
    ${symbol('layers',27)} QNX Hub <span></span></div>
  ${btn('pop',symbol('pop',22),'','pm-icon','aria-label="Pop out project map" title="Pop out project map"')}
  ${btn('min',symbol('minus',20),'','pm-icon','aria-label="Minimize or expand map" title="Minimize or expand" aria-expanded="true"')}
</div>`;

export function mountProjectMap(root,id,{request,download,chooseFile,modal,dlg,notify,showTests,showReports,listProject,listing}) {
  if(listing?.id==='cockpit' && listing.revision===cockpitFiles[0].revision &&
     listing.source==='https://github.com/'+cockpitFiles[0].project+'/tree/'+cockpitFiles[0].revision)
    listing={...listing,files:cockpitFiles,layout:true};
  let p,side=0,original=0,mode=0,index=0,path='',line=1,focus='',table;
  let note='',run='',sourceInfo='',follow=true,playing=false,closed=false,busy=false,paired='',lastFocus;
  let editorNote='',unmatched=false;
  let timer,windowState,generation=0,lookup,comparison=false,impact=false;
  let sharedMap,folderNote,exportNote;
  const $=s=>root.querySelector(s);
  const off=()=>{playing=false;clearTimeout(timer);};
  const fail=e=>{if(!closed){note=e.message;status();}};
  const editorPair=editorSession(request,onFocus,e=>{clearEditor();fail(e);render();});
  const stepCount=()=>p.id==='phila'?5:2;
  const active=()=>p.cases[side];
  const files=()=>Object.keys(active().files);
  const local=()=>p.id==='local';
  const relative=()=>p.id==='display'?'QNX 8.0 · QEMU replay':local()?'Local source':'Linux · C replay';
  const focusFirst=()=>local()?active().scan.hits[0]?.path||
    files().find(f=>active().graph.get(f).calls.length)||files().find(f=>active().graph.get(f).headers.length)||files()[0]:
    p.id==='display'?lcd:beds;
  const state=()=>stateFor(p,side,mode,index,focus||path);
  const show=msg=>{note=msg;status();};
  const panel=document.createElement('section');
  panel.className='pm-panel';panel.setAttribute('aria-label','Floating project map');
  panel.innerHTML=mapHead+'<div class="pm-panel-body"></div>';
  const body=panel.lastElementChild;
  const controls=()=>body.querySelector('.pm-editor-focus');
  function clearEditor(){
    paired='';lastFocus=null;editorNote='';unmatched=false;
    panel.classList.remove('pm-unmatched');
  }
  function status(){
    const out=$('.pm-status');
    if(out)out.textContent=[sourceInfo,editorNote,note,run].filter(Boolean).join(' · ');
  }
  function select(next,at) {
    path=next;
    if(follow)focus=path;
    line=at||sourceLine(p,side,path,mode,index);
  }
  function chooseSide(next) {
    if(!p.cases[next])return;
    side=next;
    const missing=!Object.hasOwn(active().files,path) && !(p.driver && path===(p.id==='display'?'application.c':'probe.c'));
    const relocated=missing && p.layout ? files().find(f=>baseName(f)===baseName(path)):null;
    select(relocated||(missing?focusFirst():path),relocated?line:undefined);
    if(missing || (local() && !Object.hasOwn(active().files,focus)))focus=path;
    note='';
    render();
  }

  function onFocus(state) {
    if(closed || !p || !paired)return;
    lastFocus=state;
    const match=editorMatch(table,state.focus,side);
    unmatched=!!(follow && state.connected && match.changed);
    panel.classList.toggle('pm-unmatched',unmatched);
    if(!state.connected)editorNote='Waiting for VS Code…';
    else if(!follow)editorNote='VS Code connected · follow paused';
    else if(match.changed) {
      const clients=p.id==='display'?callerImpact(p,match.path,index).filter(c=>c.affected):[];
      const impacted=local()?dependentFiles(p.cases.map(c=>c.graph),[match.path]):[];
      const dependentNote=impacted.length?'Check '+impacted.slice(0,3).join(', ')+(impacted.length>3?' and '+(impacted.length-3)+' more':'')+'. ':'';
      const detail=clients.length>1?'Retest all '+clients.length+' programs.':
        clients.length?'Retest '+shortDevice[clients[0].id]+'.':local()?dependentNote+'Reopen the folder to refresh the map.':'Replay shows the saved version.';
      editorNote=match.message+' Editor line '+state.focus.line+'. '+detail;
      if(Object.hasOwn(active().files,match.path) && path!==match.path){
        select(match.path);render();
      }
    }
    else if(match.message)editorNote=match.message;
    else {
      const changed=side!==match.side || path!==match.path || line!==match.line;
      side=match.side;
      select(match.path,match.line);
      editorNote='VS Code · '+baseName(path)+' · line '+line;
      if(changed)render();
    }
    if(controls())controls().textContent=editorNote;
    status();
  }

  function render() {
    if(!p || closed)return;
    $('.pm-layout').hidden=false;
    $('.pm-bar-actions').hidden=false;
    const s=state(),medical=p.id==='phila',source=active();
    const owner=local()?source.name:medical?'Ebenworks Systems / Phila':'QNX / Raspberry Pi samples';
    const locationLabel=paired && !local()?(medical?source.ref.slice(0,8):side?'Hub patch':'QNX sample'):smallName(path)+':'+line;
    const question=p.layout?'Can the cockpit programs find their shared headers?':local()?'Which parts of QNX does this code use?':medical?
      'Does the alarm stay on when the sensor comes off?':'The device service stopped. Why did the display report success?';
    const lede=p.layout?'Before shows the published folder. After previews the author’s Momentics layout. Select a header to find the programs that use it.':
      local()?'Follow headers, QNX calls and named resources. Open a second folder to see what changed.':
      medical?'A low oxygen reading triggers an alarm. Switch versions as the simulated probe disconnects.':
      'The display and light sensor share an I²C library. Trace a failed close back to each program.';
    $('.pm-kicker').textContent=owner;
    $('.pm-title').textContent=question;
    $('.pm-lede').textContent=lede;
    $('.pm-selector').innerHTML=['phila','display'].map(key=>`<a href="#reproduce/${key}" ${p.id===key?'aria-current="page"':''}>${symbol(key==='phila'?'pulse':'screen',17)}${label(key)}</a>`).join('')+
      (local()?'<span aria-current="page">Local folder</span>':'');
    $('.pm-connection').innerHTML=btn('pair',paired?'VS Code pairing':'Connect VS Code','terminal');
    const prior=panel.ownerDocument.activeElement;
    const activeControl=prior && body.contains(prior)?prior.dataset.map:null;
    const activePath=prior?.dataset?.path;
    $('.pm-editor').innerHTML=editor(p,side,path,line);
    $('.pm-caption').innerHTML=`<div class="pm-result ${s.pass===null?'':s.pass?'ok':'bad'}">
      <span>${I(s.pass===null?'file':s.pass?'check':'info',19)}${esc(s.verdict)}</span>
      <p>${esc(s.note)}</p></div>`;
    body.innerHTML=`<div class="pm-follow">
      <button data-map="follow" role="switch" aria-checked="${follow}">${I('match',16)} Follow editor <i></i></button>
      <span>${relative()}</span></div>
      <div class="pm-version">${versionControls(p,side,original)}</div>
      ${impact?callers(p,focus,index):diagram(s,s.highlight||focus)}
      ${local()?'':`<div class="pm-steps">
        ${btn('play',playing?symbol('pause',16):I('play',15),'','pm-play',`aria-label="${playing?'Pause replay':'Play replay'}"`)}
        ${s.labels.map((n,i)=>btn('step-'+i,n,'','',`aria-pressed="${index===i}"`)).join('')}
        ${medical?'':btn('impact',impact?'Show map':'All 7 programs','','',`aria-pressed="${impact}"`)}</div>`}
      <div class="pm-footer ${s.pass===null?'':s.pass?'ok':'bad'}" aria-live="polite">${I(s.pass===null?'file':s.pass?'check':'info',17)}
        <strong>${esc(s.verdict)}</strong><span>${esc((s.time?s.time+' · ':'')+locationLabel)}</span></div>
      ${impact || focus!==path?'':relatedSource(p,side,path,line,mode,index)}
      <div class="pm-editor-focus" role="status" ${paired?'':'hidden'}>${paired?esc(editorNote):''}</div>`;
    if(activeControl)Array.from(body.querySelectorAll('[data-map]')).find(x=>x.dataset.map===activeControl && x.dataset.path===activePath)?.focus({preventScroll:true});
    $('.pm-toolbar').innerHTML=`<div class="pm-scenario">${medical?`<label>Test <select data-map-input="mode" aria-label="Failure mode"><option value="0">Probe disconnects</option><option value="1" ${mode?'selected':''}>Probe goes silent</option></select></label>`:
      local()?btn('compare','Open second folder','folder'):'<span>Separate runs · simulated I²C bus</span>'}</div>
      <div>${local()?btn('tests','Find tests','match','blue')+btn('save-map','Save map','download')+btn('read-map','Open shared map','fileup')+btn('list','List a project','repo'):
        btn('run',busy?'Testing both versions…':lookup.portable?'Reproduce locally':'Run both versions','play','blue',busy?'disabled':'')+
        btn('share','Share test','download')+btn('copy','Save copy','save')}</div>`;
    $('.pm-notice').textContent=local()?'Local analysis · source only':medical?
      'Host C test · simulated data · software prototype only · no clinical use':
      'QNX OS 8.0.0 · x86-64 QEMU · simulated bus · recorded runs';
    $('.pm-proof').innerHTML=proof(p,side,s,mode,index);
    $('.pm-bottom').innerHTML=local()?'':
      `<p>${medical?'Test the same behavior on another computer.':'Send a repair with its QNX evidence.'} ${medical?btn('share','Download the C test','download'):'<a href="#project/raspberry-pi">Review and send the patch '+I('arrow',15)+'</a>'}</p>
      <p>${link(git(p)+'/tree/'+source.ref,'View upstream')} · ${link('https://oss.qnx.com/','QNX catalogue')} · <a href="#packages">QNX packages</a></p>`;
    status();
  }

  async function load(project,num=0,summary='') {
    const n=++generation;
    off();busy=false;
    if(project.id!=='local')await verifyPair(project);
    const paths=await editorIndex(project);
    if(closed || n!==generation)return;
    p=project;table=paths;impact=false;
    sourceInfo=summary;run=note='';side=original=num;mode=0;index=p.id==='phila'?2:p.id==='display'?1:0;
    follow=true;select(focusFirst());render();
    document.title=label(p.id)+' · Project map · QNX Hub';
    if(paired && lastFocus)onFocus(lastFocus);
  }
  async function readFolder(list,reference) {
    const n=generation;
    show('Checking source files…');
    const m=await openFolder(list,lookup,{forceSource:comparison || !!reference});
    if(closed || n!==generation)return;
    if(comparison && local()){
      await load({id:'local',cases:[p.cases[0],m.project.cases[0]]},0,'Two local snapshots · source only');
      chooseSide(1);
    } else {
      const matched=m.project.id!=='local';
      history.replaceState(null,'','#reproduce/'+m.project.id);
      await load(m.project,m.side,matched?m.count+' test inputs match '+versions[m.side]+'. Other files are outside this test.':
        'No exact recording for this folder. Showing source only.');
      if(reference && !closed && p===m.project)checkMap(reference);
    }
  }
  function checkMap(reference) {
    if(p.layout && !compareMap(active(),reference).exact && compareMap(p.cases[1-side],reference).exact)side=1-side;
    const {exact,added,changed,missing}=compareMap(active(),reference);
    if(exact){
      off();focus=reference.path;select(focus,reference.line);
      show((reference.files.length===1?'The file fingerprint matches.':'All '+reference.files.length+' file fingerprints match.')+
        ' Opened '+focus+' at line '+line+'. Source only.');
      render();$('.pm-layout').scrollIntoView?.({block:'nearest'});return;
    }
    const list=(title,items,open=true)=>items.length?`<h3>${title}</h3>
      ${items.map(item=>`<p>${open?btn('file',esc(item),'file','',`data-path="${esc(item)}"`):esc(item)}</p>`).join('')}`:'';
    show('The shared map differs. The marked line was left unopened.');
    menu('These files differ from the shared map',
      '<p>Check the root folder and revision. Hub only jumps to a shared line if the entire set matches.</p>'+
      list('Different contents',changed)+list('Missing here',missing,false)+list('Only in this copy',added));
  }
  function readShared(){
    const n=generation;
    return chooseFile('.json',async ([file])=>{
      if(file.size>700*1024)throw Error('Choose a source map under 700 KiB.');
      const parsed=readMapNote(JSON.parse(await file.text()));
      if(closed || n!==generation)return;
      sharedMap=parsed;
      const {note:ref,upstream}=parsed;
      menu('Open a shared location',`<p><b>${esc(ref.path)}</b> · Line ${ref.line}</p>
        <p>Check ${ref.files.length} file fingerprint${ref.files.length===1?'':'s'} against your own copy before jumping to this line. The JSON contains no source or test results.</p>
        ${upstream?`<p>Matches the files Hub knows from ${esc(upstream.name)} at ${upstream.revision.slice(0,10)}.</p>`:''}
        <div class="pm-links">${p && local()?btn('check-map','Check current files','check','blue'):''}
        ${btn('map-folder','Choose a folder','folder')}
        ${upstream && !lookup.portable?btn('fetch-map','Fetch matching files from GitHub','repo'):''}</div>`);
    });
  }
  async function inspectListing(projectListing=listing,reference){
    if(!projectListing?.files?.length || lookup.portable || busy)return;
    const n=generation;
    const button=$('[data-map="fetch-source"]');
    busy=true;if(button)button.disabled=true;
    show('Checking public source against the saved Git and SHA-256 hashes…');
    try {
      const files=[];
      for(const pin of projectListing.files) {
        const result=await request('comparisons/source',{sha256:pin.sha256});
        if(closed || n!==generation)return;
        if(result.sha256!==pin.sha256 || await digest(result.text)!==pin.sha256)
          throw Error('The downloaded file differs from the saved input.');
        const data=new TextEncoder().encode(result.text);
        files.push({name:baseName(pin.path),webkitRelativePath:pin.project.split('/')[1]+'/'+pin.path,
          size:data.byteLength,arrayBuffer:async()=>data.buffer});
      }
      const {project}=await openFolder(files,lookup,{forceSource:true});
      if(closed || n!==generation)return;
      if(reference)history.replaceState(null,'','#reproduce/local');
      await load(project,0,'Checked '+files.length+' public file'+(files.length===1?'':'s')+' at '+projectListing.revision.slice(0,10)+'. Source inspection only.');
      if(reference && !closed && p===project)checkMap(reference);
    } finally {
      if(button)button.disabled=false;
      if(n===generation)busy=false;
    }
  }
  function play(){
    off();playing=true;index=0;
    function tick(){
      select(path);
      if(index===stepCount()-1)playing=false;
      render();
      if(playing)timer=setTimeout(()=>{++index;tick();},1600);
    }
    tick();
  }
  function menu(title,html) {
    modal(title,'<div class="pm-menu-dialog">'+html+'</div>');
    const box=dlg.querySelector('.pm-menu-dialog');
    box.addEventListener('click',event=>{
      const target=event.target.closest('[data-map]');
      if(!target)return;
      event.preventDefault();
      if(!['extension','pair-copy','share','receipt','run-fetch'].includes(target.dataset.map))dlg.close();
      action(target).catch(fail);
    });
  }
  async function pairing(){
    if(!lookup.portable && !paired) {
      paired=await editorPair.start();
      if(!paired || closed)return;
      follow=true;editorNote='Waiting for VS Code…';render();
    }
    menu('Follow VS Code',`<p>${lookup.portable?'Start <code>node hub.mjs serve</code> in the Hub source folder and open the address it prints. Pairing requires the local server.':'Use a trusted local project in desktop VS Code. Open the same root folder in both apps.'}</p>
      <ol><li>${btn('extension','Download extension','download')} Choose <b>Extensions → … → Install from VSIX</b> in VS Code.</li>
      <li>Open a C or C++ file. Run <b>QNX Hub: Follow Active File</b> from the command palette. ${paired?'Paste this pairing code.':''}</li></ol>
      ${paired?`<div class="pm-pair-code"><code>${esc(paired)}</code>${btn('pair-copy','Copy','copy')}</div>`:''}
      <p>Use the map’s pop-out button to keep it above VS Code in a supported desktop browser. Stepping in the debugger follows the editor’s selection. Values in a replay come from the labeled test.</p>
      <p>The extension sends relative path and text fingerprints, line number and edit status for this folder to 127.0.0.1. It sends no source text or debugger values.</p>
      ${paired?btn('stop-pair','Disconnect VS Code','x'):''}`);
  }
  async function share(){
    const project=p;
    const base=p.id==='display'?new Uint8Array(await (await request('repairs/kit')).arrayBuffer()):undefined;
    download('QNX-Hub-'+project.id+'-test.zip',reproductionKit(project,lookup.kit,base));
    show('Both versions and the test are in the ZIP. Start with START-HERE.md.');
  }
  async function runHost(fetchSource=false){
    if(busy)return;
    const n=generation;
    busy=true;run='';note=fetchSource?'Fetching pinned public inputs from GitHub…':'Compiling both versions in temporary folders…';
    render();
    try{
      const result=await request('comparisons/run',{project:p.id,...(fetchSource?{fetch:true}:{})});
      if(closed || n!==generation)return;
      const matches=checkReturn(p,result);
      note='';
      run=result.system+' host · '+(fetchSource?'GitHub files checked · ':'')+
        (matches.every(Boolean)?'Both versions reproduced, including the earlier failure.':
          'Output differs for '+versions.filter((_,i)=>!matches[i]).join(' and ')+'. View the host report.');
      menu('Host test results',`<p>${esc(run)}</p><p>${p.id==='phila'?'This test runs the alarm decision code with simulated input.':'This test uses a simulated bus on this computer. The saved QNX guest results are unchanged.'}</p>
      ${result.cases.map((c,i)=>`<details><summary>${versions[i]} · ${c.rows.length} observations · ${matches[i]?'matches':'differs'}</summary><pre>${esc(c.rows.join('\n'))}</pre></details>`).join('')}
      <button type="button" class="blue" id="pm-save-host">Save host report</button>`);
      dlg.querySelector('#pm-save-host').onclick=()=>download('hub-'+p.id+'-host.json',new Blob([JSON.stringify(result,null,2)+'\n'],{type:'application/json'}));
    } finally {
      if(!closed && n===generation){busy=false;render();}
    }
  }
  async function action(el) {
    const act=el.dataset.map;
    if(act==='min'){
      const min=panel.classList.toggle('pm-min');
      el.setAttribute('aria-expanded',String(!min));return;
    }
    if(act==='pop')return windowState.open();
    if(act==='dock')return windowState.dock();
    if(act==='follow'){
      follow=!follow;
      if(follow)focus=path;
      if(paired && lastFocus)onFocus(lastFocus);
      render();return;
    }
    if(act==='play' && !playing)return play();
    off();
    if(act==='play')return render();
    if(act==='impact') {
      impact=panel.contains(el)?!impact:true;
      render();
      if(!panel.classList.contains('pm-detached') && !panel.classList.contains('pm-floating'))
        panel.scrollIntoView?.({block:'nearest'});
      return;
    }
    if(act==='caller') {
      impact=false;focus=el.dataset.path;select(focus);render();return;
    }
    if(act==='navigate') {
      const fromOverview=!!el.closest('.pm-proof');
      focus=el.dataset.path;select(focus,+el.dataset.line);render();
      if(fromOverview)$('.pm-layout').scrollIntoView?.({block:'start'});
      return;
    }
    if(act==='changed') {
      const next=el.dataset.path;
      if(!Object.hasOwn(active().files,next))side=1-side;
      focus=next;select(next);render();$('.pm-layout').scrollIntoView?.({block:'nearest'});return;
    }
    if(act.startsWith('side-'))return chooseSide(+act.slice(5));
    if(act==='undo'){
      chooseSide(original);
      show('Restored '+versions[original]+'. The original folder was never changed.');
      return;
    }
    if(act.startsWith('step-')){
      index=+act.slice(5);select(path);render();return;
    }
    if(act==='file' || act==='up' || act==='down' || act.startsWith('line-')){
      const target=el.dataset.path||(act.startsWith('line-')?focus:path);
      if(act==='file' && el.closest('.pm-node'))focus=target;
      const length=(active().files[target]??p.driver).split('\n').length;
      select(target,act==='up'?Math.max(1,line-10):act==='down'?Math.min(length,line+10):
        act.startsWith('line-')?+act.slice(5):null);
      render();return;
    }
    if(act==='show-sources')return menu('Open an existing project',sourceMenu(p,lookup));
    if(act==='fetch-source')return inspectListing();
    if(act==='some-files') {
      comparison=false;
      return chooseFile('.c,.h,.cc,.cpp,.hpp,.hh,.cxx,.hxx,.ipp,.inl,.tpp,.inc,.ixx,.cppm',readFolder,true);
    }
    if(act.startsWith('switch-')){
      const next=act.slice(7);
      if(location.hash==='#reproduce/'+next)return load(lookup[next]);
      location.hash='#reproduce/'+next;return;
    }
    if(act==='read-map')return readShared();
    if(act==='check-map')return checkMap(sharedMap.note);
    if(act==='fetch-map')return inspectListing(sharedMap.upstream,sharedMap.note);
    if(act==='save-map'){
      const ref=exportNote=mapNote(active(),path,line);
      return menu('Share this source location',`<p><b>${esc(path)}</b> · Line ${ref.line}</p>
        <p>The JSON includes relative file names, SHA-256 fingerprints and the selected line. It leaves out file contents, test results and editor pairing details. File names may reveal private information.</p>
        <p>The next developer can choose <b>Get source → Open shared map</b> and check a copy of the same files.</p>
        ${btn('export-map','Download map JSON','download','blue')}`);
    }
    if(act==='export-map'){
      return download('qnx-hub-map.json',new Blob([JSON.stringify(exportNote,null,2)+'\n'],{type:'application/json'}));
    }
    if(act==='folder' || act==='compare' || act==='map-folder'){
      comparison=act==='compare';
      folderNote=act==='map-folder'?sharedMap.note:undefined;
      const input=$('.pm-folder');input.value='';input.click();return;
    }
    if(act==='run'){
      if(!lookup.portable)return runHost();
      return menu('Run both versions locally',`<p>This offline page replays saved observations. Use the test ZIP to compile both versions with Node.js 22.14+ and a C compiler on macOS or Linux.</p>
        ${btn('share','Download test ZIP','download','blue')}<p>Extract the files and open <b>START-HERE.md</b>. Or run this command from a Hub checkout.</p>
        <pre>node scripts/reproduce.mjs ${p.id}</pre>
        <p>Append <code>--fetch</code> to check the pinned GitHub files first. Use <code>--json</code> to save the report.</p>
        ${btn('receipt','Check host report','fileup')}`);
    }
    if(act==='run-fetch'){dlg.close();return runHost(true);}
    if(act==='receipt'){
      dlg.close();
      return chooseFile('.json',async ([file])=>{
        if(file.size>65536)throw Error('Choose a report under 64 KiB.');
        const matches=checkReturn(p,JSON.parse(await file.text()));
        show(matches.every(Boolean)?'Imported host observations match both versions. Origin unverified.':'The imported host observations differ.');
      });
    }
    if(act==='copy'){
      download(p.id+'-'+versions[side].toLowerCase()+'.zip',snapshot(p,side));
      show('Saved the selected test inputs and license. Extract the ZIP to open them in VS Code.');
      return;
    }
    if(act==='share')return share();
    if(act==='pair')return pairing();
    if(act==='extension')return download('QNX-Hub-Companion.vsix',await request('companion.vsix'));
    if(act==='pair-copy'){
      try{await navigator.clipboard.writeText(paired);el.textContent='Copied';}
      catch{window.getSelection()?.selectAllChildren(dlg.querySelector('.pm-pair-code code'));el.textContent='Copy selected text';}
      return;
    }
    if(act==='stop-pair'){
      editorPair.stop();clearEditor();note='VS Code disconnected.';render();return;
    }
    if(act==='tests')return showTests(active().files);
    if(act==='list')return listProject();
    if(act==='junit')return showReports();
  }
  const clicked=event=>{
    const target=event.target.closest('[data-map]');
    if(!target || target.disabled)return;
    // Rendering replaces the button before the same click reaches the page.
    // Its original path still tells us whether the movable panel handled it.
    if(event.currentTarget===root && event.composedPath().includes(panel))return;
    event.preventDefault();
    action(target).catch(fail);
  };
  async function init(){
    lookup=await request('comparisons');
    if(!root.isConnected || closed)return;
    root.innerHTML=`<header class="pm-bar">
      <nav class="pm-selector" aria-label="Project"></nav>
      <div class="pm-bar-actions">${btn('show-sources','Get source','repo')}${btn('folder','Open folder','folder')}<span class="pm-connection"></span></div>
      <input hidden type="file" class="pm-folder" webkitdirectory multiple aria-label="Project folder">
    </header>
    <div class="pm-intro"><span class="pm-kicker"></span><h1 class="pm-title"></h1><p class="pm-lede"></p></div>
    <div class="pm-layout">
      <div class="pm-code"><div class="pm-editor"></div><div class="pm-caption"></div></div>
      <div class="pm-slot"><div class="pm-place">${symbol('layers',36)}<p>Project map is floating</p>${btn('dock','Bring map back','back')}</div></div>
    </div>
    <div class="pm-toolbar"></div><p class="pm-notice"></p><div class="pm-status" role="status"></div>
    <div class="pm-proof"></div><div class="pm-bottom"></div>`;
    const slot=$('.pm-slot');
    slot.append(panel);
    windowState=mapWindow(panel,slot,notify);
    panel.addEventListener('click',clicked);
    root.addEventListener('click',clicked);
    root.onchange=e=>{
      const target=e.target;
      if(target.classList.contains('pm-folder')){
        if(target.files.length)readFolder([...target.files],folderNote).catch(fail);
        return;
      }
      off();
      if(target.dataset.mapInput==='mode'){mode=+target.value;index=mode?3:2;select(path);}
      if(target.dataset.mapInput==='file')select(target.value);
      render();
      root.querySelector('[data-map-input="'+target.dataset.mapInput+'"]')?.focus({preventScroll:true});
    };
    if(id==='local') {
      $('.pm-layout').hidden=true;
      $('.pm-bar-actions').hidden=true;
      $('.pm-selector').innerHTML='<a href="#registry">Marketplace</a><a href="#reproduce/display">Try LCD display</a><a href="#reproduce/phila">Bedside monitor</a>';
      $('.pm-kicker').textContent=listing?'From the marketplace':'Local source';
      $('.pm-title').textContent=listing?listing.name:'Open a C or C++ project';
      document.title=$('.pm-title').textContent+' · Project map · QNX Hub';
      $('.pm-lede').textContent='Choose an extracted folder to follow includes and QNX calls in the map. For large projects, select the component you want to inspect.';
      const source=listing?.source.split('/tree/')[0];
      $('.pm-proof').innerHTML=`${listing?`<p>${link(source+'/archive/'+listing.revision+'.zip','Get source ZIP · '+listing.revision.slice(0,10))} · ${link(listing.source,'Check the project and license')}</p>`:''}
        ${listing?.files?.length?`<section class="pm-upstream">
          ${listing.layout?`<h2>Check the cockpit folder layout</h2>
          <p>Compare nine source files with the project’s Momentics instructions. See which programs use the same headers, then jump to the pulse receiver. This is a source comparison.</p>
          <details><summary>Nine pinned files</summary>`:'<h2>Files used to suggest tests</h2>'}
          ${listing.files.map(pin=>`<p>${link(source+'/blob/'+listing.revision+'/'+pin.path,pin.path)}</p>`).join('')}
          ${listing.layout?'</details>':''}
          ${lookup.portable?'<p>Open the downloaded files below or start the local Hub server to fetch them directly.</p>':
            `<p>Read just these files from GitHub into this tab. Hub verifies each Git object and SHA-256 before showing the code. No project scripts run.</p>
            ${btn('fetch-source','Fetch and map from GitHub','repo','blue')}`}
        </section>`:''}
        <div class="pm-links">${btn('folder','Open folder','folder','blue')}${btn('some-files','Choose source files','file')}${btn('read-map','Open shared map','fileup')}</div>
        <p>Up to 100 C or C++ files, 1 MiB per file and 4 MiB in total. Individual file selections use names only. Select a folder for full relative paths and VS Code pairing.</p>
        <p>Files stay in this tab. Only exact matches to a supported test can open a recording. A project listing alone supplies no results.</p>`;
    } else await load(id==='display'?lookup.display:lookup.phila);
  }
  init().catch(e=>{if(!closed)root.textContent='Could not open the project map. '+e.message;});
  return ()=>{closed=true;++generation;off();editorPair.stop();windowState?.dispose();};
}

import {reviewReturn} from './review-return.mjs';
const el = id => document.getElementById(id);
const key = document.querySelector('meta[name=hub-session]').content;
const labels = {
  upstream: 'Upstream', pr3: 'PR #3', library: 'Library only',
  clients: 'Apps only', direct: 'Library + apps', checked: 'With wrapper',
};
const shortNames = ['Base','PR #3','Lib','Apps','Both','Full'];
const changes = {
  upstream: 'Original QNX sample sources. The cleanup helper computes an error but always returns success.',
  pr3: 'The proposed recovery patch releases the lock and clears the descriptor. Its cleanup function still returns zero.',
  library: 'PR #3 plus one changed return statement. The three PCF8591 programs already check the result.',
  clients: 'PR #3 plus three application edits. Checking the result alone fails because the library returns zero.',
  direct: 'PR #3 with the library fix and three application edits. A seventh sample exposed an extra layer that discards the error.',
  checked: 'The additional checked wrapper returns the cleanup status to the controller. The old void function remains available to existing callers.',
};
let report, selected = 'direct', id = 8, previous = 'direct', fresh = false;
const text = (name, value) => { el(name).textContent = value; };
const node = (name, content, cls) => {
  const n = document.createElement(name);
  n.textContent = content;
  if (cls) n.className = cls;
  return n;
};
function message(value, error = false) {
  text('status', value);
  el('status').classList.toggle('error', error);
}
async function api(path = '', post = false) {
  const res = await fetch('/api/patch' + path, {
    method:post ? 'POST' : 'GET',
    headers:{'X-QNX-Hub':key, ...(post ? {'Content-Type':'application/json'} : {})},
    body:post ? '{}' : undefined,
  });
  if (!res.ok) throw Error((await res.json()).error);
  return path === '/kit' ? res.blob() : res.json();
}
function link(file, line, label) {
  const a = node('a', label + ' ↗');
  a.href = report.refs[file] + '#L' + line;
  a.target = '_blank';
  a.rel = 'noopener';
  return a;
}
function step(title, value, where, style) {
  const block = node('div', '', 'step ' + style);
  block.append(node('span',title), node('strong',value),
    typeof where === 'string' ? node('span',where,'where') : where);
  if (el('chain').children.length) el('chain').append(node('i','','connector'));
  el('chain').append(block);
}
function download(blob, name) {
  const url=URL.createObjectURL(blob);
  const a=node('a',''); a.href=url; a.download=name; a.click();
  setTimeout(()=>URL.revokeObjectURL(url),10000);
}
function current() { return report[el('target').value]; }
function paint() {
  const run = current(), mode = el('mode').value, fault = el('fault').value;
  const failed = fault === 'failed';
  const rows = run.rows.filter(r=>r.mode===mode && r.close===fault);
  const at = (v, i) => rows.find(r => r.id === i && r.variant === v);
  const picked = at(selected,id), sample = report.samples.find(s=>s.id===id);
  const passed = row => ['clean','reported'].includes(row.result);
  const hits = v => rows.filter(r=>r.variant===v && passed(r)).length;
  const controls = run.rows.filter(r=>r.close==='clean');
  const wrapper = id === 8;
  const baseline = selected === 'upstream';
  text('platform', (run.target==='qnx' ? 'Guest recording' : fresh ? 'Fresh host run' : 'Recorded host run') + ' · ' + run.platform);
  text('native',report.guestError?'Local run rejected · using bundled recording':
    run.target==='qnx'?(run.provenance==='local'?'Local recording':'QEMU · 168 observations')+' · simulated bus':'Host · simulated bus');
  text('stage',sample.name + '  /  ' + labels[selected]);
  text('return-path','View path for ' + sample.name + ' ↑');
  text('answer', failed ? passed(picked) ? 'The application reported the failure.' :
    'The close failed. The app reported success.' : 'The application exited cleanly.');
  text('swap-name', selected==='checked' ? 'Compare with ' + labels[previous] : 'Show wrapper fix');
  text('score',hits(selected)+' of '+report.samples.length+(failed?' reported the error':' exited cleanly'));
  el('bars').replaceChildren(...report.samples.map(s=>node('i','',passed(at(selected,s.id))?'pass':'fail')));
  el('chain').replaceChildren();
  step('01  /  Close',failed?'EBADF':'OK',mode==='os'?'OS · /dev/null':'Simulated I/O','');
  step('02  /  Library','return ' + picked.cleanup,
    link(baseline?'upstream.c':'pr3.c',baseline?291:296,'Original return'),
    picked.result==='library'?'miss':'');
  step(wrapper?'03  /  Wrapper':'03  /  Caller',
    wrapper ? (selected==='checked'?'return '+picked.cleanup:'void') :
      [1,5,6].includes(id) || ['direct','checked','clients'].includes(selected) ? 'checked':'ignored',
    wrapper ? link('pca9685.c',119,'pca9685.c:119') : link(sample.file,sample.line,'Call · L'+sample.line),
    picked.result==='caller'?'miss':'');
  step('04  /  Program','exit ' + picked.exit,link(sample.file,sample.line,'Original main'),passed(picked)?'hit':'miss');
  text('explain', !failed ? 'The same program ran with a successful close. Switch to Forced error to test the failure path.' :
    picked.result==='library' ? 'The library returned zero. Even a caller checking every return value would miss this failure.' :
    picked.result==='caller' ? (wrapper ? 'The wrapper discarded the error code (−4). A supervisor watching the program’s exit code would see success.' :
      'The application ignored the cleanup result and returned zero. The error stopped at the call site.') :
    (wrapper ? 'The checked wrapper passed −4 to the controller. The controller returned 1 so a supervisor can see the failure.' :
      'The program checked the nonzero cleanup result and returned 1. A supervisor can see the failure.'));
  const head=node('tr','');
  head.append(node('th',failed?'Errors reported':'Clean exits'));
  for (const v of report.variants) {
    const th=node('th','',v===selected?'on':'');
    th.append(node('span',labels[v],'long'),node('span',shortNames[report.variants.indexOf(v)],'short'));
    th.title=labels[v];
    th.scope='col'; th.append(node('b',hits(v)+'/'+report.samples.length)); head.append(th);
  }
  el('heads').replaceChildren(head);
  el('results').replaceChildren();
  for (const s of [...report.samples].sort((a,b)=>Number(b.id===8)-Number(a.id===8))) {
    const tr=node('tr','',id===s.id?'selected':'');
    const th=node('th',s.name); th.scope='row'; tr.append(th);
    for (const v of report.variants) {
      const row=at(v,s.id), td=node('td',''), b=node('button','',passed(row)?'pass':'fail');
      b.append(node('span','exit ','long'),String(row.exit));
      b.setAttribute('aria-pressed',String(v===selected && s.id===id));
      b.setAttribute('aria-label',s.name+', '+labels[v]+', exit '+row.exit+', '+(passed(row)?'pass':'miss'));
      b.onclick=()=>{
        if(v!=='checked') previous=v;
        selected=v;
        id=s.id;
        paint();
        el('results').querySelector('[aria-pressed=true]').focus({preventScroll:true});
      };
      td.append(b);tr.append(td);
    }
    el('results').append(tr);
  }
  el('legend').replaceChildren(node('span',failed?'Reported':'Clean exit','pass'));
  if(failed)el('legend').append(node('span','Missed','fail'));
  text('detail',changes[selected]);
  el('sources').replaceChildren(link(sample.file,sample.line,'Application'),link(baseline?'upstream.c':'pr3.c',baseline?280:285,'Library'));
  if (wrapper) el('sources').append(link('pca9685.c',110,'Wrapper'));
  el('patches').replaceChildren();
  for (const { name,diff } of report.edits) {
    const details=node('details','');
    details.append(node('summary',name),node('pre',diff));el('patches').append(details);
  }
  text('scope',mode==='os'?'The operating system closes a private /dev/null descriptor. Closing it again produces EBADF. Bus traffic, timing and locks are simulated.' :
    'The harness simulates both close outcomes, bus transfers, timing and lock operations.');
  text('control',controls.filter(passed).length+'/'+controls.length+' clean controls passed across both modes. This process made '+picked.calls+' simulated bus calls and one cleanup attempt.');
  text('digest','Test SHA-256 · '+run.digest+(run.receipt?' · Run SHA-256 · '+run.receipt:''));
}
function show(data) {
  report=data;
  el('target').querySelector('[value=guest]').disabled=!report.guest;
  el('target').value=fresh?'host':'guest';
  paint();
  el('panel').hidden=false;
  el('repeat').disabled=el('kit').disabled=false;
}
el('return-path').onclick=()=>{
  document.querySelector('.story').scrollIntoView({block:'start'});
  el('answer').focus({preventScroll:true});
};
el('swap').onclick=()=>{selected=selected==='checked'?previous:'checked';paint();};
for(const key of ['mode','fault','target']) el(key).onchange=paint;
el('csv').onclick=()=>{
  const run=current();
  const keys=['variant','id','mode','close','calls','cleanup','exit','result'];
  const lines=['target,platform,digest,sample,'+keys.join(',')];
  for(const row of run.rows) lines.push([run.target,run.platform,run.digest,
    report.samples.find(s=>s.id===row.id).name,...keys.map(k=>row[k])].join(','));
  download(new Blob([lines.join('\n')+'\n'],{type:'text/csv'}),'QNX-Patch-'+run.target+'.csv');
};
el('repeat').onclick=async()=>{
  el('repeat').disabled=true;
  message('Compiling the pinned C programs and checking their exit codes on this host…');
  try {
    const data=await api('/run',true);
    fresh=true;
    show(data);
    message('Completed 168 host runs. All expected failures and clean controls reproduced.');
  } catch(e) { message(e.message+' The previous results remain on screen.',true); }
  finally { el('repeat').disabled=false; }
};
el('kit').onclick=async()=>{
  try {download(await api('/kit'),'QNX-Patch-Check.zip');}
  catch(e) {message(e.message,true);}
};
el('get').onclick=()=>el('kit').click();
function accept(data,origin) {
  const results=reviewReturn(data,report.testID);
  const box=node('div','','revisions');
  const sample=id=>report.samples.find(s=>s.id===id).name;
  for(const row of results){
    const item=node('div','',row.pass?'preserved':'lost');
    item.append(node('b',row.name),node('strong',row.pass?'Pass':'Fail'),node('div',row.reported+'/14 errors reported · '+row.clean+'/14 clean'));
    const details=node('small',row.source.slice(0,12)+' · source SHA-256');details.title=row.source;
    item.append(details);
    if(data.kind==='checkout')for(const e of [...row.misses,...row.dirty])
      item.append(node('div',sample(e.id)+' · '+e.mode+' · cleanup '+e.cleanup+' · exit '+e.exit));
    box.append(item);
  }
  const summary=data.kind==='rehearsal'?'The later edit still called the checked wrapper but threw away its result. Only the PCA9685 sample failed, once in each mode.':
    results[0].pass?'The checkout met the exit policy in both modes.':'Review the failing application paths above.';
  const detail=node('p',summary);
  const originLine=node('small',origin+' · '+data.target+' · '+(data.kind==='rehearsal'?'Local rehearsal · ':'')+'Host results only. The file cannot authenticate its author.');
  el('review-output').replaceChildren(box,detail,originLine);
  text('review-error','');
}
el('example').onclick=()=>accept(report.rehearsal,'Included example');
el('choose').onclick=()=>el('import').click();
el('import').onchange=async e=>{
  const f=e.target.files[0]; e.target.value='';
  if(!f)return;
  try {
    if(f.size>32000)throw Error('Select a review.json smaller than 32 KB.');
    accept(JSON.parse(await f.text()),'Imported result');
  }catch(err){text('review-error','Result rejected. '+(err instanceof SyntaxError?'Choose a valid review.json.':err.message)+' Earlier results are unchanged.')}
};
try {show(await api());message('');}
catch(e) {message('Could not verify the recording. '+e.message,true);}

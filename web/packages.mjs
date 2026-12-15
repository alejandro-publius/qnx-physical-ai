import snapshot from './package-index.json' with {type:'json'};
import {ports} from './port-catalog.mjs';

const byName=new Map();
for(const [name,version,origin,license,refs] of snapshot.rows) {
  if(!byName.has(name))byName.set(name,[]);
  for(const [index,revision] of refs) {
    const source=snapshot.sources[index],commit=snapshot.commits[revision];
    const path=source.group+'/'+origin+'/APKBUILD';
    byName.get(name).push({source,origin,version,license,commit,path,
      recipe:commit?'https://github.com/qnx-ports/aports/blob/'+commit+'/'+path:null});
  }
}
export const packages=[...byName.keys()].sort();
const releases=[...new Set(snapshot.sources.map(s=>s.release))];
const cpus={x86_64:'x86-64',aarch64:'Arm64'};
const list=rows=>[...new Set(rows.map(r=>r.version))].join(', ');
const kitFor=name=>ports.find(p=>p.packageName===name);
const short=n=>n.toLocaleString('en-US');
export function packageComparison(name,arch) {
  if(!byName.has(name) || !Object.hasOwn(cpus,arch))throw Error('Unknown package or target.');
  return releases.map(release=>{
    const rows=byName.get(name).filter(r=>r.source.arch===arch && r.source.release===release);
    return {release,rows,versions:list(rows)};
  });
}
export function findPackages(query) {
  const q=query.toLowerCase().trim(),words=q.split(/\s+/).filter(Boolean);
  if(!q)return packages;
  const score=name=>name.toLowerCase()===q?2:name.toLowerCase().startsWith(q)?1:0;
  return packages.filter(name=>byName.get(name).some(r=>{
    const description=[name,r.origin,r.version].join(' ').toLowerCase();
    return words.every(word=>description.includes(word));
  })).sort((a,b)=>score(b)-score(a));
}

export function packageNote(name,arch) {
  const comparison=packageComparison(name,arch);
  const lines=['# '+name+' on '+cpus[arch],'',
    'QNX package indexes captured '+snapshot.date+'. This comparison describes listings only. It does not establish compatibility or a passing test.',
    'An absent entry means this name was missing from the two indexes checked for that release and CPU.'];
  for(const {release,rows} of comparison) {
    lines.push('','## QNX '+release,'');
    if(!rows.length)lines.push('No listing in core or extra.');
    for(const r of rows)lines.push('- '+name+' '+r.version+' · '+r.source.group+' · origin '+r.origin+' · license field '+r.license,
      '  '+(r.recipe?'Recipe lookup at index revision '+r.recipe:'The index did not provide a clean recipe revision.'));
    for(const src of snapshot.sources.filter(s=>s.release===release && s.arch===arch))
      lines.push('','- '+src.url,'  SHA-256 '+src.sha256);
  }
  lines.push('','## Reproduction','','- Board or guest and image','- Library version actually loaded',
    '- Test command','- Expected behavior','- Observed behavior','- Link to the test or report','',
    'QNX ports and build recipes · https://github.com/qnx-ports/aports','');
  return lines.join('\n');
}

const dashboard='https://oss.qnx.com/';
const contribute='https://qnx.github.io/codelabs/qnx-oss-self-hosted-contribution-guidelines/index.html';
export function showPackages({main,h,I,download,options}) {
  const params=new URLSearchParams(options);
  let selected=byName.has(params.get('name'))?params.get('name'):'libcurl';
  let arch=Object.hasOwn(cpus,params.get('arch'))?params.get('arch'):'x86_64';
  const ext=(url,name)=>`<a href="${h(url)}" target="_blank" rel="noopener noreferrer">${h(name)} ${I('external',13)}</a>`;
  document.title='QNX packages · QNX Hub';
  main.innerHTML=`<article class="pkg">
    <div class="e-trail"><a href="#registry">Marketplace</a><span>/</span><a href="#libraries">Libraries</a><span>/</span>QNX packages</div>
    <h1>Which version ships for my target?</h1>
    <p>Search ${short(packages.length)} package names in QNX’s core and extra indexes. Snapshot from <time>${snapshot.date}</time>.</p>
    <div class="pkg-filters">
      <label>Package, source or version<input type="search" id="pkg-search" placeholder="Try sqlite, libpng or 8.23.0" maxlength="100" autocomplete="off"></label>
      <div role="group" aria-label="Target CPU">${Object.entries(cpus).map(([k,v])=>`<button type="button" data-cpu="${k}">${v}</button>`).join('')}</div>
    </div>
    <div class="pkg-layout">
      <aside><div class="pkg-found" role="status"></div><div class="pkg-list"></div></aside>
      <section class="pkg-details" aria-label="Package comparison"></section>
    </div>
    <footer>${ext(dashboard,'QNX open source dashboard')} ${ext('https://github.com/qnx-ports/aports','QNX ports')} ${ext(contribute,'Contribute a package')} <a href="#reproduce/display">Try the project map ${I('arrow',15)}</a></footer>
  </article>`;
  const root=main.querySelector('.pkg'),field=root.querySelector('#pkg-search');
  const menu=root.querySelector('.pkg-list'),out=root.querySelector('.pkg-details');
  let matches=packages,shown=0;
  function drawDetails(){
    for(const b of root.querySelectorAll('[data-cpu]'))b.setAttribute('aria-pressed',String(b.dataset.cpu===arch));
    for(const b of menu.querySelectorAll('[data-name]'))b.setAttribute('aria-pressed',String(b.dataset.name===selected));
    if(!selected){
      out.innerHTML='<h2>No matches</h2><p>Try a shorter package or source name. These indexes cover two QNX releases.</p>';
      return;
    }
    const kit=kitFor(selected);
    const comparisons=packageComparison(selected,arch);
    const other=arch==='aarch64'?'x86_64':'aarch64';
    out.innerHTML=`<div class="pkg-title"><h2>${h(selected)}</h2>
      <button type="button" data-note>${I('download',16)} Save comparison</button></div>
      <p>${cpus[arch]} · Package listings only</p>
      <div class="pkg-releases">${comparisons.map(({release,versions,rows})=>`<article>
        <h3>QNX ${release}</h3>
        <strong>${h(versions || 'No listing')}</strong>
        ${!rows.length?'<p>Missing from core and extra for this CPU in this snapshot.</p>':rows.map(r=>`<p>${h(r.source.group)} / ${h(r.origin)}<br>License field · ${h(r.license)}</p>
        ${r.recipe?ext(r.recipe,'Look up recipe · '+r.commit.slice(0,8)):'<small>No clean recipe revision in the index.</small>'}`).join('')}
      </article>`).join('')}</div>
      <button type="button" class="pkg-other" data-cpu="${other}">${cpus[other]} · ${packageComparison(selected,other).map(x=>h(x.versions||'No listing')).join(' → ')} ${I('arrow',14)}</button>
      ${kit?`<section class="pkg-kit"><h3>Try the ${kit.name} test</h3>
        <p>${kit.description} Hub’s recorded run used QNX 8.0.0 on an x86-64 guest. The package builds above need their own test.</p>
        <a href="#project/${kit.id}">Open the C test and results ${I('arrow',14)}</a></section>`:
        '<p>Hub has no built-in test for this package. Include the version you actually ran when sharing a result. <a href="#port-review/mine">Compare your JUnit reports →</a></p>'}
      <details><summary>Source indexes and SHA-256</summary>
        <p>Hub reads published package metadata. Recipe links use the source name and Git revision recorded by the index. Check the recipe and license before reusing code.</p>
        ${snapshot.sources.filter(s=>s.arch===arch).map(s=>`<p>${ext(s.url,'QNX '+s.release+' · '+s.group+' · '+short(s.count)+' records')}
          <code>${s.sha256}</code></p>`).join('')}
      </details>`;
  }
  function more(){
    menu.querySelector('[data-more]')?.remove();
    const chunk=matches.slice(shown,shown+50);
    menu.insertAdjacentHTML('beforeend',chunk.map(name=>`<button type="button" data-name="${h(name)}" aria-pressed="${name===selected}">
      <span>${h(name)}</span>${kitFor(name)?'<small>C test</small>':I('arrow',14)}</button>`).join(''));
    shown+=chunk.length;
    if(shown<matches.length)menu.insertAdjacentHTML('beforeend','<button type="button" data-more>Show more</button>');
  }
  function drawMenu(){
    root.querySelector('.pkg-found').textContent=short(matches.length)+' '+(matches.length===1?'match':'matches');
    shown=0;
    menu.replaceChildren();
    more();
    menu.scrollTop=0;
    drawDetails();
  }
  function remember(){
    const params=new URLSearchParams({name:selected,arch});
    history.replaceState(null,'','#packages?'+params.toString());
  }
  field.oninput=()=>{
    matches=findPackages(field.value);
    selected=matches[0];
    drawMenu();
  };
  root.onclick=e=>{
    const b=e.target.closest('button');
    if(!b)return;
    if(b.hasAttribute('data-more')){more();return;}
    if(b.hasAttribute('data-note')){
      download('QNX-'+selected+'-'+arch+'.md',new Blob([packageNote(selected,arch)],{type:'text/markdown'}));return;
    }
    if(b.dataset.name)selected=b.dataset.name;
    if(b.dataset.cpu)arch=b.dataset.cpu;
    drawDetails();
    if(selected)remember();
  };
  // Keep the testable examples easy to find without hiding other packages.
  matches=[...new Set([selected,...ports.map(p=>p.packageName),...packages])];
  drawMenu();
}

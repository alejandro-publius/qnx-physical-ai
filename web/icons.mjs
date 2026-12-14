const shapes = {
  menu: 'M3 6h18M3 12h18M3 18h18',
  cube: 'M12 2 3 7v10l9 5 9-5V7L12 2zM3 7l9 5 9-5M12 12v10',
  genome: 'M5 3c0 10 14 8 14 18M19 3c0 10-14 8-14 18M6 5h12M6 19h12M8 8h8M8 16h8',
  back: 'M4 5v6h6M4 11a8 8 0 1 1 1 6',
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  book: 'M3 4q6-2 9 1 3-3 9-1v15q-6-2-9 1-3-3-9-1zM12 5v15',
  plus: 'M12 5v14M5 12h14',
  x: 'M5 5l14 14M5 19 19 5',
  down: 'm6 9 6 6 6-6',
  left: 'm14 6-6 6 6 6',
  arrow: 'M4 12h16m-7-7 7 7-7 7',
  up: 'm6 15 6-6 6 6',
  repo: 'M5 5a2 2 0 0 1 2-2h12v17H7a2 2 0 0 1 0-4h12M5 5v13M9 7h6',
  save: 'M6 3h12v18l-6-4-6 4z',
  copy: 'M8 8h12v13H8zM15 5V3H3v12h2',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6',
  filter: 'M3 7h5m4 0h9M3 17h11m4 0h3M8 4v6M16 14v6',
  history: 'M3 10a9 9 0 1 1 1.2 7M3 4v6h6M12 7v5l4 2',
  play: 'M7 4v16l13-8z',
  check: 'm4 12 5 5 11-11',
  match: 'M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4M2 12h20',
  file: 'M5 3h9l5 5v13H5zM14 3v5h5M9 13h6M9 17h4',
  fileup: 'M4 15v5h16v-5M12 16V3M7 8l5-5 5 5',
  download: 'M4 15v5h16v-5M12 3v13M7 11l5 5 5-5',
  branch: 'M6 3v12m0 0a3 3 0 1 0 .01 0M18 9a3 3 0 1 0-.01 0M18 9q0 9-9 9',
  stack: 'm2 7 10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2',
  mutex: 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3',
  pulse: 'M2 12h5l3-9 4 18 3-9h5',
  ipc: 'M3 8h17l-5-5M21 16H4l5 5',
  pipe: 'M4 3h6v10h10v7H8a4 4 0 0 1-4-4zM2 3h10M20 11v11',
  shm: 'M3 4h18v6H3zM3 14h18v6H3zM6 7h1M6 17h1M16 7h2M16 17h2',
  chip: 'M5 5h14v14H5zM9 9h6v6H9zM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3M19 9h3m-3 6h3',
  activity: 'M3 20h18M5 16V9m5 7V5m5 11v-4m5 4V3',
  builder: 'M3 3h7v6H3zM14 15h7v6h-7zM7 9v6q0 3 3 3h4m3-14v6m-3-3h6',
  terminal: 'm4 6 6 6-6 6M13 18h7',
  star: 'm12 2 3.1 6.5L22 9.6l-5 5 .95 7.1-5.95-3.4-6 3.4 1-7.1-5-5 6.9-1.1z',
  folder: 'M3 5h7l2 3h9v12H3z',
  info: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 11v5m0-9v.3',
  external: 'M9 5H4v15h15v-5M13 4h7v7M20 4 10 14',
};
export function icon(name, size = 18, fill = false) {
  return (
    '<svg aria-hidden="true" width="' +
    size +
    '" height="' +
    size +
    '" viewBox="0 0 24 24" fill="' +
    (fill ? 'currentColor' : 'none') +
    '" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' +
    (shapes[name] || shapes.stack) +
    '"/></svg>'
  );
}

// Shared navigation. Route links work across the multi-page viewer and the
// hash-routed main workspace. The offline viewer has no navigation dependency.
export function mountNavigation(page, { bedside = false } = {}) {
  const bar = document.querySelector('[data-hub-nav]');
  if (!bar) return;
  const navGroups = [
    ['Marketplace', [
      ['registry','Explore projects','Find workflows by author or target','grid'],
      ['changes','Change review','Inspect a proposal or an accepted release','branch'],
      ['builder','Workflow builder','Compose a versioned workflow','builder'],
      ['runs','Run history','Compare reports and measurements','history'],
    ]],
    ['Verification', [
      ['address','Public source review','Compare 408 inputs across a QNX change','repo'],
      ['trace','QNX pulse trace','Follow a delayed alert through the kernel','pulse'],
      ['patch','Patch review','Trace a fix across seven programs','branch'],
      ['priority','Pulse priorities','Compare delivery policies','pulse'],
      ['pulse','Pulse review','Replay a delayed alert in 3D and C','pulse'],
      ['receiver','Receiver tests','Catch seven faults with five messages','activity'],
      ['release','Release replay','Compare recorded system behavior','pulse'],
    ]],
    ['Labs', [
      ['genome','Genome Lab','Inspect synthetic packet delivery','genome'],
      ['twins','Digital twins','View simulated lab instruments','cube'],
      ...(bedside ? [['bedside','Bedside handoff','Inspect a change of signal source','activity']] : []),
    ]],
  ];
  const guide = ['codelab','Codelab','Follow a guided first run','book'];
  const all = [['home','Home','The GitHub for QNX developers','stack'],...navGroups.flatMap(([,links])=>links),guide];
  const href = key => ['release','receiver','pulse','patch','trace','priority','twins'].includes(key) ? '/'+key+'.html' : '/#'+key;
  const entry = ([key,label,desc,glyph]) => `<a class="hub-entry" data-page="${key}" href="${href(key)}">
    ${icon(glyph,18)}<span><b>${label}</b><small>${desc}</small></span>${icon('arrow',14)}</a>`;
  const keyName = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl ';
  bar.insertAdjacentHTML('afterbegin',`<div class="mast-inner">
    <a class="hub-mark" href="/#home" aria-label="QNX Hub home"><img src="/icon.svg" alt="" width="31" height="31">QNX<span>Hub</span></a>
    <div class="hub-links" id="hub-links" role="navigation" aria-label="Main">
    ${navGroups.map(([title,links],i)=>`<div class="hub-group">
       <button class="hub-toggle" aria-expanded="false" aria-controls="hub-g${i}">${title}${icon('down',14)}</button>
       <div class="hub-menu" id="hub-g${i}" hidden>${links.map(entry).join('')}</div>
    </div>`).join('')}
    <a class="hub-guide" data-page="codelab" href="/#codelab">Codelab</a>
    </div>
    <button type="button" class="hub-find" aria-label="Find a tool" title="Find a tool (${keyName}K)">${icon('search',17)}<kbd>${keyName}K</kbd></button>
    <button type="button" aria-controls="hub-links" aria-expanded="false" class="hub-burger" aria-label="Toggle navigation">${icon('menu',21)}</button>
  </div>`);
  const inner=bar.querySelector('.mast-inner'), burger=bar.querySelector('.hub-burger');
  inner.insertBefore(bar.querySelector('.mast-tools'),burger);
  const area=bar.querySelector('.hub-links');
  const groups=[...area.querySelectorAll('.hub-toggle')];
  const expand=(item,open)=>{
    item.setAttribute('aria-expanded',String(open));
    if (item===burger) bar.classList.toggle('show-nav',open);
    else item.nextElementSibling.hidden=!open;
  };
  const close=()=>[burger,...groups].forEach(item=>expand(item,false));
  for(const item of groups) {
    item.onclick=()=>{
      const open=item.getAttribute('aria-expanded')!=='true';
      groups.forEach(other=>expand(other,open && other===item));
    };
    item.onkeydown=ev=>{
      if(ev.key!=='ArrowDown')return;
      ev.preventDefault();
      if(item.nextElementSibling.hidden)item.click();
      item.nextElementSibling.querySelector('a').focus();
    };
  }
  burger.onclick=()=>{
    if(bar.classList.contains('show-nav'))return close();
    expand(burger,true);
    groups[0].focus({preventScroll:true});
  };
  document.addEventListener('click',ev=>{
    const link = ev.target.closest('a');
    if (!bar.contains(ev.target) || link || ev.target.closest('.mast-tools,.hub-find')) close();
    if (link?.href === location.href && link.hash && !ev.defaultPrevented &&
        !ev.ctrlKey && !ev.metaKey && !ev.shiftKey && !ev.altKey) {
      const main = document.querySelector('main');
      main?.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    }
  });
  bar.addEventListener('focusout',ev=>{ if(ev.relatedTarget&&!bar.contains(ev.relatedTarget))close(); });
  bar.addEventListener('keydown',ev=>{
    if(ev.key!=='Escape')return;
    const active=groups.find(item=>!item.nextElementSibling.hidden);
    (active??burger).focus();
    if(active)expand(active,false);else close();
  });
  const search=document.createElement('dialog');
  search.className='hub-search';
  search.setAttribute('aria-label','Find a tool');
  search.innerHTML=`<div class="hub-query">${icon('search',20)}<input type="search" placeholder="Find a tool or workflow…" aria-label="Find a tool or workflow" autocomplete="off" autofocus><button type="button" aria-label="Close search">${icon('x')}</button></div>
    <div class="hub-options"></div><div class="hub-keys"><span>↑ ↓ Navigate</span><span>↵ Open</span><span>Esc Close</span></div>`;
  document.body.append(search);
  const input=search.querySelector('input'), list=search.querySelector('.hub-options');
  const token=document.querySelector('meta[name=hub-session]')?.content;
  if(!token) {
    input.placeholder='Find a tool…';
    input.setAttribute('aria-label','Find a tool');
  }
  let index=0, matches=[], workflows=[];
  const draw=()=>{
    const query=input.value.toLowerCase().trim();
    const filter=arr=>arr.filter(row=>row.slice(0,3).join(' ').toLowerCase().includes(query));
    const tools=filter(all), recipes=filter(workflows);
    list.innerHTML=tools.map(entry).join('');
    for (const [id,name,category] of recipes) {
      const a=document.createElement('a');
      a.href='/#workflow/'+encodeURIComponent(id);
      a.className='hub-entry';
      a.innerHTML=icon('terminal',18)+'<span><b></b><small></small></span>'+icon('arrow',14);
      a.querySelector('b').textContent=name;
      a.querySelector('small').textContent='Workflow · '+category;
      list.append(a);
    }
    matches=[...list.querySelectorAll('a')];
    if(!matches.length)list.innerHTML='<p role="status">No matches. Try “patch” or “lab”.</p>';
    index=0;list.scrollTop=0;matches[0]?.classList.add('highlight');
  };
  input.oninput=draw;
  search.addEventListener('close', () => {
    if (burger.getClientRects().length && !bar.querySelector('.hub-find').getClientRects().length) {
      burger.focus({preventScroll:true});
    }
  });
  search.querySelector('button').onclick=()=>search.close();
  search.onclick=e=>{if(e.target===search||e.target.closest('a'))search.close();};
  search.onkeydown=e=>{
    if(!matches.length)return;
    if(e.key==='Enter'&&e.target===input){e.preventDefault();matches[index].click();}
    if(['ArrowUp','ArrowDown'].includes(e.key)){
      e.preventDefault();input.focus();
      matches[index].classList.remove('highlight');
      index=(index+(e.key==='ArrowDown'?1:-1)+matches.length)%matches.length;
      matches[index].classList.add('highlight');
      matches[index].scrollIntoView({block:'nearest'});
    }
  };
  const open=async()=>{
    close();input.value='';draw();search.showModal();input.focus();
    if(!token || workflows.length)return;
    try {
      const response=await fetch('/api/catalog',{headers:{'X-QNX-Hub':token}});
      if(response.ok)workflows=(await response.json()).recipes.map(r=>[r.id,r.name,r.category]);
      if(search.open)draw();
    } catch { /* Tool links remain available if the catalog cannot be read. */ }
  };
  bar.querySelector('.hub-find').onclick=open;
  document.addEventListener('keydown',e=>{
    if(e.key.toLowerCase()==='k'&&(e.metaKey||e.ctrlKey)&&!document.querySelector('dialog[open]')){
      e.preventDefault();open();
    }
  });
  return current=>{
    close(); search.close();
    document.body.dataset.screen=current;
    area.querySelectorAll('[data-page]').forEach(a=>{
      if(current===a.dataset.page)a.setAttribute('aria-current','page');
      else a.removeAttribute('aria-current');
    });
    for(const group of groups)group.classList.toggle('is-current',!!group.nextElementSibling.querySelector('[aria-current]'));
  };
}
const standalone = globalThis.document?.querySelector('[data-hub-nav]')?.dataset.hubNav;
if (standalone && standalone !== 'workspace' && document.documentElement.dataset.portable !== 'true') {
  const update = mountNavigation(standalone);
  update(standalone);
}

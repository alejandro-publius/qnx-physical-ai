// Derive the first view from verified guest rows. Imports remain local text.
export function mountSamples({samples,recovery,field},kit){
  const $=id=>document.getElementById('s'+id),show=(id,value)=>{$(id).textContent=value};
  const make=(tag,value)=>{const n=document.createElement(tag);n.textContent=value;return n};
  const {table}=recovery;
  const minima=samples.map((_,i)=>smallest(table,i));
  const line=(mask,i)=>4+14*mask+2*i;
  const get=(mask,i)=>table[mask].rows[i];
  const hex=buf=>Array.from(new Uint8Array(buf),b=>b.toString(16).padStart(2,'0')).join('');
  const digest=async s=>hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)));
  const go=n=>n.scrollIntoView({block:'start'});
  const asBlob=text=>new Blob([text],{type:'text/plain;charset=utf-8'});
  let base=33,index=3,active=minima[index],pending=null;
  function rank(){
    const count=table[base].rows.filter(r=>r.failure===1).length;
    show('Title',({0:'All 7 samples exit 0 after a failed close',32:'All 7 samples still exit 0 after a failed close',33:'4 of 7 samples exit 0 after a failed close',63:'All 7 samples report the cleanup error'})[base]);
    show('Lead',({
      0:'The I²C service stopped before cleanup. Every sample reported success, and a second thread found the lock busy.',
      32:'PR #3 released the lock and cleared the handle. The library still returned success when the close failed.',
      33:'The I²C service stopped before cleanup. With both library fixes, 3 samples reported the error. The other 4 exited successfully despite the error.',
      63:'With checks in three callers and one wrapper, all clean runs exited 0. The test read from the new service after every failure.'
    })[base]);
    show('Count',count+' of 7 report');
    show('Hint','Mask '+base+' · '+table[base].rows.filter(r=>r.clean===0).length+' of 7 clean controls exit 0');
    document.querySelectorAll('[data-s-base]').forEach(n=>n.setAttribute('aria-pressed',String(+n.dataset.sBase===base)));
    $('Rows').replaceChildren(...[3,4,5,6,0,1,2].map(i=>{
      const r=get(base,i),n=make('button','');
      n.dataset.app=String(r.id);n.setAttribute('aria-pressed',String(i===index));
      const out=make('b','Exit '+r.failure);
      if(r.failure===1)out.className='s-report';
      const anchor=make('span','L'+line(base,i));
      n.title='Open apps.txt line '+line(base,i)+' and the minimum for '+samples[i].name;
      n.append(make('span',samples[i].name),out,make('span',r.next===73?'73':'Skip'),anchor);
      n.onclick=e=>{
        index=i;active=minima[i];rank();inspect();
        const btn=$('Rows').querySelector('[aria-pressed=true]');btn.focus({preventScroll:true});
        if(e.target===anchor)go($('Evidence'));
        else if(matchMedia('(max-width:900px)').matches)go(document.querySelector('.s-fix'));
      };
      return n;
    }));
  }
  function inspect(){
    const item=samples[index],m=minima[index],row=get(active,index);
    show('Name',item.name);
    const caller=m&30;
    show('Cause',caller?(item.id===8?'The wrapper drops the cleanup result. Return it through a checked helper and keep the existing API.':
      'Line '+item.line+' ignores the cleanup result. Check it before returning success.'):'This caller already checks cleanup. Both library edits are enough for this sample.');
    const choices=[[32,'Clear handle and unlock','PR #3'],[1,'Return cleanup error','PR #13']];
    if(caller)choices.push([caller,item.id===8?'Check wrapper result':'Check caller result','Hub']);
    $('Edits').replaceChildren(...choices.map(([bit,title,who])=>{
      const n=make('button','');n.dataset.bit=bit;n.setAttribute('aria-pressed',String(!!(active&bit)));
      n.append(make('span',title),make('em',who));
      n.onclick=()=>{active^=bit;inspect();$('Edits').querySelector('[data-bit="'+bit+'"]').focus({preventScroll:true})};
      return n;
    }));
    const pass=passesClient(row);
    $('State').dataset.pass=pass?'yes':'no';
    show('Verdict',pass?'Error reported · read restored':row.lock?'Lock busy · read skipped':'Failure hidden · exit 0');
    show('Mask','Mask '+active);
    $('Signals').replaceChildren(...['Cleanup '+row.error,'Exit '+row.failure,'Read '+(row.next||'skipped')].map(v=>make('span',v)));
    for(const id of ['Download','Patch'])$(id).disabled=!pass;
    show('Download',pass?'Download test kit':'Restore edits to download');
    const src=field.refs[index];
    show('Source',src.name+' ↗');$('Source').href=src.href;
    show('Compare',item.name+' · service exit');
    $('Lines').replaceChildren(...[[base,'Selected revision'],[active,'Your edit set']].map(([mask,label])=>{
      const r=get(mask,index),box=make('div','');
      box.append(make('b',label+' · apps.txt L'+line(mask,index)),make('code',r.raw[1]),
        make('span','Cleanup '+r.error+'  ·  Exit '+r.failure+'  ·  '+(r.lock?'Lock busy  ·  Read skipped':'Lock free  ·  Test read '+r.next)));
      return box;
    }));
    show('Code',field.patches[m]);
    $('Diff').querySelector('summary').textContent='View the smallest tested patch · mask '+m;
  }
  document.querySelectorAll('[data-s-base]').forEach(n=>n.onclick=()=>{base=+n.dataset.sBase;rank();inspect()});
  // A linked sensor replay opens the same upstream application in the older
  // service-exit experiment. Do not conflate its patch with the CRC policy.
  const fromSensor=document.getElementById('stNative');
  if(fromSensor)fromSensor.onclick=event=>{
    if(event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
    base=33;index=samples.findIndex(s=>s.id===7);
    active=minima[index];rank();inspect();
  };
  $('Reset').onclick=()=>{active=minima[index];inspect()};
  $('Log').onclick=()=>download(asBlob(field.apps),'apps.txt');
  $('Patch').onclick=()=>download(asBlob(field.patches[minima[index]]),'change.patch');
  for(const [id,to] of [['How','Guide'],['Show','Diff']])$(id).onclick=()=>{$(to).open=true;go($(to))};
  show('GuideText',field.guide);
  function status(kind,value){$('Feedback').dataset.kind=kind;show('Feedback',value)}
  // A previously shared result can never consume or replace an outstanding request.
  const newReview=r=>reviewSession(r,table,checkConsole,field.reference);
  async function bind(session,r,profile,seal){
    const observer=await digest(profile.observer.replaceAll('@TOKEN@',r.token).replaceAll('@ID@',r.id));
    const inputs=await digest(profile.template.replace('@OBSERVER@',observer));
    return session.bind(seal,observer,inputs);
  }
  function summarize(id,result,r){
    const m=r.mask;
    const trials=result.rows.filter(s=>s.split(' ')[2]==='1').map(s=>s.split(' ').map(Number));
    const blocks=[...new Set([0,33,m])].map(mask=>{
      const values=trials.find(v=>v[0]===mask);
      const box=make('div','');
      box.append(make('span',(mask===0?'Original':mask===33?'Both PRs':'Caller fixed')+' · '+mask),
        make('b','Exit '+values[8]),
        make('span','Cleanup '+values[7]+' · '+(values[10]?'lock busy':'read '+values[11])));
      return box;
    });
    $(id).replaceChildren(...blocks);$(id).hidden=false;
  }
  let replayNumber=0;
  async function replay(read){
    const seq=++replayNumber;
    $('Summary').hidden=true;
    try{
      const {request:r,build,serial}=await read();
      const profile=field.plans.find(p=>p.cpu===r.cpus);
      const i=samples.findIndex(s=>s.id===r.sample);
      requireMatch(profile && i>=0 && JSON.stringify(issueRun(profile.choices[i],r.token))===JSON.stringify(r),'Different plan, version or toolchain.');
      const session=newReview(r);
      await bind(session,r,profile,build);
      const result=session.accept(serial);
      if(seq!==replayNumber)return;
      const load=result.load?' · '+result.load.cycles+' FIFO worker cycles in '+(result.load.ms/1000).toFixed(3)+' s':'';
      show('Replay','Saved run · '+samples[i].name+' · '+r.cpus+' vCPU · '+result.count+'/88 rows · 46 matching executables'+load);
      $('Replay').dataset.kind='pass';summarize('Summary',result,r);
    }catch(e){if(seq===replayNumber){show('Replay','Could not verify the file. '+e.message);$('Replay').dataset.kind='error'}}
  }
  $('Two').onclick=()=>replay(()=>field.archives[0]);
  $('Four').onclick=()=>replay(()=>field.archives[1]);
  $('Read').onclick=()=>$('Record').click();
  $('Record').onchange=e=>{
    const f=e.target.files[0];e.target.value='';
    if(f)replay(async()=>{requireMatch(f.size<=32768,'Choose a checked record under 32 KiB.');return JSON.parse(await f.text())});
  };
  $('Download').onclick=()=>{
    if(active!==minima[index])return;
    const profile=field.plans.find(p=>p.cpu===+$('CPU').value);
    const r=issueRun(profile.choices[index],hex(crypto.getRandomValues(new Uint8Array(16))));
    const bundle=appendSelection(kit(),r,field.patches[r.mask]);
    pending={r,profile,client:samples[index].name,session:newReview(r)};
    download(bundle,'QNX-Sample-'+r.sample+'-'+r.token.slice(0,8)+'.zip');
    $('Return').hidden=false;$('Proof').hidden=true;
    show('Request',pending.client+' · '+r.cpus+' vCPU'+(r.cpus===4?' with load':'')+' · mask '+r.mask);
    show('Token','ID '+r.token.slice(0,12));
    $('LoadBuild').disabled=false;$('LoadRun').disabled=true;
    show('Binding','');show('Live','');$('Receipt').onclick=null;
    status('wait','Open build.json for this request. Downloading another kit replaces the request.');
    go($('Return'));
  };
  for(const mode of ['Build','Run']){
    const input=$(mode),btn=$('Load'+mode);
    btn.onclick=()=>input.click();
    input.onchange=async e=>{
      const file=e.target.files[0],state=pending;input.value='';if(!file||!state)return;
      try{
        requireMatch(file.size<=(mode==='Build'?16384:1048576),'File exceeds this test’s size limit.');
        const content=await file.text();
        if(state!==pending)return;
        if(mode==='Build'){
          const {r,profile}=state;
          const seal=JSON.parse(content),images=await bind(state.session,r,profile,seal);
          if(state!==pending)return;
          state.seal=seal;
          show('Binding','46 matching binaries · IFS '+images.ifs.slice(0,10)+' · disk '+images.disk.slice(0,10));
          btn.disabled=true;$('LoadRun').disabled=false;
          status('wait','The build manifest matches the request. Open console.log to verify the run.');
        }else{
          const result=state.session.accept(content);
          status('pass',result.count+' / 88 match. '+state.client+' passed all '+result.selected+' comparisons'+(result.load?' under load.':'.'));
          const faults=result.rows.filter(s=>s.split(' ')[2]==='1');
          show('Stats','Returned by QNX · '+state.client);summarize('VerifiedRows',result,state.r);
          show('Live',faults.join('\n'));
          $('Proof').hidden=false;btn.disabled=true;
          $('Receipt').onclick=()=>download(asBlob(JSON.stringify({request:state.r,build:state.seal,serial:result.block},null,2)+'\n'),'QNX-checked-'+state.r.token.slice(0,8)+'.json');
        }
      }catch(err){if(state===pending)status('error','Could not verify the file. '+err.message)}
    };
  }
  rank();inspect();
}

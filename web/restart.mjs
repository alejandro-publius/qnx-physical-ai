function mountRestart({logs,pinned,pins,code},kit,lesson){
 const $=key=>document.getElementById('r-'+key);
 const presets=logs.map(text=>readGuest(text,pinned));
 const lets=['ID first','Work first','One record'];
 const labels={I:'Before work',T:'Partial write',Q:'Job saved',R:'Before reply',C:'Reply'};
 const meta={I:'The receiver exits before writing the job. With the ID recorded first, the next worker can mistake the empty queue for a success.',
 T:'The process exits after writing only 7 of 16 bytes. The replacement discards the unfinished tail. A separate ID marker can survive.',
 Q:'The job is complete. The worker exits before it can reply or write a separate ID afterward. The client has no receipt.',
 R:'The receiver has finished its writes. It exits just before replying, so the caller still has to retry.',
 C:'The client receives its reply. The observer counts complete jobs for this order and checks a different order still gets through.'};
 let run=presets[0],selected='TQC',step=2,timer=null,epoch=0;
 const ticketID=()=>String(run.key).padStart(3,'0');
 const names=()=>run.custom?['ID first','Work first','Edited code']:lets;
 const lookup=(mode,s=selected)=>run.rows.find(row=>row.mode===mode&&row.path===s);
 const focusList=()=>run.only?[run.only]:paths;
 const ticket=(empty=false)=>'<div aria-hidden="true" class="q-slip '+(empty?'empty ':'')+(ticketID().length>4?'long':'')+'"><em>ORDER</em><strong>#'+ticketID()+'</strong><i>'+(empty?'EMPTY':'')+'</i></div>';
 const getStatus=(row,t)=>{
    if(t.phase===64)return 'ID already seen';
    if(t.phase===61)return '7 bytes left';
    if(t.phase===60)return 'No work written';
    if(t.phase)return 'Reply lost';
    if(row.fault==='Missing job')return 'ID blocked the retry';
    if(row.fault==='Duplicate job')return 'Retry added work';
    if(row.fault)return row.fault;
    return t.reply===1?'Repeat ignored':'Order accepted';
 };
 const finalWords=()=>{
    if(run.custom)return 'Host return for your edited C header. Check the controls before applying this change. A new QNX run is still needed.';
    if(selected==='TQC')return 'Saving the ID first lost the job. Saving the job first created a duplicate. Saving both in one record kept exactly one job.';
    if(selected==='C')return 'All three pass without an exit. A normal success test would have missed both bugs.';
    if(lookup(0).jobs===0)return 'The first policy remembered the ID before it had the work. A complete record lets the next worker distinguish a retry from a missing job.';
    if(lookup(1).jobs>1)return 'The second policy wrote the job but missed its ID marker. Keeping both together lets the next worker recognize the repeat.';
    return meta.C;
 };
 function stop(){clearTimeout(timer);timer=null;$('play').textContent='Replay exits';}
 function display(){
  const done=step===selected.length-1;
  $('play').hidden=selected.length===1;
  $('coords').textContent='Order '+ticketID()+'  /  '+selected;
  $('lede').textContent=selected==='TQC'?'The client retried the same order after two lost replies. Compare how each policy recorded the job.':
    selected==='C'?'One order, no process exits. All three versions get a reply.':
    'One order. '+(selected.length-1)+' interrupted '+(selected.length===2?'attempt':'attempts')+'. A fresh process opens the queue each time.';
  $('cards').innerHTML=names().map((name,i)=>{
    const row=lookup(i),t=row.turns[step],jobs=t.jobs;
    const slips=jobs?ticket().repeat(Math.min(jobs,4)):ticket(true);
    return '<div class="r-slot"><h3>'+name+'</h3><div class="r-print">'+slips+'</div><strong class="r-result '+(done?(row.fault?'bad':''):'neutral')+'">'+jobs+' ticket'+(jobs===1?'':'s')+'</strong><p class="r-reason">'+getStatus(row,t)+'</p></div>';
  }).join('');
  $('explain').textContent=done?finalWords():meta[selected[step]];
  $('steps').querySelectorAll('button').forEach((b,i)=>b.setAttribute('aria-pressed',String(i===step)));
  $('source').querySelectorAll('pre').forEach((pre,i)=>pre.textContent=lookup(i).line);
 }
 function choose(s,scroll=false){
  stop();selected=s;step=s.length-1;
  $('path').value=s;
  $('steps').innerHTML=[...s].map((c,i)=>'<button data-step="'+i+'"><b>'+String(i+1).padStart(2,'0')+'</b>'+labels[c]+'</button>').join('');
  $('picker').querySelectorAll('[data-case]').forEach(b=>{b.setAttribute('aria-pressed',String(b.dataset.case===s));b.hidden=!!run.only&&run.only!==b.dataset.case;});
  $('matrix').querySelectorAll('.r-cell').forEach(b=>b.setAttribute('aria-current',String(b.dataset.which===s)));
  $('pick').textContent='Viewing '+s+' · '+(s.length-1)+' exits';
  $('command').textContent='node check.mjs --case '+s+' --id '+run.key+(run.custom?' --candidate your-header.h':'');
  $('rowdata').innerHTML=names().map(n=>'<p><b>'+n+'</b></p><pre></pre>').join('');
  display();
  if(scroll)window.scrollTo(0,0);
 }
 function show(){
   const choices=focusList();
   const context=$('context'),stats=run.stats[2];
   context.hidden=!run.host&&!run.external;
   context.textContent=run.host?(run.host+' · '+(run.custom?'Edited code':'Bundled code')+' · '+stats.bad+' of '+stats.count+' failed'+(stats.first?' · First failure '+stats.first:'')+' · SHA-256 '+run.header.slice(0,12)+' · Host only'):run.external?'Imported QNX log · 255 trials match · '+(pinned.some(p=>p.token===run.token)?'Bundled boot ID':'Different boot ID'):'';
   context.className=stats.bad?'r-negative':'';
   $('badge').textContent=run.host?'Host return · '+run.host:'QNX 8.0.0 · x86_64 QEMU'+(run.external?' · imported':'');
   $('led').textContent=run.host?'Host · pipes':run.external?'Imported QNX recording':'Recorded QNX messages';
   $('path').innerHTML=choices.map((s,i)=>'<option value="'+s+'">'+s+' · '+(i+1)+' of '+choices.length+'</option>').join('');
   $('sub').textContent=run.only?'1 sequence from a host report':'Results for 85 sequences';
   $('about').textContent=run.only?'This result covers only '+run.only+'. Select a boot to restore the full comparison.':'Each column is one sequence of up to three exits, followed by a reply. Select a column to replay it.';
   $('matrix').innerHTML=names().map((n,i)=>{
      const cols=choices.map(p=>{
        const row=lookup(i,p);
        const title=p+' · '+(row.fault||'One correct job');
        return '<button class="r-cell '+(row.fault?(row.jobs>1?'dupe':'miss'):'')+'" aria-label="'+n+' '+title+'" title="'+title+'" tabindex="-1" data-which="'+p+'"></button>';
      }).join('');
      return '<div class="r-lane"><b>'+n+'</b><div class="r-bar">'+cols+'</div><span>'+run.stats[i].bad+' failed</span></div>';
    }).join('');
   $('sourcelabel').textContent=run.host?'Portable C on '+run.host+' · header '+run.header.slice(0,12)+'. No native run is credited for a host file.':
    'QNX OS 8.0.0 · x86_64 · boot '+run.token.slice(0,10)+' · MsgSend to a new receiver on every attempt.';
   $('digests').textContent=pinned.map(x=>'Order '+x.key+' · '+(x.reverse?'reverse':'forward')+'\nPlan '+x.digest+'\nRecording '+x.hash).join('\n\n')+'\n\nShared receiver binary\n'+pinned[0].binary;
   $('code').textContent=code;
   choose(run.only||(run.host&&run.stats[2].first)||selected);
 }
 $('steps').onclick=e=>{const b=e.target.closest('[data-step]');if(!b)return;stop();step=Number(b.dataset.step);display()};
 $('play').onclick=()=>{
    if(timer){stop();return}
    step=0;display();
    if(selected.length===1)return;
    $('play').textContent='Pause';
    const advance=()=>{step++;display();if(step===selected.length-1)stop();else timer=setTimeout(advance,2100)};
    timer=setTimeout(advance,2100);
 };
 $('picker').addEventListener('click',e=>{if(e.target.dataset.case)choose(e.target.dataset.case)});
 $('matrix').onclick=e=>{const s=e.target.dataset.which;if(s)choose(s,true)};
 $('path').onchange=e=>choose(e.target.value,true);
 $('boot').onchange=e=>{
   epoch++;run=presets[Number(e.target.value)];show();
   $('verified').dataset.state='';$('verified').textContent='Viewing '+e.target.selectedOptions[0].textContent+'. Open another result to compare.';
 };
 $('test').onclick=()=>{$('run').scrollIntoView({block:'start'});$('run').focus({preventScroll:true})};
 $('kit').onclick=()=>download(new Blob([kit()],{type:'application/zip'}),'Hub-recovery.zip');
 $('learn').onclick=()=>download(new Blob([lesson()],{type:'text/html'}),'QNX-Retry-Lab.html');
 $('note').onclick=()=>{
   const intro=run.host?'Portable C · '+run.host+' · '+run.header:'QNX OS 8.0.0 x86_64 · '+run.token+' · plan '+run.digest;
   const lines=names().map((n,i)=>n+' · '+(lookup(i).fault||'Pass')+'\n'+lookup(i).line);
   const body=['# QNX Hub · Queue recovery',intro,'Order '+run.key+' · sequence '+selected,...lines,
    'The last four counts are prior work, target job, conflicting payload and distinct order. Expected 1,1,0,1.',
    'Portable recheck with the same header in a fresh folder', $('command').textContent,
    'The return describes an experiment. It does not authenticate the author or prove persistence after power loss.'].join('\n\n');
   download(new Blob([body],{type:'text/plain'}),'Order-'+run.key+'-'+selected+'.txt');
 };
 $('open').onclick=()=>$('file').click();
 $('file').onchange=async e=>{
   const file=e.target.files[0];e.target.value='';if(!file)return;
   const id=++epoch,status=$('verified');
   try{
     must(file.size>0&&file.size<128*1024,'Select a host report or guest log smaller than 128 KiB.');
     const text=await file.text();if(id!==epoch)return;
     accept(text);
     window.scrollTo(0,0);
   }catch(err){status.dataset.state='error';status.textContent=err.message+' The current recording has not changed.';}
 };
 function accept(text){
     const status=$('verified');
     let added,msg;
     if(text.startsWith('HUB-START ')){
        const result=readGuest(text,pinned);
        added={...result,external:true};
        const known=pinned.some(p=>p.token===result.token);
        msg='255 QNX observations match. '+(known?'The boot ID is already included.':'The boot ID differs from both bundled recordings.')+' The recording cannot authenticate the machine.';
     }else{
        let obj;try{obj=JSON.parse(text)}catch{throw Error('Select recovery.json or a log that starts with HUB-START.')}
        const result=checkReport(obj,pins);
        const {bad,count,first}=result.stats[2];
        added={...result,key:obj.key,only:obj.only,host:obj.platform==='darwin'?'macOS':'Linux',header:obj.candidate};
        msg=added.host+' · '+(result.custom?'Edited header':'Bundled header')+' · '+bad+'/'+count+' failed.'+(first?' First failure '+first+'.':'')+' Host results only.';
     }
     presets[2]=added;added.data=text.trimEnd();
     $('boot').options[2]=new Option(added.host?'Host · '+(added.custom?'edited':'bundled')+' · '+added.header.slice(0,7):'Imported QNX · '+added.token.slice(0,7),'2');
     $('boot').value='2';run=added;show();
     status.dataset.state=added.stats[2].bad?'error':'pass';status.textContent=msg;
 }
 $('share').onclick=()=>{
   const entry={index:Number($('boot').value),text:run.data||'',path:selected,step};
   const fresh=cleanSession.cloneNode(true);
   const bytes=new TextEncoder().encode(JSON.stringify(entry));
   let binary='';for(const byte of bytes)binary+=String.fromCharCode(byte);
   fresh.querySelector('meta[name="r-session"]').content=btoa(binary);
   const doc='<!doctype html>'+fresh.outerHTML;
   download(new Blob([doc],{type:'text/html'}),'QNX-Order-'+run.key+'-'+selected+'.html');
 };
 window.addEventListener('hashchange',stop);
 show();
 const saved=document.querySelector('meta[name="r-session"]').content;
 if(saved)try{
   must(saved.length<200000,'Large return');
   const entry=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(saved),x=>x.charCodeAt(0))));
   if(entry.index===2)accept(entry.text);
   else{must(entry.index===0||entry.index===1,'Bad recording');run=presets[entry.index];$('boot').value=String(entry.index);show()}
   must(focusList().includes(entry.path)&&Number.isInteger(entry.step)&&entry.step>=0&&entry.step<entry.path.length,'Unknown step');
   choose(entry.path);step=entry.step;display();
 }catch(e){
   run=presets[0];$('boot').value='0';show();
   $('context').hidden=false;$('context').className='r-negative';$('context').textContent='Invalid saved replay. Showing the first bundled recording.';
 }
}

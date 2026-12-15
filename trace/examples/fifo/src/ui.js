'use strict';
const $=id=>document.getElementById(id);
const paths={
 doc:'M6 3h8l4 4v14H6z M14 3v5h4 M9 12h6 M9 16h6',
 reset:'M4 5v6h6 M4 11a8 8 0 1 1 2 7',
 play:'M7 4l12 8-12 8Z',pause:'M8 5v14M16 5v14',
 prev:'M5 5v14M18 5 8 12l10 7Z',next:'M19 5v14M6 5l10 7-10 7Z',
 left:'M20 12H4m7-7-7 7 7 7',right:'M4 12h16m-7-7 7 7-7 7',
 down:'m6 9 6 6 6-6',code:'m7 7-5 5 5 5 M17 7l5 5-5 5M14 4l-4 16',
 upload:'M12 16V3m-6 6 6-6 6 6M4 15v6h16v-6',close:'M6 6l12 12M6 18 18 6',
 yes:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M7 12l3 3 7-7',
 no:'M12 3 1.5 21h21ZM12 9v5m0 3v.2', clock:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2'
};
function icon(k,w=17){return `<svg width="${w}" height="${w}" viewBox="0 0 24 24" fill="${k==='play'?'currentColor':'none'}" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[k]}"/></svg>`}
document.querySelectorAll('[data-icon]').forEach(t=>t.innerHTML=icon(t.dataset.icon));
const {two,three,slot,gen,verify}=Hub;
verify(data.host,data.source,'HOST');
function box(...rows){return '<div class="box">'+rows.map(([a,b,cl=''])=>`<div class="row"><span>${a}</span><b class="${cl}">${b}</b></div>`).join('')+'</div>'}
const chapters=[
 [2,16,5,false,'Different slots','The old pulse is ignored',
 'Request <strong>41</strong> closed while the observer held its pulse. Request <strong>42</strong> is now open in a different slot. The slot check correctly rejects 41.',
 [['Held pulse','Slot 0'],['Active request','Slot 1'],['Correct orders','22 / 22','good']],
 'What happens if a third request takes slot 0 before the observer checks the pulse?','Reuse slot 0'],
 [3,133,7,false,'Slot reuse','A false alert for 43',
 'Request <strong>42</strong> has already closed. Now <strong>43</strong> occupies slot 0. The pulse from 41 still carries that slot, so the old rule accepts it.',
 [['Slot comparison','0 = 0'],['Generation','1 ≠ 2','bad'],['Failing orders','25 / 211','bad']],
 'Each time we reuse a slot, we increment its generation. Check both values on the very same event.','Apply generation fix'],
 [3,133,7,true,'Same check, new rule','The stale pulse goes quiet',
 'The observer still holds <strong>41</strong>. Its generation is 1, but the active generation is 2. The added comparison rejects it at the same check.',
 [['Before','False alert','bad'],['After','Ignored','good'],['Failing orders','0 / 211','good']],
 'A rule that silenced every alert would also pass this moment. Follow the pulse that belongs to 43.','Check the valid alert'],
 [3,133,11,true,'Positive control','The real alert survives',
 'The observer has moved past the old pulses. The pulse for <strong>43</strong> matches the open request on both slot and generation.',
 [['Slot comparison','0 = 0'],['Generation','2 = 2'],['Required alerts kept','93 / 93','good']],
 'Now check every legal ordering of these three requests, including the cases where no alert should fire.','Verify every order'],
 [3,133,11,true,'Evidence','Both QNX runs agree',
 'Two QNX 8 guests, host C and a separate JavaScript model agree on every decision. The counts below cover the <strong>three-request case</strong> only.',
 [['Slot-only failures','25 / 211','bad'],['Repaired failures','0 / 211','good'],['Missed warnings','0 / 93','good']],
 'The control also passes. Try Counter wrap to see why a finite generation can fail.','Inspect evidence']
];
const title={O:'Open',C:'Close',D:'Receive',K:'Check'};
let stage=0,n=2,order=16,at=5,fixed=false,breaks=true,timer,record=null;
const suite=()=>n===2?two:three, current=()=>suite().orders[order-1], state=()=>current().steps[at-1];
const actual=s=>fixed?s.check.fix:s.check.old;
const pulse=s=>s.check?.from||s.hand;
function diagram(s) {
  const mobile=matchMedia('(max-width:600px)').matches;
  const W=mobile?500:790,H=mobile?222:231, mid=W/2;
  const a=pulse(s), b=s.id, live=s.open;
  const good='#74ead4', hot='#ff9c73', muted='#94accb', cold='#87b7ff';
  const verdict=s.check?(actual(s)!==s.check.expected?hot:good):muted;
  const size=mobile?1.04:1;
  const lbl=(x,y,str,color,fs=14,wt=500,mono=false)=>`<text x="${x}" y="${y}" font-size="${fs*size}" font-weight="${wt}" fill="${color}" font-family="${mono?'var(--mono)':'Arial, sans-serif'}" text-anchor="middle">${str}</text>`;
  const gap=mobile?161:244;
  function card(x,id,left) {
    const c=id?(left?'#f7b277':live?cold:muted):muted;
    const color=left?'amber':'blue';
    const half=mobile?74:110;
    return `<g transform="translate(${x} 0)">
      ${lbl(0,28,left?'HELD PULSE':live?'ACTIVE REQUEST':'LAST REQUEST',c,mobile?14:13,600,true)}
      <rect x="${-half}" y="49" width="${2*half}" height="145" rx="15" fill="#0b172b" stroke="${c}" stroke-opacity=".32"/>
      <rect x="${-half}" y="43" width="${2*half}" height="145" rx="15" fill="url(#${id?color:'empty'})" stroke="${c}" stroke-opacity=".8"/>
      ${id?`<g transform="translate(${mobile?-48:-64} 65)">
        <path d="M0 10 18 0 36 10 18 20Z" fill="${c}"/>
        <path d="M0 12 17 22V42L0 32Z" fill="${c}" opacity=".78"/>
        <path d="M36 12 19 22V42L36 32Z" fill="${c}" opacity=".46"/>
        <path d="M0 21 17 31M19 31 36 21" stroke="#172539" stroke-width="1.8"/>
      </g>${lbl(mobile?21:24,99,id,'#fff',mobile?36:42,700)}
      <path d="M${-half+13} 121H${half-13}" stroke="${c}" opacity=".25"/>
      ${lbl(0,149,'Slot '+slot(id),'#fff',mobile?18:19,600)}
      ${lbl(0,173,'Gen '+gen(id),c,mobile?15:15,600,true)}`:
      lbl(0,121,'Empty',muted,17)}
    </g>`;
  }
  const edge=gap-(mobile?74:110);
  const label=s.check?(actual(s)?'ALERT':'IGNORE'):s.event==='D'?'HELD':s.event==='O'?'OPEN':'CLOSED';
  const desc=s.check?('Pulse '+a+', request '+b+', '+label):title[s.event]+' '+s.subject;
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${desc}">
    <defs>${[['amber','#4c362d','#222637'],['blue','#1c4274','#172b47'],['empty','#263952','#14253e']].map(([key,c,d])=>`<linearGradient id="${key}" x1="0" x2=".5" y1="0" y2="1"><stop stop-color="${c}"/><stop offset="1" stop-color="${d}"/></linearGradient>`).join('')}</defs>
    <g transform="translate(${mid} 0)">
      ${[-1,1].map(dir=>`<g transform="scale(${dir} 1)">
      <path d="M${edge} 97H34M${edge} 116H55L44 105H34" fill="none" stroke="${dir<0?'#f7b277':cold}" stroke-width="1.5" opacity=".65"/>
      <circle cx="${edge-6}" cy="97" r="3" fill="${dir<0?'#f7b277':cold}"/></g>`).join('')}
      <circle cy="100" r="43" fill="${verdict}" opacity=".09"/>
      <circle cy="100" r="34" fill="#13283d" stroke="${verdict}" stroke-width="2"/>
      <path d="M-21 100H-12L-6 85 2 115 9 96 13 100H21" fill="none" stroke="${verdict}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>
      ${lbl(0,163,label,verdict,16,700,true)}
    </g>${card(mid-gap,a,true)}${card(mid+gap,b,false)}
    ${lbl(mid,H-9,'Queue   ·   '+(s.queue.length?s.queue.join(' → '):'empty'),'#b6c9e6',mobile?14:13,500,true)}
  </svg>`;
}
function isGuide(){const c=chapters[stage];return c[0]===n&&c[1]===order&&c[2]===at&&c[3]===fixed}
function guide(){
  const guided=isGuide(), c=chapters[stage], s=state();
  $('chapters').innerHTML=chapters.map((t,i)=>`<button class="${i<stage?'done':''}" aria-current="${stage===i?'step':'false'}" aria-label="Step ${i+1}. ${t[4]}" title="${t[4]}" data-stage="${i}"></button>`).join('');
  let heading=c[5],desc=c[6],entries=c[7],note=c[8];
  if(stage===4&&record)note='Imported QNX rows match the model. Inspect the reported CPU and run identifier in Evidence.';
  if(!guided){
    const x=s.check, id=pulse(s);
    heading=x?(actual(s)!==x.expected?'False alert':actual(s)?'Valid alert':'Correctly ignored'):title[s.event]+' request '+s.subject;
    desc=x?`The observer checks pulse <strong>${id}</strong>. ${!s.open?'No request is open.':id===s.id?'It belongs to the open request.':slot(id)===slot(s.id)?'The slot matches, but the generation is stale.':'Its slot differs from the active slot.'}`:
      ({O:'A new request opens and sends one pulse to the queue.',C:'Closing a request leaves its pulse in flight if it has yet to be checked.',D:'The observer removes the oldest waiting pulse. It can hold that pulse while requests change.'})[s.event];
    entries=[['Pending',s.open?'Yes':'No'],['Expected',x?(x.expected?'Alert':'Quiet'):'No check'],['Observed',x?(actual(s)?'Alert':'Quiet'):'No check',x?(actual(s)===x.expected?'good':'bad'):'']];
    note='Explore each event or switch rules below. Return to the guide to continue at checkpoint '+(stage+1)+'.';
  }
  $('instruction').innerHTML=`<div class="kicker">${guided?'STEP 0'+(stage+1)+' / 05':'FREE REPLAY'} · ${guided?c[4].toUpperCase():'ORDER '+order}</div><h2>${heading}</h2><p>${desc}</p>${box(...entries)}<div class="hint">${note}</div>`;
  $('back').disabled=stage===0;
  $('go').innerHTML=(guided?c[9]:'Return to guide')+icon('right',19);
}
function render(){
  const o=current(),s=state(), x=s.check;
  $('label').innerHTML='<i></i>'+(n===2?'Two requests':'Three requests')+' · '+(n===2?'Control':'Reuse');
  $('orders').innerHTML='Order '+order+' / '+suite().orders.length+icon('down',14);
  $('diagram').innerHTML=diagram(s);
  const bad=x&&actual(s)!==x.expected, result=x?(bad?'False alert':actual(s)?'Valid alert':'Pulse ignored'):'Between checks';
  const why=x?(!s.open?'No open request':slot(x.from)!==slot(s.id)?'Different slots':gen(x.from)!==gen(s.id)?(fixed?'Different generations':'Same slot, stale generation'):'Same request'):title[s.event]+' '+s.subject;
  $('decision').innerHTML=`<div class="decision ${bad?'bad':x?'':'info'}">${icon(bad?'no':x?'yes':'clock',19)}<b>${result}</b><span>${why}</span></div>`;
  $('position').textContent=at+' / '+o.steps.length;
  $('timeline').classList.toggle('long',n===3);
  $('timeline').innerHTML=o.steps.map(t=>`<button data-at="${t.step}" class="event ${t.step===at?'current':t.step<at?'past':''} ${t.check&&breaks?'auto':''}" title="${t.step}. ${title[t.event]} ${t.subject}" aria-label="Event ${t.step}. ${title[t.event]} ${t.subject}" aria-current="${t.step===at?'true':'false'}"><small>${title[t.event]}</small><b>${t.event}${t.subject}</b></button>`).join('');
  $('detail').innerHTML=`<b>${title[s.event]} ${s.subject}</b> · ${x?('Expected '+(x.expected?'an alert':'silence')+'. '+(actual(s)?'The rule raises an alert.':'The rule stays quiet.')):s.event==='D'?'Pulse removed from the queue and held for checking.':s.event==='C'?'The sender clears the pending flag.':'Slot '+slot(s.id)+' assigned and pulse sent.'}`;
  $('prev').disabled=at===1;$('next').disabled=at===o.steps.length;
  $('play').innerHTML=icon(timer?'pause':'play');
  $('play').setAttribute('aria-label',timer?'Pause':'Play');
  $('break').setAttribute('aria-pressed',breaks);
  $('break').setAttribute('aria-label','Break on check');
  $('old').setAttribute('aria-pressed',!fixed);$('fix').setAttribute('aria-pressed',fixed);
  const mark=(v,str)=>x?`<mark class="${v?'':'no'}">${str}</mark>`:str;
  $('expression').innerHTML='<strong>return</strong> '+mark(s.open,'pending')+' &amp;&amp; '+mark(x&&slot(x.from)===slot(s.id),'pulse.slot == active.slot')+(fixed?' &amp;&amp; '+mark(x&&gen(x.from)===gen(s.id),'pulse.generation == active.generation'):'')+';';
  guide();
}
function stop(){clearInterval(timer);timer=null}
function seek(step){stop();at=Math.max(1,Math.min(step,current().steps.length));render()}
function checkpoint(i){
  stage=i;[n,order,at,fixed]=chapters[stage];seek(at);
}
function toggle(){
  if(timer){stop();render();return}
  if(at===current().steps.length)at=0;
  function tick(){at++;if(at===current().steps.length||(breaks&&state().check))stop();render()}
  timer=setInterval(tick,720);tick();
}
$('play').onclick=toggle;
$('prev').onclick=()=>seek(at-1);$('next').onclick=()=>seek(at+1);
$('break').onclick=()=>{breaks=!breaks;render()};
$('back').onclick=()=>checkpoint(stage-1);
$('reset').onclick=()=>{breaks=true;checkpoint(0)};
$('timeline').onclick=e=>{const t=e.target.closest('[data-at]');if(t){seek(+t.dataset.at);$('timeline').children[at-1].focus({preventScroll:true})}};
$('chapters').onclick=e=>{const t=e.target.closest('[data-stage]');if(t)checkpoint(+t.dataset.stage)};
$('go').onclick=()=>{
  if(!isGuide())checkpoint(stage);
  else if(stage===4) evidence();
  else{
    if(stage===3)verify(data.host,data.source,'HOST');
    checkpoint(stage+1);
  }
};
function changeRule(value){
  fixed=value;
  if(n===3&&order===133&&at===7)stage=value?2:1;
  seek(at);
}
$('old').onclick=()=>changeRule(false);
$('fix').onclick=()=>changeRule(true);
window.addEventListener('resize',()=>{$('diagram').innerHTML=diagram(state())});
window.addEventListener('keydown',e=>{
 if($('fifoLab').hidden||$('dialog').open||e.metaKey||e.ctrlKey||e.altKey)return;
 if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();seek(at+(e.key==='ArrowLeft'?-1:1))}
 if(e.code==='Space'&&e.target===document.body){e.preventDefault();toggle()}
});
function modal(name,html){
  stop();render();
  $('modalTitle').textContent=name;
  $('content').innerHTML=html;
  if(!$('dialog').open)$('dialog').showModal();
  $('dialog').scrollTop=0;$('close').focus();
}
$('close').onclick=()=>$('dialog').close();
function download(name,content){
 const anchor=document.createElement('a'),url=URL.createObjectURL(new Blob([content],{type:'text/plain'}));
 anchor.href=url;anchor.download=name;anchor.click();setTimeout(()=>URL.revokeObjectURL(url),3000);
}
function orders(which=n,fail=false){
  const list=which===2?two:three;
  modal('Choose an event order',`<p>Each number opens a legal event order at its first false alert, or at the first check if it passes. Orange indicates a failure with the original slot-only rule.</p>
    <div class="tags"><button id="control" class="${which===2?'primary':'outline'}">Two requests · 22</button><button id="extension" class="${which===3&&!fail?'primary':'outline'}">Three requests · 211</button><button id="fails" class="${fail?'primary':'outline'}">25 failures</button></div>
    <div id="grid">${list.orders.filter(o=>!fail||o.fail).map(o=>`<button class="${o.fail?'fail ':''}${n===which&&o.number===order?'selected':''}" data-order="${o.number}" aria-label="Order ${o.number}, ${o.fail?'fails':'passes'} with slot only" title="${o.word}">${o.number}</button>`).join('')}</div>`);
  $('control').onclick=()=>orders(2);$('extension').onclick=()=>orders(3);$('fails').onclick=()=>orders(3,true);
  $('grid').onclick=e=>{
    if(!e.target.dataset.order)return;
    order=+e.target.dataset.order;n=which;fixed=false;
    const o=current();
    $('dialog').close();
    seek((o.checks.find(s=>s.check.old!==s.check.expected)||o.checks[0]).step);
  };
}
function viewC(){
 const lines=data.c.split('\n');
 modal('C decision rules',`<p>The observer knows the pending flag, slot and generation. Only the test oracle can use the full request identity. Both rules see the same pulse.</p><pre id="code"></pre><div class="tags"><button class="primary" id="saveC">Save replay.c</button><button class="outline" id="showAll">Full source</button></div>
 <h3>QNX 8 · 1 vCPU · Order ${order}</h3><p>Each row records event number, pulse request, active or last request, pending, pulse slot and generation, active slot and generation, expected, slot-only and repaired outputs.</p>
 <pre id="cs"></pre><p>Open sends one pulse. Receive moves it out of the queue. Check consumes the held pulse. Close clears the pending flag. The scripted replay assumes equal priority, FIFO delivery and one observer.</p>
 <p>Keep generations unique while an older pulse could still be queued or held. See Counter wrap for a separate two-process test. Concurrent writers, loss and restarts are outside these tests.</p>`);
 $('code').textContent=lines.slice(lines.findIndex(l=>l.startsWith('typedef')),lines.findIndex(l=>l.startsWith('static void stop'))).join('\n').trim();
 $('showAll').onclick=()=>{$('code').textContent=data.c;$('showAll').hidden=true};
 $('saveC').onclick=()=>download('replay.c',data.c);
 const linesC=data.boots[0].raw.split('\n'),index=linesC.indexOf('ORDER '+n+' '+order+' '+current().word);
 for(let i=0;i<=n;i++){
   const row=document.createElement(i>0&&linesC[index+i]===state().record?'span':'b');
   row.textContent=linesC[index+i]+'\n';$('cs').append(row);
 }
}
function evidence(){
 const links=data.archive.files.map((f,i)=>`<li><a target="_blank" rel="noopener noreferrer" href="https://github.com/jeerun/ECG-Replay-Lab/blob/${data.archive.commit}/${f.path}">${['Host','QNX 8 x86-64 · 1 vCPU','QNX 8 x86-64 · 2 vCPUs'][i]}</a> · ${f.comparison.checks} / 44 decisions match</li>`).join('');
 modal('Evidence & provenance',`<h3>Hub · Linux x86-64 host C</h3>
 <p>Compiled with GCC 14.2.0. This page rechecks the saved C transcript against its own JavaScript model on load. Playback uses that model. No QNX target is connected to this page.</p>
 ${box(['Two requests · slot only','0 / 22 failed','good'],['Three requests · slot only','25 / 211 failed','bad'],['Three requests · repaired','0 / 211 failed','good'],['Required alerts kept','93 / 93','good'])}
 <div class="tags"><button class="outline" id="receipt">Save host log</button><button class="outline" id="cbtn">Inspect C rows</button></div>
 <details><summary>Transcript and source hashes</summary><pre id="hashes"></pre><pre id="raw"></pre></details>
 <h3>QNX 8 · x86-64 · QEMU</h3>
 <p>${record?'The imported rows agree. Metadata is self-reported.':'Both recordings reproduce every control and reuse order. Guest CPU counts come from the QNX system page.'}</p><div class="tags">${data.boots.slice(0,2).map(b=>'<button class="outline" id="fifoSave'+b.cpu+'">Save '+b.cpu+' vCPU log</button>').join('')}<button class="primary" id="load">${record?'Review capture':'Check a QNX return'} ${icon('right')}</button></div>
 <h3>Shared control · external recordings</h3>
 <p>The original 22 orders have two distinct IDs. Hub compared every check with three archived ECG Replay Lab files at ${data.archive.commit.slice(0,12)}. The two QNX recordings differ in vCPU count and share an architecture.</p>
 <ul>${links}</ul><p>The third request adds slot reuse. It extends the assumptions and does not establish a defect in ECG.</p>
 <details><summary>Separate experiment · priority and tag reservation</summary>
 <p>Five requests, four tags and two priority levels. Host C agreed with the model across 32 priority assignments and 20,016 orders per assignment. A different fix reserves the tag through the check.</p>
 ${box(['Cycle through tags','2,584 failures'],['Release on receipt','1,908 failures'],['Release after checking','0 failures','good'],['Required alerts kept','449,432','good'])}
 <p>These are exhaustive combinations under a different queue model, not frequencies in a deployed system.</p><button class="outline" id="priority">Save priority log</button></details>`);
 for(const boot of data.boots.slice(0,2))$('fifoSave'+boot.cpu).onclick=()=>download('replay-'+boot.cpu+'.txt',boot.raw);
 $('receipt').onclick=()=>download('host.txt',data.host);
 $('cbtn').onclick=viewC;$('load').onclick=target;
 $('hashes').textContent='SHA-256\nC file\n'+data.source+'\nHost output\n'+data.hostHash;
 $('raw').textContent=data.host;$('priority').onclick=()=>download('priority-host.txt',data.priority);
}
function target(){
 modal('Check a QNX capture',`<p>Use the accompanying source kit on a host with the QNX 8 toolchain and an already configured disposable guest. Replace <code>qnx-lab</code> with your SSH alias and use a new output directory.</p>
 <pre>node check.mjs capture qnx-lab x86_64 run-01</pre>
 <p>For a 64-bit Arm target, substitute <code>aarch64</code>. The runner compiles the same source, sends the binary to a temporary directory and runs it on a private local pulse channel.</p>
 <h3>Import run-01/qnx.txt</h3><p>The checker compares the source hash field and all 677 decision rows. It rejects a host log. Imported text alone cannot authenticate the machine or the run date.</p>
 <input id="file" type="file" accept=".txt,text/plain" aria-label="Choose QNX transcript"><div id="status" role="status"></div><p>Files stay in this tab. Nothing is uploaded.</p><button id="return" class="outline">Back to evidence</button>`);
 const status=$('status');
 function update(){
   status.className=record?'good':'';
   status.textContent=record?'Rows match · reported QNX '+record.release+' / '+record.cpu+' · run '+record.run:'Awaiting a QNX 8 transcript.';
 }
 update();
 $('file').onchange=async e=>{
   const f=e.target.files[0];if(!f)return;
   try{
    if(f.size>40000)throw Error('File too large.');
    record=verify(await f.text(),data.source);
    update();
   }catch(err){record=null;status.textContent='Rejected. '+err.message;status.className='bad'}
   render();
 };
 $('return').onclick=evidence;
}
$('orders').onclick=()=>orders();$('viewC').onclick=viewC;
$('target').onclick=target;$('evidence').onclick=evidence;
checkpoint(0);

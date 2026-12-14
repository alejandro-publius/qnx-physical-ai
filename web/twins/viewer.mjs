import {createStage} from './stage.mjs';
import {buildRun} from './engine.mjs';
import {createReport,verifyReport,toCsv,MAX_REPORT_BYTES} from './evidence.mjs';
import previews from './previews.json';

const $=id=>document.getElementById(id);
const icons={
 help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M9 9a3 3 0 0 1 6 0c0 2-3 2.4-3 5 M12 17h.01',
 upload:'M4 15v5h16v-5 M12 15V3 M7 8l5-5 5 5',
 download:'M4 15v5h16v-5 M12 3v12 M7 10l5 5 5-5',
 focus:'M3 8V4h5 M16 4h5v4 M3 16v4h5 M16 20h5v-4 M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
 expand:'M4 9V4h5 M15 4h5v5 M20 15v5h-5 M9 20H4v-5',
 small:'M9 4v5H4 M15 4v5h5 M15 20v-5h5 M9 20v-5H4',
 reset:'M3 4v6h6 M3 10a9 9 0 1 1 1 7',
 minus:'M5 12h14',plus:'M5 12h14 M12 5v14',x:'M6 6l12 12M18 6 6 18',
 play:'M6 3.5 20 12 6 20.5Z', pause:'M6 4h3v16H6z M15 4h3v16h-3z',
 prev:'M6 5v14 M18 5 8 12l10 7Z', next:'M18 5v14 M6 5l10 7-10 7Z',
 skip:'M4 6l6 6-6 6 M12 6l6 6-6 6',
 orbit:'M19 12a7 7 0 1 1-14 0 7 7 0 0 1 14 0 M4 11c-7 6 13 0 16-2 5 0-2 7-14 8',
 shuffle:'M3 6h2c6 0 7 12 13 12h3 M3 18h2q2 0 4-3 M15 8q1-2 3-2h3 M18 3l3 3-3 3M18 15l3 3-3 3',
 report:'M3 19h18M5 15V9 M12 15V4 M19 15v-3', back:'M20 12H4 M10 6l-6 6 6 6',
 ok:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M8 12l3 3 5-6',
 warn:'M12 2 1.6 20h20.8ZM12 9v4M12 16.5h.01'
};
const icon=id=>'<svg class="ic" aria-hidden="true" viewBox="0 0 24 24"><path d="'+icons[id]+'"/></svg>';
for(const n of document.querySelectorAll('[data-icon]'))n.insertAdjacentHTML('afterbegin',icon(n.dataset.icon));
const devices={
 robot:{name:'Lab robot',group:'lab',desc:'Arm position',issue:'Repeated position',parts:[
   ['Base','The base carries the status lights. Amber means the display received an invalid update.'],
   ['Elbow','The idle motion follows the replay clock. During a fault the reported position repeats even as the model moves.'],
   ['Wrist','The wrist follows a decorative animation. The signal is an abstract reading, with no physical units.']]},
 sequencer:{name:'Sequencer',group:'lab',desc:'Packet delivery',issue:'Missing packet',parts:[
   ['Status panel','The indicator turns amber during a gap in the synthetic packet stream.'],
   ['Signal screen','Each slot expects one reading. The screen leaves a gap when the packet is missing.'],
   ['Enclosure','This exterior is illustrative. The replay models data delivery only.']]},
 monitor:{name:'Bedside monitor',group:'medical',desc:'Source handoff',issue:'Stale source',parts:[
   ['Display','The same number can arrive from two sources. Compare their letters in the frame inspector.'],
   ['Data lead','The replay switches from connection A to B at 9 seconds. The cables illustrate those two streams.'],
   ['Status light','Amber marks a source mismatch. The on-screen traces are decorative, with no patient measurements.']]},
 scanner:{name:'Imaging scanner',group:'medical',desc:'Frame order',issue:'Reordered frame',parts:[
   ['Gantry ring','The light tracks the replay clock. Amber marks an out-of-order update.'],
   ['Frame display','The reading comes from a synthetic stream. Its update ID should match its time slot.'],
   ['Empty table','The table is a fixed visual reference. The replay checks message order and does not model imaging.']]}
};
const labels={incident:'Single fault',clean:'Clean run',burst:'Repeated faults'};
const isHub=location.pathname==='/twins.html' && document.documentElement.dataset.portable!=='true';
$('returnHub').hidden=!isHub;
const nav={};
for(const [id,d] of Object.entries(devices)){
 const b=document.createElement('button');nav[id]=b;
 const im=document.createElement('img');im.alt='';im.src=previews[id].src;b.append(im);
 b.insertAdjacentHTML('beforeend','<span>'+d.name+'<small>'+d.desc+'</small></span>');
 b.onclick=()=>load(id,run.scenario,run.seed);
 $(d.group).append(b);
}
let stage=null,run,idx=0,playing=false,time=0,speed=1,selected=-1,active=-1,ptr,lastTick=0,anim,toastId;
const canvas=$('scene'),space=$('space'),main=document.querySelector('main');
function fallback(){
 stage=null;canvas.hidden=true;$('still').hidden=false;
 document.querySelector('.zoom').hidden=true;
 $('hint').textContent='Static preview · WebGL 2 unavailable';
}
try{stage=createStage(canvas)}catch{fallback()}
canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();fallback();draw()});
const spots=[0,1,2].map(i=>{
 const el=document.createElement('button');el.className='spot';el.textContent=i+1;
 el.onclick=()=>part(i===selected?-1:i);$('spots').append(el);return el;
});
function part(i){
 selected=i;$('partnote').hidden=i<0;
 spots.forEach((el,k)=>el.setAttribute('aria-pressed',String(k===i)));
 if(i<0)return;
 const [name,notes]=devices[run.device].parts[i];
 $('partnote').innerHTML='<div class="line"><b>'+name+'</b><button aria-label="Close part" id="partclose">'+icon('x')+'</button></div><p>'+notes+'</p>';
 $('partclose').onclick=()=>{part(-1);spots[i].focus()};
}
function draw(){
 if(!run)return;
 const f=run.frames[idx];let points;
 if(stage){
   points=stage.draw({...f,t:time,frame:idx,value:f.observed});
 }else{
   const pic=previews[run.device],img=$('still');
   if(img.dataset.current!==run.device){img.src=pic.src;img.dataset.current=run.device;img.alt='Static '+devices[run.device].name+' preview. See the inspector for this frame.'}
   const w=space.clientWidth,h=space.clientHeight,k=Math.min(w/768,h/640);
   points=pic.points.map(([x,y])=>[w/2+(x-384)*k,h/2+(y-320)*k]);
 }
 spots.forEach((el,i)=>{
   const [x,y]=points[i];el.style.left=x+'px';el.style.top=y+'px';
   el.hidden=x<12||x>space.clientWidth-12||y<12||y>space.clientHeight-12;
 });
}
function resize(){
 if(!space.clientWidth||!space.clientHeight)return;
 stage?.resize(space.clientWidth,space.clientHeight,Math.min(devicePixelRatio||1,2));
 draw();trace();
}
new ResizeObserver(resize).observe(space);
new ResizeObserver(()=>trace()).observe($('chartbox'));
function trace(){
 if(!run)return;
 const n=$('chart'),w=n.clientWidth,h=n.clientHeight,d=Math.min(devicePixelRatio||1,2);
 if(!w||!h)return;
 if(n.width!==Math.round(w*d)||n.height!==Math.round(h*d)){n.width=w*d;n.height=h*d}
 const c=n.getContext('2d');c.setTransform(d,0,0,d,0,0);c.clearRect(0,0,w,h);
 const x=i=>i*w/120,y=v=>h-7-v*(h-14)/90;
 c.fillStyle='#f5f8f9';c.fillRect(0,6,w,h-9);
 c.fillStyle='#e4ecef';
 for(let i=0;i<=120;i+=5)c.fillRect(Math.min(x(i),w-1),i%20===0?5:h-9,1,i%20===0?h-6:7);
 c.fillStyle='#e2f2ef';c.beginPath();c.moveTo(0,h-3);
 run.frames.forEach(f=>c.lineTo(x(f.index),y(f.expected)));c.lineTo(w,h-3);c.fill();
 for(const f of run.frames)if(f.held){c.fillStyle='#ffebd5';c.fillRect(x(f.index),5,w/120+.6,h-7)}
 const stroke=(key,color,condition)=>{c.beginPath();let prev=false;
   for(const f of run.frames){
     if(!condition(f)){prev=false;continue}
     c[prev?'lineTo':'moveTo'](x(f.index),y(f[key]));prev=true;
   }c.lineWidth=1.9;c.lineJoin='round';c.strokeStyle=color;c.stroke();
 };
 stroke('expected','#087f75',()=>true);stroke('observed','#d67015',f=>f.fault&&f.observed!==null);
 c.strokeStyle='#142f41';c.lineWidth=1.6;
 const left=Math.max(1,Math.min(w-1,x(time*5)));
 c.fillStyle=c.strokeStyle;c.fillRect(left-.8,3,1.6,h-5);
 c.beginPath();c.moveTo(left-5,1);c.lineTo(left+5,1);c.lineTo(left,8);c.fill();
 c.beginPath();c.arc(left,y(run.frames[idx].expected),3.4,0,2*Math.PI);c.fillStyle='#fff';c.fill();c.stroke();
}
function inspect(){
 const f=run.frames[idx],bad=f.held,dev=devices[run.device];
 $('ordinal').textContent=String(idx+1).padStart(3,'0')+' / 120';
 $('verdict').classList.toggle('fault',bad);
 $('decision').innerHTML=icon(bad?'warn':'ok')+(bad?'Withheld':'Accepted');
 $('code').textContent=bad?dev.issue:'In sync';
 $('reason').textContent=f.detail;
 for(const [a,b,p,q] of [['expSource','obsSource',f.expectedSource,f.observedSource],['expSeq','obsSeq',f.expectedSeq,f.observedSeq],['expected','observed',f.expected,f.observed]]){
   $(a).textContent=p;$(b).textContent=q??'—';$(b).classList.toggle('bad',p!==q)
 }
 $('guarded').textContent=f.guarded??'Withheld';
 $('seek').value=idx;$('seek').setAttribute('aria-valuetext','Frame '+(idx+1)+', '+f.t.toFixed(1)+' seconds, '+(bad?'withheld':'accepted'));
 $('prev').disabled=idx===0;$('next').disabled=idx===119;
 const event=run.events.findLastIndex(e=>e.index<=idx);
 if(event!==active){
   active=event;const list=$('events');for(const [k,el] of Array.from(list.children).entries()){
     el.setAttribute('aria-current',k===active?'true':'false');
     if(k===active && list.clientHeight){const d=el.getBoundingClientRect(),r=list.getBoundingClientRect();if(d.top<r.top)list.scrollTop-=r.top-d.top;if(d.bottom>r.bottom)list.scrollTop+=d.bottom-r.bottom}
   }
 }
}
function refresh(next){
 const old=idx;time=next;idx=Math.min(119,Math.floor(time*5+.00001));
 if(idx!==old)inspect();
 $('clock').textContent=time.toFixed(1)+' s';draw();trace();
}
function pause(){
 playing=false;cancelAnimationFrame(anim);$('play').innerHTML=icon('play');$('play').setAttribute('aria-label','Play replay');$('play').title='Play replay (Space)';
}
function seek(i){pause();refresh(Math.min(119,Math.max(0,i))/5)}
function tick(now){
 if(!playing)return;
 if(now-lastTick>=1000/32){
   refresh(Math.min(24,time+(now-lastTick)*speed/1000));lastTick=now;
   if(time>=24){pause();return}
 }
 anim=requestAnimationFrame(tick);
}
function toggle(){
 if(playing){pause();return}
 if(time>=23.8)seek(0);
 playing=true;lastTick=performance.now();$('play').innerHTML=icon('pause');$('play').setAttribute('aria-label','Pause replay');$('play').title='Pause replay (Space)';
 anim=requestAnimationFrame(tick);
}
function load(device,scenario,seed){
 pause();const changed=run?.device!==device;
 run=buildRun(device,scenario,seed);active=-1;idx=-1;
 $('scenario').value=scenario;$('seed').value=seed;
 const dev=devices[device];$('name').textContent=dev.name;
 $('descriptor').textContent=dev.desc+'  /  '+(scenario==='clean'?'No faults':dev.issue);
 for(const [id,b] of Object.entries(nav))b.setAttribute('aria-pressed',String(id===device));
 if(changed){stage?.select(device);part(-1)}
 spots.forEach((el,k)=>{el.title=dev.parts[k][0];el.setAttribute('aria-label','Inspect '+el.title)});
 const held=run.frames.filter(f=>f.held).length;
 $('accepted').textContent=(120-held)+' accepted';$('withheld').textContent=held+' withheld';
 $('jump').disabled=!held;$('jump').title=held?'Jump to the next fault, or wrap to the first':'Clean run has no faults';
 $('events').replaceChildren(...run.events.map(e=>{
   const b=document.createElement('button');b.className=e.kind;
   b.innerHTML='<time>'+(e.index/5).toFixed(1)+' s</time><span>'+e.title+'</span>';
   b.title=e.detail;b.onclick=()=>seek(e.index);return b;
 }));
 time=0;idx=0;resize();inspect();seek(0);
}
$('parts').onclick=()=>{const n=$('spots');n.hidden=!n.hidden;$('parts').setAttribute('aria-pressed',String(!n.hidden));part(-1)};
$('expand').onclick=()=>{
 const expanded=main.classList.toggle('expanded');
 $('expand').innerHTML=icon(expanded?'small':'expand');
 $('expand').title=expanded?'Exit expanded view':'Expand model';$('expand').setAttribute('aria-label',$('expand').title);
 resize();
};
$('reset').onclick=()=>{stage?.reset();draw()};
$('plus').onclick=()=>{stage?.magnify(1.18);draw()};
$('minus').onclick=()=>{stage?.magnify(1/1.18);draw()};
canvas.onpointerdown=e=>{if(e.isPrimary && e.button===0){canvas.setPointerCapture(e.pointerId);ptr=[e.clientX,e.clientY]}};
canvas.onpointermove=e=>{
 if(!ptr||!canvas.hasPointerCapture(e.pointerId))return;
 stage?.move(e.clientX-ptr[0],e.clientY-ptr[1]);ptr=[e.clientX,e.clientY];draw();
};
canvas.onlostpointercapture=()=>{ptr=null};
canvas.onkeydown=e=>{
 const diff={ArrowRight:[-15,0],ArrowLeft:[15,0],ArrowDown:[0,15],ArrowUp:[0,-15]}[e.key];
 if(diff){e.preventDefault();e.stopPropagation();stage?.move(...diff);draw()}
};
document.addEventListener('keydown',e=>{
 if($('dialog').open)return;
 if(e.key==='Escape'){
   if(selected!==-1)part(-1);else if(main.classList.contains('expanded'))$('expand').click();
   return;
 }
 if(e.target.closest('button,input,select,a'))return;
 if(e.code==='Space'){e.preventDefault();toggle()}
 if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();seek(idx+(e.key==='ArrowRight'?1:-1))}
});
document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()});
$('play').onclick=toggle;$('next').onclick=()=>seek(idx+1);$('prev').onclick=()=>seek(idx-1);
$('jump').onclick=()=>{
 const faults=run.events.filter(e=>e.kind==='fault');
 if(faults.length)seek((faults.find(e=>e.index>idx)??faults[0]).index);
};
$('seek').oninput=e=>seek(+e.target.value);
$('rate').onclick=()=>{speed=speed===1?2:speed===2 ? .5 : 1;$('rate').textContent=speed+'×'};
$('scenario').onchange=e=>load(run.device,e.target.value,run.seed);
$('seed').onchange=e=>{
 if(!e.target.checkValidity()){notify('Use a whole number between 1 and 9999.');e.target.value=run.seed;return}
 load(run.device,run.scenario,e.target.valueAsNumber);
};
$('shuffle').onclick=()=>load(run.device,run.scenario,1+((run.seed+Math.floor(Math.random()*9998))%9999));
function notify(message){
 const n=$('toast');n.textContent=message;n.hidden=false;
 clearTimeout(toastId);toastId=setTimeout(()=>n.hidden=true,4200);
}
function dialog(title,content){
 pause();$('dialogTitle').textContent=title;$('content').innerHTML=content;$('dialog').showModal()
}
$('close').onclick=()=>$('dialog').close();
$('help').onclick=()=>dialog('About Genome Lab',
 '<p>Each twin shows an invented instrument and an independent stream of synthetic updates. Everything runs locally. The models never connect to equipment, perform experiments or use patient data.</p>'+
 '<h3>Explore a replay</h3><p>Drag the model to rotate it. Choose Parts to inspect the numbered points. Press Play or drag across the chart. Next fault takes you to an update the display rejects.</p>'+
 '<h3>Read the evidence</h3><p>The teal line is the reference signal. Amber shading marks withheld slots. The orange line shows what arrived in those slots, if anything. The totals cover the full 24-second replay.</p>'+
 '<p>The receiver checks the source and update order. It cannot detect every incorrect value. The seed reproduces the numbers. A different seed keeps the same failure schedule.</p>'+
 '<h3>Scope</h3><p>Motion and screen graphics illustrate the replay. These are software checks, with no physical calibration, clinical validation or claim of execution on QNX.</p>');
$('overview').onclick=()=>{
 const variants=['clean','incident','burst'].map(key=>createReport(buildRun(run.device,key,run.seed)));
 const missed=variants[1].summary.equalValueFaults,what=devices[run.device];
 dialog('Compare scenarios','<p>'+what.name+' · Seed '+run.seed+' · 120 updates per run</p>'+
  '<table><thead><tr><th>Scenario</th><th>Accepted</th><th>Withheld</th><th>Missing</th></tr></thead><tbody>'+
  variants.map(({summary:s,run:r})=>'<tr><th>'+labels[r.scenario]+'</th><td>'+s.accepted+'</td><td>'+s.held+'</td><td>'+s.missing+'</td></tr>').join('')+
  '</tbody></table><p>'+({
   robot:'Repeated updates carry an older ID. A moving model can appear to report the same position for several frames.',
   sequencer:'Missing packets leave blank slots. The receiver never replaces a missing reading with zero.',
   monitor:'Every wrong-source reading still matches the expected number. Checking the value alone misses the entire incident.',
   scanner:'Swapping two frames preserves the packet count. Only checking the order exposes the mismatch.'
  })[run.device]+'</p><p>During the single fault, '+missed+' of 12 withheld updates have the expected number.</p>'+
  '<button id="sample" class="primary">Inspect the first mismatch</button>');
 $('sample').onclick=()=>{$('dialog').close();load(run.device,'incident',run.seed);$('jump').click()};
};
function download(type){
 const json=type==='json';
 const blob=new Blob([json?JSON.stringify(createReport(run),null,2):toCsv(run)],{type:json?'application/json':'text/csv;charset=utf-8'});
 const url=URL.createObjectURL(blob),a=document.createElement('a');
 a.href=url;a.download=['Genome-Lab',run.device,run.scenario,run.seed].join('-')+'.'+type;
 document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);$('dialog').close()
}
$('export').onclick=()=>{
 dialog('Export replay','<p>'+devices[run.device].name+' · '+labels[run.scenario]+' · Seed '+run.seed+'</p>'+
 '<button class="choice" id="json">'+icon('download')+'<span>Replay report · JSON<small>All 120 updates, the event log and the settings needed to verify this run.</small></span></button>'+
 '<button class="choice" id="csv">'+icon('report')+'<span>Frame table · CSV<small>Compare every received update with its reference in a spreadsheet or the C checker.</small></span></button><p>Reports contain synthetic data only. Verification checks replay consistency and cannot prove who ran a test or on which device.</p>');
 $('json').onclick=()=>download('json');$('csv').onclick=()=>download('csv')
};
$('open').onclick=()=>{pause();$('file').value='';$('file').click()};
$('file').onchange=async e=>{
 const f=e.target.files[0];if(!f)return;
 try{
   if(f.size>MAX_REPORT_BYTES)throw Error('Choose a JSON report under 256 KiB.');
   const check=verifyReport(await f.text());pause();
   load(check.device,check.scenario,check.seed);if(check.scenario!=='clean')$('jump').click();
   notify('Verified all 120 synthetic updates and loaded the replay.');
 }catch(err){dialog('Report rejected','<p id="error"></p><p>The current replay is unchanged. Choose an unedited JSON report exported from Genome Lab.</p>');$('error').textContent=err.message}
};
const start=location.hash.slice(1);load(Object.hasOwn(devices,start)?start:'robot','incident',42);

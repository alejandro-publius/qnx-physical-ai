import {solve,replay,inspectReceipt,policies,slot,generation} from './model.mjs';
import {compareCapture,source,checksums} from './evidence.mjs';
import {filesFor} from './kit.mjs';
import {minimum} from './proof.mjs';
import {pack} from './archive.mjs';
import {createStage} from '../twins/stage.mjs';

const $=id=>document.getElementById(id);
const fmt=n=>n.toLocaleString('en-US');
const files=JSON.parse($('source').textContent);
const numbers=n=>Array.from({length:n},(_,i)=>'<option>'+(i+1)+'</option>');
$('n').innerHTML=numbers(16).slice(1).join('');
$('sources').innerHTML=['host','1','2'].map(k=>`<a href="${source}pulse-race-${k}.txt" target="_blank" rel="noreferrer">${k==='host'?'Upstream host':'Upstream QNX · '+k+' vCPU'} ↗</a>`).join(' &nbsp; ');
const fallback=()=>{
  stage=null;$('monitor').hidden=true;$('reset').hidden=true;$('fallback').hidden=false;
  $('sim').textContent='Simulation · 2D fallback';
};
let stage,drag,run,policy=2,cursor=0,timer=null,failIndex=1n;
const canvas=$('monitor'),box=$('scene');
try{stage=createStage(canvas);stage.select('monitor')}catch{fallback()}
const state=()=>run.frames[cursor];
const idOf=num=>slot(num,run.model.slots);
const gen=num=>generation(num,run.model.slots);
const wrong=(f,k=policy)=>f.votes!==null&&f.votes[k]!==f.expected;
function scene(){
  const f=state(),got=f.votes&&!f.votes[policy]?f.live:f.held||f.live;
  $('fallbackText').textContent=`Request ${f.live} · ${f.held?'Pulse '+f.held:'Waiting'}`;
  if(!stage)return;
  stage.draw({t:cursor/5,frame:cursor,value:idOf(got),expectedSource:String(f.live),
    observedSource:String(got),observedSeq:cursor+1,fault:wrong(f)});
}
function resize(){
  if(!stage)return;
  stage.resize(box.clientWidth,box.clientHeight,Math.min(2,devicePixelRatio||1));
  if(run)scene();
}
new ResizeObserver(resize).observe(box);
canvas.onpointerdown=e=>{drag=[e.clientX,e.clientY];canvas.setPointerCapture(e.pointerId)};
canvas.onpointermove=e=>{
  if(!drag||!stage)return;
  stage.move(e.clientX-drag[0],e.clientY-drag[1]);drag=[e.clientX,e.clientY];scene();
};
canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=()=>{drag=null};
canvas.addEventListener('webglcontextlost',()=>{fallback();scene()});
$('reset').onclick=()=>{stage?.reset();scene()};
const pick=()=>({trace:run.trace,slots:run.model.slots,step:cursor+1,policy});
function updateURL(){
  const anchor='#'+new URLSearchParams(pick());
  if(location.hash!==anchor)try{history.replaceState(null,'',anchor)}catch{}
}
function stop(){
  clearInterval(timer);timer=null;$('play').textContent='Play';
}
function message(text){$('feedback').textContent=text}
function jumpTo(index,pause=true){
  if(pause)stop();
  cursor=Math.min(run.frames.length-1,Math.max(0,index));
  const f=state(),checking=!!f.votes,problem=wrong(f),observed=f.votes?.[policy];
  const describe=id=>`Request ${id} <small>ID ${idOf(id)} · Generation ${gen(id)}</small>`;
  $('pair').innerHTML=`<div><span>Latest ${f.open?'· open':'· closed'}</span>${describe(f.live)}</div>
    <div class="${problem?'warn':''}"><span>Received</span>${f.held?describe(f.held):'Waiting <small>No pulse in hand</small>'}</div>`;
  const verdict=checking?(problem?(observed?'False alert':'Missed alert'):(observed?'Correct alert':'Correctly ignored')):'Before the check';
  let why;
  if(!checking)why={Open:'The publisher opens a request and queues its notification.',Close:'The request closes. Its pulse can still be waiting in the queue or reader.',Receive:'The reader takes the oldest queued pulse. The publisher can still advance before the check.'}[f.action];
  else if(f.held!==f.live&&f.open&&idOf(f.held)===idOf(f.live))
    why=`Pulse ${f.held} and request ${f.live} share ID ${idOf(f.live)}. Their generations differ (${gen(f.held)} and ${gen(f.live)}). ${problem?'The old pulse raises a new alert.':'The generation check rejects the old pulse.'}`;
  else if(!f.open)why='The request has closed. An ID match by itself cannot show whether an alert is still due.';
  else if(f.held!==f.live)why='A newer request is open. The pulse belongs to an older request, so it must be ignored.';
  else why='The pulse belongs to the current open request. This alert is due.';
  $('explain').className=problem?'bad':checking?'good':'';
  $('explain').innerHTML=`<b>${verdict}</b><span>${why}</span>`;
  $('stepHead').textContent=`Step ${cursor+1} of ${run.trace.length} · ${f.action} ${f.id}`;
  $('prev').disabled=cursor===0;$('next').disabled=cursor===run.trace.length-1;
  for(const [i,button] of [...$('track').children].entries()){
    if(i===cursor)button.setAttribute('aria-current','step');else button.removeAttribute('aria-current');
    button.className=wrong(run.frames[i])?'fault':'';
    if(i===cursor){
      const area=$('track'),right=button.offsetLeft+button.offsetWidth;
      if(button.offsetLeft<area.scrollLeft||right>area.scrollLeft+area.clientWidth)
        area.scrollLeft=button.offsetLeft-area.clientWidth/2+button.offsetWidth/2;
    }
  }
  $('decision').textContent=checking?`${policies[policy]} says ${observed?'alert':'ignore'}. The reference says ${f.expected?'alert':'ignore'}. The versioned check says ${f.votes[3]?'alert':'ignore'}.`:
    'The reader decides only at a Check step. Use the arrows to move one event at a time.';
  $('queue').textContent='Queue  ·  '+(f.queue.length?f.queue.map(x=>'#'+x).join(' → '):'Empty');
  $('fix').textContent=policy===3?'Compare without generation':'Apply generation check →';
  $('jump').textContent=run.model.fails[policy]?'Find a failure':'Show a passing check';
  $('other').disabled=!run.model.fails[policy];
  scene();updateURL();
}
function render(next,chosen=2,step=null){
  stop();run=next;policy=chosen;
  const {model:m,frames,order}=run;
  $('n').value=String(m.n);$('pool').innerHTML=numbers(m.n).join('');$('pool').value=String(m.slots);
  for(const [id,n,p] of [['base',2,2],['reuse',3,2],['stress',16,2]])
    $(id).setAttribute('aria-pressed',String(m.n===n&&m.slots===p));
  $('count').textContent=fmt(m.total)+' legal orders · '+m.n+' requests · '+m.slots+' '+(m.slots===1?'ID':'IDs');
  $('policies').innerHTML=policies.map((name,k)=>`<button aria-pressed="${policy===k}" data-k="${k}">
    <span>${name}</span><strong class="${m.fails[k]===0n?'clean':''}">${fmt(m.fails[k])}</strong></button>`).join('');
  for(const el of $('policies').children)el.onclick=()=>{failIndex=1n;render(run,+el.dataset.k,cursor)};
  $('track').innerHTML=frames.map((f,i)=>`<button aria-label="Step ${i+1} ${f.action} request ${f.id}"><span>${i+1}</span>${f.action}<b>${f.id}</b></button>`).join('');
  [...$('track').children].forEach((b,i)=>{b.onclick=()=>jumpTo(i)});
  $('order').value=String(order);$('ordinal').textContent='of '+fmt(m.total);
  $('states').textContent=`This model counts ${fmt(m.total)} orders using ${fmt(m.states)} distinct pairs of event positions. A separate C enumerator checked every ID pool size up to six requests. Larger counts use the model only.`;
  const proof=minimum(m.n,m.slots);
  $('rule').textContent=proof.inputs.join(' + ');
  $('reason').textContent='Checked all eight combinations of inputs across '+proof.states+' possible states. '+
    (proof.pair.length?'Both examples below show open ID 1 and a pulse for ID 1. Only one deserves an alert.':'No ID is reused within this bound, so the generation adds no information.');
  $('pairActions').hidden=!proof.pair.length;
  for(const [i,point] of proof.pair.entries()){
    const b=$(i?'old':'valid');
    b.textContent=(i?'Stale pulse':'Valid pulse')+' · Order '+point.order;
    b.onclick=()=>{failIndex=1n;render(replay(point.trace,m.slots),2,point.step-1);$('explain').scrollIntoView({block:'center'})};
  }
  const fault=frames.findIndex(f=>wrong(f));
  jumpTo(step??(fault>=0?fault:frames.findIndex(f=>f.votes)));
}
function example(n,slots,k=2){
  const m=solve(n,slots);
  message('');failIndex=1n;
  render(replay(m.select(1n,m.fails[k]?k:null),slots),k);
}
$('base').onclick=()=>example(2,2,0);
$('reuse').onclick=()=>example(3,2);
$('stress').onclick=()=>example(16,2);
$('n').onchange=()=>example(+$('n').value,Math.min(+$('pool').value,+$('n').value),policy);
$('pool').onchange=()=>example(run.model.n,+$('pool').value,policy);
$('prev').onclick=()=>jumpTo(cursor-1);
$('next').onclick=()=>jumpTo(cursor+1);
$('play').onclick=()=>{
  if(timer)return stop();
  if(cursor===run.frames.length-1)jumpTo(0);
  $('play').textContent='Pause';
  timer=setInterval(()=>{jumpTo(cursor+1,false);if(cursor===run.frames.length-1)stop()},850);
};
$('fix').onclick=()=>{failIndex=1n;render(run,policy===3?2:3,cursor)};
$('jump').onclick=()=>{
  const i=run.frames.findIndex(f=>wrong(f));
  if(i>=0)return jumpTo(i);
  failIndex=1n;
  if(run.model.fails[policy])render(replay(run.model.select(1n,policy),run.model.slots),policy);
  else jumpTo(run.frames.findIndex(f=>f.votes));
};
$('other').onclick=()=>{
  const m=run.model;
  if(!m.fails[policy])return;
  failIndex=failIndex%m.fails[policy]+1n;
  if(m.select(failIndex,policy)===run.trace)failIndex=failIndex%m.fails[policy]+1n;
  render(replay(m.select(failIndex,policy),m.slots),policy);
};
$('go').onclick=()=>{
  try{
    const rank=$('order').value;
    if(!/^\d{1,18}$/.test(rank))throw Error();
    render(replay(run.model.select(BigInt(rank)),run.model.slots),policy);message('');
  }catch{message('Enter a whole order number from 1 to '+fmt(run.model.total)+'.')}
};
$('order').onkeydown=e=>{if(e.key==='Enter')$('go').click()};
$('link').onclick=async()=>{
  try{await navigator.clipboard.writeText(location.href);message('Replay link copied. It opens this step on this local Hub.')}
  catch{message('Copy the address from your browser to return to this step.')}
};
$('link').hidden=location.protocol==='file:'||!!document.querySelector('.solo');
$('export').onclick=()=>{
  stop();
  const a=document.createElement('a');
  a.href=URL.createObjectURL(pack(filesFor(files,pick())));
  a.download=`pulse-${run.model.n}-${run.order}-step-${cursor+1}.zip`;
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
};
$('import').onclick=()=>{stop();$('file').click()};
$('file').onchange=async()=>{
  const file=$('file').files[0];$('file').value='';
  if(!file)return;
  try{
    if(file.size>16384)throw Error('Use a receipt or recording smaller than 16 KiB.');
    const text=await file.text();
    if(text.trimStart().startsWith('{')){
      const data=JSON.parse(text), result=inspectReceipt(data);
      render(result,2);
      message('All '+result.model.n+' C checks match the simulation. Reported target · '+data.target+'. Source identity is unverified.');
    }else{
      const result=compareCapture(text);
      const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
      const digest=Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
      if(!Object.values(checksums).includes(digest))throw Error('Consistent events, but the file differs from the published recording.');
      example(2,2,0);
      message(`Verified ${result.mode} · 22 orders and all 44 checks match the public recording.`);
    }
  }catch(error){message(error instanceof SyntaxError?'Invalid JSON receipt.':error.message)}
};
function restore(){
  const p=new URLSearchParams(location.hash.slice(1)),trace=p.get('trace');
  if(trace)try{
    const k=Number(p.get('policy')),step=Number(p.get('step'));
    if(!Number.isInteger(k)||!policies[k]||!Number.isInteger(step)||step<1||step>trace.length)throw Error();
    return render(replay(trace,Number(p.get('slots'))),k,step-1);
  }catch{}
  example(3,2);
  if(trace)message('Invalid replay link. Showing the slot reuse example.');
}
window.addEventListener('hashchange',restore);
resize();restore();

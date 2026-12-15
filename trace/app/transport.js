/* Evidence layer for the private transport replay. */
let transportRun=null;
const primaryCaptureLabel="QNX · Boot A";
const traceSources=()=>[data.transport,data.repeat,data.linux];
let transportMessage='',transportDetails=false;
const backendName=h=>h.os==='QNX'?'QNX '+h.release+' · '+h.cpu:'Linux · '+h.cpu;
function traceChart(rows,sel){
 const small=matchMedia('(max-width:520px)').matches;
 const w=small?422:670,left=small?69:97,space=(w-left-20)/19;
 const x=n=>left+(n-1)*space, y=id=>66+42*(id-1);
 const svgText=(x,y,s,c='#c6d7f6',size=13,anchor='middle')=>`<text x="${x}" y="${y}" text-anchor="${anchor}" fill="${c}" font-size="${size}" font-weight="550">${s}</text>`;
 let out=`<svg viewBox="0 0 ${w} 264" role="group" aria-label="Recorded order. Choose a request to jump to its decision.">
 <defs><pattern id="qstripe" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(30)"><rect width="6" height="6" fill="#284579"/><path d="M0 0V6" stroke="#5279b8" stroke-width="3"/></pattern></defs>`;
 const guide=x(sel.step);
 out+=svgText(12,25,'STEP','#93b0da',12,'start');
 for(let n=1;n<=20;n++){
   out+=`<path stroke="${n===sel.step?'#daedff':'#304565'}" stroke-dasharray="${n===sel.step?'0':'2 5'}" d="M${x(n)} 40V251"/>`;
   if(n===sel.step)out+=`<rect x="${guide-15}" y="7" width="30" height="26" rx="7" fill="#e6efff"/>`;
   if(n===sel.step||((!small||n===1||n%5===0)&&(!small||Math.abs(sel.step-n)>1)))out+=svgText(x(n),25,n,n===sel.step?'#132847':'#b5cbec',13);
 }
 for(let i=1;i<=5;i++){
  const [a,b,c]=rows.filter(t=>t.id===i&&t.op!=='C');
  const z=y(i),pulse=sel.id===i,err=c.expected!==c.observed;
  const color=err?'#ff976e':c.expected?'#50e0bc':'#c5d6fb';
  out+=`<g class="jump" data-stop="${c.step}" tabindex="0" role="button" aria-label="R${i}, sent ${a.step}, received ${b.step}, checked ${c.step}">
   <title>R${i} · Priority ${a.prio} · Tag ${a.tag} · Sent ${a.step} · Received ${b.step} · Checked ${c.step}</title>
   <rect x="3" y="${z-18}" rx="6" width="${w-6}" height="36" fill="${pulse?'#9bc6ff17':'transparent'}"/>
   ${svgText(12,z+5,'R'+i,pulse?'white':'#c7d8ee',16,'start')}
   ${svgText(small?42:54,z+5,'P'+a.prio,a.prio===2?'#ffcc8e':'#9aafd0',13,'start')}
   <rect x="${x(a.step)}" y="${z-7}" width="${x(b.step)-x(a.step)}" height="14" rx="3" fill="url(#qstripe)" stroke="#749ce0"/>
   <rect x="${x(b.step)}" y="${z-7}" width="${x(c.step)-x(b.step)}" height="14" rx="3" fill="#5c92fb"/>
   <circle cx="${x(a.step)}" cy="${z}" r="4.5" fill="#cfe2ff"/>
   <circle cx="${x(b.step)}" cy="${z}" r="5" fill="#142540" stroke="#bad8ff" stroke-width="2.5"/>
   <path d="M${x(c.step)} ${z-10}l10 10-10 10-10-10Z" fill="${color}" stroke="#101f3a" stroke-width="2"/>
   ${pulse?`<circle cx="${guide}" cy="${z}" r="14" stroke="#ffffff" stroke-width="1.5" fill="none"/>`:''}
  </g>`;
 }
 return out+'</svg>';
}
function transport(){
 if(!transportRun)transportRun=hubValidate(data.transport,data.transportSource,engine,report);
 const {case:i,step:n,policy:j}=state;
 const {rows:all,header:h,pack}=transportRun;
 const rows=all.filter(r=>r.sample===i&&r.policy===j);
 const r=rows[n-1],native=h.os==='QNX';
 const from=traceSources().indexOf(pack);
 const label=from===-1?'Imported':from===0&&primaryCaptureLabel==='Local recording'?'Local recording':native?'QEMU · 1 vCPU':'Host';
 const sourceChoice=`<select id="trSource" aria-label="Select recording">${[primaryCaptureLabel,'QNX · Boot B','Linux · POSIX'].map((t,z)=>`<option value="${z}" ${from===z?'selected':''}>${t}</option>`).join('')}${from<0?'<option selected disabled>Imported run</option>':''}</select>`;
 if(r.op==='K')focus={sample:i,policy:j,step:n};
 const [o,d,k]=rows.filter(v=>v.id===r.id&&v.op!=='C');
 const valid=rows.find(t=>t.expected===1);
 const check=r.op==='K',wrong=check&&r.expected!==r.observed;
 const name={O:'Send',C:'Close',D:'Receive',K:'Check'}[r.op];
 const heading=wrong?'False alert':check?r.expected?'Real alert kept':'Stale pulse rejected':name+' R'+r.id;
 const note=check?(wrong?`R${r.id} closed before the check. Its tag matches R${r.issued}, so the old pulse triggers a warning for the wrong request.`:
 r.expected?`R${r.id} is still open. Its own pulse matches the active tag, so the warning gets through.`:
 !r.pending?'No request is open. The pending flag keeps the observer quiet.':
 `R${r.id} still carries tag ${r.tag}. R${r.issued} has tag ${r.active}, so the old pulse stays quiet.`):
 ({D:`The receiver took R${r.id} from the queue. It now holds that pulse until step ${k.step}.`,
 O:`The sender opened R${r.id} and sent tag ${r.tag} at priority ${r.prio}. Its pulse arrives at step ${d.step}.`,
 C:`The sender closed R${r.id}. Closing alone cannot withdraw a pulse the receiver has yet to check.`})[r.op];
 const first=[15,15,17,19][i];
 const routeTitle=j!==2?(i===0?'Reserve through check':'View fix'):n!==valid.step?'View valid alert':'Replay original';
 const activeTag=r.pending?'Tag '+r.active:'Closed';
 const anchor=(t,label)=>`<button class="pathItem ${n===t.step?'chosen':''}" data-stop="${t.step}"><span>${label}</span><b>Step ${t.step}</b></button>`;
 const group=rows.filter(t=>t.op==='D').map(t=>'R'+t.id).join(' → ');
 main.innerHTML=`<div class="spread tie"><div class="crumb"><a href="#home">Case library</a> / <a href="#pulse">Priority pulses</a> / Trace</div>
 <span class="badge blue">${esc(backendName(h))} · ${label}</span></div>
 <div class="top traceTop"><div><h1>Trace pulse delivery</h1>
 <p>${i===1?'Two higher-priority pulses arrive before R1. At step 15, check whether the receiver assigns R1’s alert to R5.':i===0?'With equal priorities, pulses arrive in the order they were sent.':'Change the release policy and inspect the captured decision.'}</p></div>
 <div class="actions">${sourceChoice}${btn('traceLoad','Load capture','secondary small')}${btn('traceSave','Save run','ghost small')}</div></div>
 <div id="traceMsg" role="status" ${transportMessage?'class="note traceMsg"':'hidden'}>${esc(transportMessage)}</div>
 <div class="work traceWork"><section class="box ts">
 <div class="tc"><div class="spread"><h3>Delivery order</h3><select id="trCase" aria-label="Capture case">${report.samples.map(([p,,,title],b)=>`<option value="${b}" ${b===i?'selected':''}>${title} · ${p}</option>`).join('')}</select></div>
 ${traceChart(rows,r)}
 <div class="tkey"><span><i></i>Queued</span><span><i></i>Held</span><span><i></i>Checked</span><span>P2 before P1</span></div></div>
 <div class="tsteps"><div class="spread">
 <div class="row"><button class="secondary small" id="trPrev" aria-label="Previous captured event" ${n===1?'disabled':''}>‹</button><button class="secondary small" id="trNext" aria-label="Next captured event" ${n===20?'disabled':''}>›</button>
 <b>Step ${n} / 20</b></div><small>${group}</small></div>
 <input id="trSlider" type="range" aria-label="Captured event" min="1" max="20" value="${n}"></div></section>
 <aside class="box verdict trVerdict"><div><div class="spread">${badge('Step '+n+' · '+name+' R'+r.id,wrong?'red':check?'green':'blue')}<small>Case ${i+1} of 4</small></div>
 <h2 class="${wrong?'danger':check?'ok':''}">${heading}</h2><p>${note}</p></div>
 <div class="pair ${wrong?'bad':check?'good':''}"><div class="tag"><small>${r.op==='C'?'Closed':'Pulse'} · R${r.id}</small><b>Tag ${r.tag}</b></div>
 <div class="op">${!r.pending?'·':r.active===r.tag?'=':'≠'}</div><div class="tag"><small>${r.pending?'Active':'Last'} · R${r.issued}</small><b>${activeTag}</b></div></div>
 <div class="hint">${['After four requests the next assignment wraps back to tag 0.','Taking a pulse out of the queue leaves it in the receiver’s hands. Its tag can still collide.','Hold each tag until the receiver finishes checking its pulse.'][j]}</div>
 <div class="switch"><label class="eyebrow" for="trPolicy">Recorded policy</label><select id="trPolicy">${policyNames.map((v,z)=>`<option value="${z}" ${z===j?'selected':''}>${v}</option>`).join('')}</select></div>
 <div class="actions">${btn('trStart','Reset','secondary')}${btn('trApply',routeTitle+' →','wide')}</div></aside></div>
 <section class="box pathPanel block">
 <div class="routeLine"><div><div class="eyebrow">R${r.id} · Event history</div><h3>${native?'QNX pulse':'Linux POSIX queue'}</h3></div>
 <div class="pathRow">${anchor(o,'Sent')}<span>→</span>${anchor(d,'Received')}<span>→</span>${anchor(k,'Checked')}</div>
 <button class="secondary small" id="trRaw" aria-expanded="${transportDetails}">${transportDetails?'Hide':'Show'} records ${transportDetails?'−':'+'}</button></div>
 <div class="kernelBridge">
 ${native?`<div class="bridgeRows"><span><i></i>Kernel send <b>line ${o.comm.split(' ')[0]}</b></span><span><i></i>Kernel receive <b>line ${d.comm.split(' ')[0]}</b></span><span><i></i>Application check <b>row ${k.serial}</b></span></div>`:'<span class="srcNote">Linux POSIX queue recording · application events only</span>'}
 <a href="#evidence">See 640,512 cases →</a></div>
 <div id="trRows" ${transportDetails?'':'hidden'}>
 <p>The kernel records communication. The application records the request, tags and decision. Application rows show case, policy, step, operation, request, tag, priority, latest request, pending, active tag, expected, observed and two monotonic timestamps in ns. A −1 marks an unavailable value. Sequence numbers define the timeline.</p>
 ${[...new Set([o,d,k,r])].sort((a,b)=>a.step-b.step).map(v=>`<div class="trRecord"><b>Step ${v.step} · ${({O:'Send',D:'Receive',C:'Close',K:'Check'})[v.op]} R${v.id}</b> · application line ${v.serial+1}<pre>${esc(v.line)}</pre>
 ${native?`<small>${v.comm?'Kernel communication event between probe markers':'Probe markers only · application decision or state change'}</small><pre>${[v.before,v.comm,v.after].filter(Boolean).map(esc).join('\n')}</pre>`:''}</div>`).join('')}
 <p>Each policy runs separately. Matching step numbers follow the same scripted order. They do not represent simultaneous runs.</p>
 </div></section>
 <div class="block spread"><small>${native?'120 kernel events · 241 application markers':'60 sends and 60 receives'} · 60 checked decisions · 4 cases × 3 policies</small><a href="#pulse">Compare the same step in the model →</a></div>
 <details class="box pad block"><summary>Capture a QNX run or verify this file</summary>
 <p>Two focused recordings were made in separate single-vCPU QEMU guests. To reproduce them over SSH, use the source kit on a configured QNX SDP 8 host with a dedicated one-vCPU guest. Replace qnx-lab with your existing SSH alias. The trace can contain unrelated system activity. Keep the original trace files private.</p>
 <pre>node capture/run.mjs qnx qnx-lab x86_64 run-01 --isolated-guest
node capture/run.mjs verify run-01</pre>
 <p>Load run-01/replay.json here. The verifier matches the recorded sequence, process, connection and user markers. A matching file alone cannot prove its origin. The Linux queue capture has no kernel trace.</p>
 <pre>Run  ${pack.id}
Host completion  ${pack.finished}
Source SHA-256  ${pack.source}
Binary SHA-256  ${pack.binary}
Output SHA-256  ${pack.stdout}${native?'\nKEV SHA-256  '+pack.kev+'\nFiltered SHA-256  '+pack.filtered:''}</pre>
 <div class="actions">${btn('trC','Save transport.c','secondary small')}${btn('trRestore','Restore included run','ghost small')}</div></details>
 <input id="trFile" type="file" accept=".json,application/json" hidden>`;
 function change(step){state.step=Math.max(1,Math.min(20,step));transport()}
 on('trSource',e=>{const next=traceSources()[Number(e.target.value)];if(!next)return;
   transportRun=hubValidate(next,data.transportSource,engine,report);transportMessage='';transport();},'change');
 on('trPrev',()=>change(n-1));on('trNext',()=>change(n+1));
 on('trSlider',e=>change(Number(e.target.value)),'change');
 on('trStart',()=>{state={case:1,policy:0,step:15};transport()});
 on('trCase',e=>{state.case=Number(e.target.value);change(report.samples[state.case][2])},'change');
 on('trPolicy',e=>{state.policy=Number(e.target.value);transport()},'change');
 on('trApply',()=>{if(j!==2){state.policy=2;transport()}else if(n!==valid.step)change(valid.step);else{state.policy=0;change(first)}});
 on('trRaw',()=>{transportDetails=!transportDetails;transport();if(transportDetails)$('trRows').scrollIntoView({block:'nearest'})});
 on('trC',()=>download('transport.c',data.probe));
 on('traceSave',()=>download('hub-'+h.os.toLowerCase()+'-'+pack.id.slice(0,8)+'.json',JSON.stringify(pack,null,2)+'\n','application/json'));
 for(const el of main.querySelectorAll('[data-stop]')){
   el.onclick=()=>change(Number(el.dataset.stop));
   if(el.tagName==='g')el.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();el.onclick()}};
 }
 on('traceLoad',()=>$('trFile').click());
 on('trFile',async e=>{
   const f=e.target.files[0];if(!f)return;
   const old=e.target;
   try{
     if(f.size>210000)throw Error('Choose one small replay.json file.');
     const obj=JSON.parse(await f.text());
     const run=hubValidate(obj,data.transportSource,engine,report);
     await hubIntegrity(obj,async str=>{
       if(!globalThis.crypto?.subtle)throw Error('Use a local browser with Web Crypto.');
       const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(str));
       return Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
     });
     if(!old.isConnected)return;
     transportRun=run;transportDetails=true;
     transportMessage='Imported rows match. Execution origin is self-reported.';
   }catch(err){if(!old.isConnected)return;transportMessage='Rejected. '+err.message+' Previous run retained.'}
   transport();
 },'change');
 on('trRestore',()=>{transportRun=hubValidate(data.transport,data.transportSource,engine,report);transportMessage='';transportDetails=false;transport();window.scrollTo(0,0)});
}
window.addEventListener('keydown',e=>{
 if(current==='transport'&& !['INPUT','SELECT','TEXTAREA'].includes(e.target.tagName)&&!e.metaKey&&!e.altKey&&!e.ctrlKey&&['ArrowLeft','ArrowRight'].includes(e.key)){
   e.preventDefault();$(e.key==='ArrowLeft'?'trPrev':'trNext').click();
 }
});

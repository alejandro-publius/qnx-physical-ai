
'use strict';
const engine=pulseLab(),report=pulseReport(engine);
const $=id=>document.getElementById(id);
const main=$('main'), fmt=n=>n.toLocaleString('en-US');
const esc=s=>String(s).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const badge=(s,c='')=>`<span class="badge ${c}">${s}</span>`;
const btn=(id,s,c='')=>`<button id="${id}" class="${c}">${s}</button>`;
const link=(to,s,c='')=>`<a class="button ${c}" href="#${to}">${s}</a>`;
const head=(h,p,action='')=>`<div class="top"><div><h1>${h}</h1><p>${p}</p></div><div class="actions">${action}</div></div>`;
const crumb=s=>`<div class="crumb"><a href="#home">Case library</a><span> / </span>${s}</div>`;
const on=(id,f,event='click')=>{if($(id))$(id).addEventListener(event,f)};
const policyNames=['Cycle through four tags','Release on receipt','Reserve through check'];
const stat=(a,b,c,color='')=>`<div class="stat"><div class="label">${a}</div><b class="${color}">${b}</b><small>${c}</small></div>`;
function download(name,text,type='text/plain'){
  const url=URL.createObjectURL(new Blob([text],{type}));const el=document.createElement('a');el.href=url;el.download=name;el.click();
  setTimeout(()=>URL.revokeObjectURL(url),4000);
}
function msg(s){$('notice').textContent=s;clearTimeout(msg.timer);msg.timer=setTimeout(()=>$('notice').textContent='',3800)}
const kit=()=>{download('pulse-kit.mjs',data.kit,'text/javascript');msg('Saved pulse-kit.mjs · See Codelab for commands')};
const key='hub.priority.local.1';
let state={case:1,policy:0,step:15},saved=null,pending=null,logText=data.example,current='',notice='',temporary=false;
const trace=i=>{const [p,w]=report.samples[i];return engine.replay(engine.config(p),w)};
const summarize=(i,pol,k)=>{
  const t=trace(i)[k-1],r=report.policies[pol];
  return {step:k,request:t.id,active:t.s.open?t.s.i:null,tag:t.item[r[2]],current:t.s.open?r[3](t.s):null,alert:+t.result[r[1]],expected:+t.result.expected};
};
const defaultFocus=()=>({sample:1,policy:2,step:15});
let focus=defaultFocus();
function parseReturn(text){
  if(typeof text!=='string'||text.length>49152)throw Error('Choose a report or case smaller than 48 KiB.');
  let raw=text,point=focus;
  if(text.trimStart().startsWith('{')){
    const obj=JSON.parse(text);
    if(obj?.schema!=='qnx-hub/pulse-case/1'||obj.sourceSha256!==data.sha)throw Error('This case needs the matching version of priority.c.');
    raw=obj.report;point=obj.focus;
    if(!point||!Number.isInteger(point.sample)||!report.samples[point.sample]||!Number.isInteger(point.policy)||!report.policies[point.policy]||!Number.isInteger(point.step)||!trace(point.sample)[point.step-1]?.result)throw Error('Invalid replay checkpoint.');
    if(JSON.stringify(obj.decision)!==JSON.stringify(summarize(point.sample,point.policy,point.step)))throw Error('Checkpoint decision differs from the model.');
  }
  const v=report.verify(raw,data.matrix);
  if(v.reported!=='HOST'&&!v.reported.startsWith('QNX 8.'))throw Error('This release targets QNX 8 or the host model.');
  if(v.mode!=='ALL')throw Error('Only a full report can be saved. Rerun with --all.');
  return {schema:'qnx-hub/pulse-case/1',sourceSha256:data.sha,report:raw,focus:{sample:point.sample,policy:point.policy,step:point.step},decision:summarize(point.sample,point.policy,point.step)};
}
function loadSaved(){
  try{const text=localStorage.getItem(key);if(text)saved=parseReturn(text)}catch{temporary=true}
}
function reopen(p){state={case:p.sample,policy:p.policy,step:p.step};if(location.hash==='#pulse')pulse();else location.hash='pulse'}
function goCase(i,policy=0){state={case:i,policy,step:report.samples[i][2]};if(current==='pulse')pulse();else location.hash='pulse'}
const infoPoint=p=>`${report.samples[p.sample][3]} · Step ${p.step} · ${policyNames[p.policy]}`;
const totals=data.matrix.reduce((a,r)=>[a[0]+r.paths,a[1]+r.need,...r.extra.map((v,j)=>a[j+2]+v)],[0,0,0,0,0]);
function home(){
 main.innerHTML=head('Replay library','Find a QNX failure, test a repair and take the regression with you.',`<label class="search"><input id="search" type="search" placeholder="Search cases" aria-label="Search cases"></label>`)+
 `${saved?`<div class="note good spread" style="margin-bottom:16px"><div><b>Saved regression</b> &nbsp; ${infoPoint(saved.focus)}</div>${btn('saved','Replay saved case →','secondary small')}</div>`:''}
 <section class="feature" data-find="priority two bit wrong alert sensor robot tags pulse IPC host priority replay">
 <div class="feat-copy"><div class="eyebrow">01 &nbsp; / &nbsp; Priority pulses &nbsp; · &nbsp; QNX 8 · QEMU</div><h2>An old pulse triggers a new alert.</h2>
 <p>Five requests share four tags. Watch a delayed notification pass the wrong check, then fix it in place.</p>
 <div class="actions">${btn('start','Replay failure &nbsp; →','secondary')}<a href="#transport" class="subtle">See QNX kernel events →</a></div></div>
 <div class="heroArt"><svg viewBox="0 0 530 280" role="img" aria-label="Closed request R1 and current request R5 both use tag zero. Their paths converge at a false alert.">
 <g fill="none" stroke-width="2.6"><path d="M68 68H250 Q279 68 279 96 V115 Q279 140 304 140H372" stroke="#ffc09e"/>
 <path d="M68 212H250 Q279 212 279 184 V165 Q279 140 304 140H372" stroke="#85baff"/>
 <path d="M98 108H226M98 140H247M98 172H226" stroke="#46699b" stroke-dasharray="4 6"/>
 <circle cx="402" cy="140" r="53" fill="#fd8142" fill-opacity=".08" stroke="#e49d71" stroke-opacity=".25"/>
 <circle cx="402" cy="140" r="37" fill="#ffb386" stroke="#ffd9b5"/></g>
 <g text-anchor="middle" font-size="15" font-weight="600">
 ${[0,1].map(j=>`<g transform="translate(0 ${j*144})"><rect x="36" y="46" width="65" height="44" rx="10" fill="${j?'#92c7ff':'#ffc098'}"/><text x="68" y="74" font-size="20" fill="#10203b">R${j?5:1}</text><rect x="136" y="52" width="80" height="32" rx="7" fill="#122c51" stroke="${j?'#8fbcf5':'#f7ab86'}"/><text x="176" y="73" fill="#fff">tag 0</text><text x="126" y="${j?118:26}" fill="${j?'#b3d4ff':'#ffd2b8'}" font-size="14">${j?'Current request':'Closed request'}</text></g>`).join('')}
 <text x="402" y="153" font-size="40" fill="#5b290f">!</text><text x="402" y="220" fill="#ffcbab" font-size="16">False alert</text>
 </g></svg></div></section>
 <div class="cards">
 <a class="box case" href="#station" data-find="platform reconnect qnx guest qemu 8.0 station stale display message IPC native">
 <div>${badge('02 &nbsp; / &nbsp; QNX 8 guest','green')}<h3>A display rolls back</h3><p>A stale message slips through after reconnect. Both versions finish on platform 14.</p><span class="link">Compare two guest runs &nbsp; →</span></div>
 <svg viewBox="0 0 138 93" aria-hidden="true"><rect width="138" height="93" rx="13" fill="#eff9f7"/><path d="M10 25H128 M10 47H128 M10 69H128" stroke="#c9e2e0" stroke-dasharray="3 4"/><path d="M10 74L26 63L42 47L58 29L74 57L90 22L106 22L126 12" fill="none" stroke="#da562a" stroke-width="3"/><path d="M10 74L26 63L42 47L58 29L74 29L90 22L106 22L126 12" fill="none" stroke="#08977d" stroke-width="3"/><circle cx="74" cy="57" r="5" fill="#da562a"/></svg></a>
 <a class="box case" href="#fifo" data-find="slot fifo equal priority generation pulse IPC host QNX counter wrap ticket patch review R1065">
 <div>${badge('03 &nbsp; / &nbsp; QNX 8 guest','green')}<h3>Would you merge this patch?</h3><p>A wider counter passes all 64 checks. See what happens when the sender keeps going.</p><span class="link">Review the patch &nbsp; →</span></div>
 <svg viewBox="0 0 138 93" aria-hidden="true"><rect width="138" height="93" rx="13" fill="#f0f3ff"/><g fill="none" stroke-width="3" stroke="#4161dc"><rect x="17" y="28" width="28" height="36" rx="6"/><rect x="55" y="28" width="28" height="36" rx="6" opacity=".35"/><rect x="93" y="28" width="28" height="36" rx="6"/><path d="M108 68Q69 96 30 68L32 78M30 68H41"/></g><g text-anchor="middle" fill="#2e4caa" font-size="15"><text x="31" y="52">0</text><text x="69" y="52">1</text><text x="107" y="52">0</text></g></svg></a>
 </div><p id="nothing" hidden>No matches. Try “pulse”, “guest” or “slot”.</p>
 <div class="scope spread"><span>Three offline cases. Guest results are archived. Your files stay in this browser.</span><a href="#audit">Check your own event log →</a></div>`;
 on('start',()=>goCase(1));on('saved',()=>reopen(saved.focus));
 on('search',e=>{const q=e.target.value.toLowerCase().trim();let n=0;for(const box of main.querySelectorAll('[data-find]')){box.hidden=!(box.dataset.find+' '+box.textContent).toLowerCase().includes(q);if(!box.hidden)n++}$('nothing').hidden=n>0},'input');
}
function chart(rows,n,policy){
 const x=k=>55+(k-1)*29.1, y=id=>id*41, s=rows[n-1], key=report.policies[policy][1];
 const accent=s.result?(s.result[key]!==s.result.expected?'#d3461e':'#00866c'):'#294ee4';
 let out=`<svg viewBox="0 0 635 245" role="img" aria-label="Five pulse lifetimes across twenty events. Selected step ${n}"><rect x="${x(n)-13}" width="26" height="238" rx="6" fill="${accent}" opacity=".085"/>`;
 for(let i=1;i<=20;i++)out+=`<text x="${x(i)}" y="16" font-size="12.5" fill="${n===i?accent:'#667792'}" font-weight="${n===i?700:400}" text-anchor="middle">${i}</text>`;
 for(let id=1;id<=5;id++){
   const [o,d,k]=['O','D','K'].map(e=>rows.find(r=>r.id===id&&r.e===e).step),t=rows[k-1],c=t.result[key]!==t.result.expected?'#d94b24':t.result.expected?'#00866c':'#183460',v=y(id)+5;
   out+=`<g><text x="7" y="${v+5}" font-size="15.5" fill="#243a5e" font-weight="600">R${id}</text>
   <path d="M42 ${v}H623" stroke="#e1e6f0" stroke-dasharray="3 4"/>
   <rect x="${x(o)}" y="${v-8}" width="${x(d)-x(o)+2}" height="16" rx="4" fill="#b7caff"/>
   <rect x="${x(d)}" y="${v-8}" width="${x(k)-x(d)}" height="16" rx="4" fill="#4568dc"/>
   <circle cx="${x(o)}" cy="${v}" r="5.5" fill="#3053c6"/><path d="M${x(k)} ${v-11}l11 11 -11 11 -11 -11Z" fill="${c}" stroke="white" stroke-width="1.8"/>
   ${k===n?`<circle cx="${x(k)}" cy="${v}" r="15" fill="none" stroke="${accent}" stroke-width="1.7"/>`:''}</g>`;
 }
 return out+`<line x1="${x(n)}" y1="23" x2="${x(n)}" y2="235" stroke="${accent}" stroke-dasharray="3 4" stroke-width="1.5"/></svg>`;
}
function pulse(){
 const {case:i,policy:j,step:n}=state,[p,w,stop,name]=report.samples[i],rows=trace(i);
 const t=rows[n-1],pol=report.policies[j],v=t.result,id=t.id,active=t.s.i;
 const wrong=v&&v[pol[1]]!==v.expected,yes=v&&v.expected,good=v&&!wrong;
 const tag=t.item?.[pol[2]],a=t.s.open?pol[3](t.s):null;
 const label={O:'Open request',C:'Close request',D:'Take pulse',K:'Check pulse'}[t.e];
 const valid=rows.find(z=>z.result?.expected)?.step;
 const title=wrong?'False alert':yes?'Real alert kept':v?'Stale pulse rejected':label+' R'+id;
 const desc=wrong?`R${id} is closed. Its old pulse matches R${active}’s tag, so the receiver raises an alert for the wrong request.`:yes?`The pulse belongs to the open request R${id}. The check lets this warning through.`:v?(t.s.open?`R${id}’s old pulse carries tag ${tag}. R${active} has tag ${a}, so the receiver stays quiet.`:`R${id} has already closed. No request is open, so the receiver stays quiet.`):
 ({O:`R${id} queues a pulse with tag ${tag} at priority ${p[id-1]}. Higher priorities are taken first.`,C:`Closing R${id} ends its request. A queued or held pulse can still reach a later check.`,D:`The receiver takes R${id}’s pulse from the queue. It will compare its tag at the next check.`})[t.e];
 const next=j!==2?'Apply fix':n!==valid?'Check real alert':'Review this run';
 const checkpoint=v?n:rows.find(s=>s.step>n&&s.result)?.step||stop;
 focus={sample:i,policy:j,step:checkpoint};
 main.innerHTML=crumb('01 &nbsp; / &nbsp; Priority pulses')+head('Which request owns this pulse?',i===1?'R2 and R3 jump ahead of R1. By the time R1 is checked, its tag can be reused.':'Priority pattern '+p+' · 2 is higher than 1. Ties stay in arrival order.',btn('kit','↓ &nbsp; Get C test kit','secondary')+link('transport','Trace this event →'))+`
 <section class="work"><div class="box">
 <div class="panelHead"><h3>Pulse timeline</h3><select id="sample" aria-label="Replay example">${report.samples.map(([pr,,,nm],a)=>`<option value="${a}" ${a===i?'selected':''}>${nm} &nbsp; · &nbsp; ${pr}</option>`).join('')}</select></div>
 <div class="chart">${chart(rows,n,j)}</div>
 <div class="legend"><span><i class="dot"></i>Open</span><span><i class="bar"></i>Queued</span><span><i class="bar hold"></i>Held by receiver</span><span><i class="bar check"></i>Check</span></div>
 <div class="controls"><div class="spread"><div class="row"><button class="secondary" id="prev" aria-label="Previous step" ${n===1?'disabled':''}>‹</button><button class="secondary" id="next" aria-label="Next step" ${n===20?'disabled':''}>›</button><span class="step">Step ${n} / 20</span></div><div class="events">${rows.filter(a=>a.result).map(a=>`<button data-step="${a.step}" class="${a.step===n?'':'ghost'}">${a.step}</button>`).join('')}</div></div>
 <input id="scrub" aria-label="Event number" type="range" min="1" max="20" value="${n}"></div></div>
 <aside class="box verdict"><div><div class="spread">${badge('Step '+n+' · '+label,wrong?'red':good?'green':'blue')}<small class="mono">${v?'R'+id:'Event '+t.e+id}</small></div>
 <h2 class="${wrong?'danger':good?'ok':''}">${title}</h2><p>${desc}</p></div>
 <div class="pair ${wrong?'bad':good?'good':''}"><div class="tag"><small>${t.e==='C'?'Closed':t.e==='O'?'Sent':'Received'} · R${id}</small><b>${tag==null?'—':'Tag '+tag}</b></div>
 <div class="op">${a==null||tag==null?'·':tag===a?'=':'≠'}</div><div class="tag"><small>${a==null?'No request':'Active · R'+active}</small><b>${a==null?'—':'Tag '+a}</b></div></div>
 <div class="hint">${['R5 wraps back to tag 0 after four requests.','A tag can be reused while its pulse is still in the receiver’s hands.','Only release a tag after the receiver finishes checking its pulse.'][j]}</div>
 <div class="switch"><label for="policy" class="eyebrow">Tag policy</label>
 <select id="policy">${policyNames.map((s,k)=>`<option value="${k}" ${j===k?'selected':''}>${s}</option>`).join('')}</select></div>
 <div class="row">${j===2?btn('reset','Reset','secondary'):''}${btn('apply',next+' &nbsp; →','wide')}</div></aside></section>
 <section class="box metrics">
 ${stat('Orders × priorities',fmt(totals[0]),'20,016 orders × 32 patterns')}
 ${stat('False alerts',fmt(totals[j+2]),'Across this policy’s full sweep',totals[j+2]?'danger':'ok')}
 ${stat('Required alerts kept',fmt(totals[1]),'0 missed across all patterns','ok')}
 <div class="to"><a href="#evidence">View evidence →</a><br><small>QNX 8 + host</small></div></section>
 <details class="box pad block"><summary>What changed in C?</summary><p>Keep a tag reserved while a notification is waiting or held by the receiver. Release it after the decision. The alert check can still use just the two-bit tag and the pending flag.</p><pre>if (rule != POLICY_CYCLE) busy |= 1u &lt;&lt; active;
…
int alert = should_warn(pending, active, held.tag);
…
if (rule == POLICY_CHECK) busy &amp;= &#126;(1u &lt;&lt; held.tag);</pre><p>${j===1?'Releasing at receipt misses the interval between receiving the pulse and checking it. ':''}A full request ID is used only to audit correctness. ${p} has ${fmt(data.matrix.find(x=>x.prio===p).extra[j])} false alerts under this policy in 20,016 orders.</p></details>`;
 const step=x=>{state.step=Math.max(1,Math.min(20,x));pulse()};
 on('kit',kit);on('sample',e=>goCase(+e.target.value,j),'change');
 on('policy',e=>{state.policy=+e.target.value;pulse()},'change');
 on('apply',()=>{if(j!==2){state.policy=2;pulse()}else if(n!==valid)step(valid);else location.hash='review'});
 on('reset',()=>goCase(i));on('prev',()=>step(n-1));on('next',()=>step(n+1));
 on('scrub',e=>step(+e.target.value),'change');
 for(const el of main.querySelectorAll('button[data-step]'))el.onclick=()=>step(+el.dataset.step);
}

function evidence(){
 const raw=data.host,checked=report.verify(raw,data.matrix);
 const sweeps=data.guests.map(({receipt,raw})=>{
   const proof=report.verify(raw,data.matrix);
   if(proof.mode!=='ALL'||proof.reported!=='QNX 8.0.0 x86_64'||receipt.physicalBoard!==false||receipt.sha256.source!==data.sha)throw Error('Guest receipt mismatch');
   return {receipt,raw,proof};
 });
 main.innerHTML=crumb('01 &nbsp; / &nbsp; Evidence')+head('What did the fix preserve?','QNX 8 matched the model on one and two virtual CPUs. Each policy ran on the same 640,512 cases.',btn('kit','↓ &nbsp; Get C test kit','secondary')+link('transport','Open QNX trace →'))+`
 <div class="grid">
 <section class="box pad stack"><div class="spread"><h2>Three tag policies</h2>${badge('QNX 8 · QEMU','green')}</div>
 <p>${fmt(totals[0])} cases per policy. Each case combines one legal order and one priority pattern.</p>
 <div class="scroll"><table><thead><tr><th>Policy</th><th>False alerts</th><th>Missed</th></tr></thead>
 <tbody>${policyNames.map((s,i)=>`<tr><td>${s}</td><td><strong class="${i===2?'ok':'danger'}">${fmt(totals[i+2])}</strong></td><td>0</td></tr>`).join('')}</tbody></table></div>
 <div class="note good"><b>449,432 of 449,432 required alerts kept</b><p>Turning all alerts off would fail this check. The repaired receiver still raises the alert for R5 at step 19.</p></div>
 <div class="actions">${btn('real','See the real alert →','ghost small')}${link('review','Save a regression →','secondary small')}</div></section>
 <section class="box pad stack"><div class="spread"><h2>How we checked</h2>${badge('2 guest runs','green')}</div>
 <p>Five requests, four tags, two priorities. Up to two pulses can wait and one can be held. Ties keep arrival order. The receiver processes each pulse once.</p>
 <p>Each of 32 priority patterns has 20,016 legal orders. A full request ID supplies the expected decision. Only a pending flag and a tag comparison drive the warning.</p>
 <div class="note"><b>${checked.checks} focused checks · ${checked.summaries} sweep summaries</b><p>Both guest runs match the model, the host and the Linux queue sweep on all 96 summaries. The 60 focused checks also match the host.</p></div>
 <div class="actions">${btn('raw','↓ &nbsp; Host report','secondary small')}${btn('source','↓ &nbsp; C source','secondary small')}</div></section></div>
 <section class="box pad block" id="runPanel">
 <div class="spread"><h2>QNX 8.0.0 guest evidence</h2>${badge('x86_64 · QEMU TCG','blue')}</div>
 <p>Two boots ran the full C test through QNX pulse channels. Two additional one-vCPU boots recorded the focused kernel traces. These are emulated guests. No board or sensor was connected.</p>
 ${sweeps.map(({receipt:r},i)=>`<div class="mini"><div><b>${r.vcpus} vCPU${i?'s':''} · 96 of 96 summaries matched</b><small>Run ${r.run.slice(0,12)} · ${r.finished.slice(0,19).replace('T',' ')} UTC</small></div>
 <div class="buttons"><button data-save-guest="${i}" class="small secondary">↓ Full report</button><button data-receipt="${i}" class="small secondary">↓ Receipt</button></div></div>`).join('')}
 <div class="mini"><div><b>Two focused kernel traces</b><small>Each links 120 kernel events with 240 application events.</small></div><div class="buttons">${btn('bootA','Trace A →','small ghost')}${btn('bootB','Trace B →','small ghost')}</div></div></section>
 <section class="box pad block"><div class="spread"><h3>Independent Linux queue run</h3>${badge('POSIX MQ','blue')}</div><p>The C probe sent and received five messages per case using Linux priority queues. Counts and rolling decision checksums matched across all three policies. The trace view stores 12 focused runs separately.</p><div class="actions" style="margin-top:14px"><a class="button small" href="#transport">Follow delivery →</a><button class="secondary small" id="sweepLog">Save queue summaries</button></div></section>
 <details class="box pad block"><summary>Inspect all 32 priority patterns</summary><div class="scroll"><table><thead><tr><th>Pattern</th><th>Orders</th><th>Required</th><th>Cycle errors</th><th>Receipt errors</th><th>Check errors</th></tr></thead><tbody>
 ${data.matrix.map(m=>`<tr class="${m.extra[0]?'mark':''}"><td class="mono">${m.prio}</td><td>${fmt(m.paths)}</td><td>${fmt(m.need)}</td>${m.extra.map(n=>`<td>${fmt(n)}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details>
 <details class="box pad block"><summary>Inspect the host transcript and C source digest</summary><p class="hash">SHA-256 &nbsp; ${data.sha}</p><pre class="scroll">${esc(raw)}</pre></details>
 <p class="scope">This bounded experiment measures logic. The counts are neither field failure rates nor timing measurements. A single thread scripted the message ordering. The counts describe the tested cases only.</p>`;
 for(const b of main.querySelectorAll('[data-save-guest]'))b.onclick=()=>{const t=sweeps[+b.dataset.saveGuest];download('qnx-'+t.receipt.vcpus+'vcpu-all.txt',t.raw)};
 for(const b of main.querySelectorAll('[data-receipt]'))b.onclick=()=>{const t=sweeps[+b.dataset.receipt];download('qnx-'+t.receipt.vcpus+'vcpu-receipt.json',JSON.stringify(t.receipt,null,2)+'\n','application/json')};
 for(const [idx,id] of ['bootA','bootB'].entries())on(id,()=>{transportRun=hubValidate(traceSources()[idx],data.transportSource,engine,report);transportMessage='';location.hash='transport'});
 on('sweepLog',()=>download('posix-sweep.txt',data.linuxSweep));on('real',()=>reopen({sample:1,step:19,policy:2}));on('kit',kit);on('raw',()=>download('linux-all.txt',raw));on('source',()=>download('priority.c',data.c));
}
function review(){
 const v=pending?report.verify(pending.report,data.matrix):null;
 main.innerHTML=crumb('01 &nbsp; / &nbsp; Run review')+head('Share a reproducible regression.','Review the result locally. Export a case to carry the same check into a second browser.')+`
 <div class="grid"><section class="box pad stack">
 <div class="spread"><h2>Run the C test</h2>${badge('01 · Host')}</div>
 <p>Save the kit in an empty folder. With Node.js 22+ and a C11 compiler installed, run this command.</p>
 <pre class="tight">node pulse-kit.mjs</pre><p>It compiles the C program and writes <code>return.txt</code> only when the complete output matches the model.</p>
 <div class="actions">${btn('kit','↓ &nbsp; Get C test kit')}${link('learn','Codelab','secondary')}</div>
 <div class="note"><b>Replay checkpoint</b><p>${infoPoint(pending?.focus||focus)}</p></div>
 <details><summary>Source identity</summary><p>SHA-256 of priority.c</p><div class="hash">${data.sha}</div><p>SHA-256 of pulse-kit.mjs</p><div class="hash">${data.kitSha}</div></details>
 </section>
 <section class="box pad stack"><div class="spread"><h2>Check a return</h2>${badge('02 · Review')}</div>
 <p>Open a full <code>return.txt</code> or an exported <code>pulse-case.json</code>. Files are read as data and stay local.</p>
 <input type="file" id="return" aria-label="Select return or case" accept=".txt,.json">
 <div class="actions">${btn('guest','Use QNX 8 run','ghost small')}${btn('example','Use host run','secondary small')}${btn('bad','Try a changed result','secondary small')}</div>
 <div id="reviewStatus" role="status">${notice?`<div class="note fail"><b>Rejected</b><p>${esc(notice)}</p></div>`:v?`<div class="note good"><b>Matches the model</b><p>60 checks · 96 summaries · ${esc(v.reported)} reported</p><p>Step ${pending.decision.step} · R${pending.decision.request} · ${pending.decision.alert?'alert':'quiet'} · ${pending.decision.alert===pending.decision.expected?'correct decision':'false alert reproduced'}</p></div>`:`<small>Results must match every check and all 96 summaries.</small>`}</div>
 ${pending?btn('accept',saved?'Replace local regression':'Save regression locally','wide'):''}
 </section></div>
 ${saved?`<section id="savedBox" class="box pad block"><div class="spread"><div><div class="eyebrow ok">${temporary?'Saved for this tab':'Saved in this browser'}</div><h3 style="margin-top:7px">${infoPoint(saved.focus)}</h3></div>
 <div class="actions">${btn('openSaved','Replay saved case','secondary')}${btn('export','↓ &nbsp; Export case')}</div></div>
 <p>Import this JSON in another copy of QNX Hub to verify the result and reopen the checkpoint.</p></section>`:''}
 <p class="scope">A match confirms consistency with this model. The transcript reports its own origin. A file alone cannot prove the target, execution time or authorship.</p>`;
 function check(text){try{pending=parseReturn(text);notice=''}catch(e){notice=e.message;pending=null}review()}
 on('kit',kit);on('guest',()=>check(data.guests[0].raw));on('example',()=>check(data.host));on('bad',()=>check(data.host.replace('K 12211 check 15 1 5 1 0 1 0 0','K 12211 check 15 1 5 1 0 1 0 1')));
 on('return',async e=>{const f=e.target.files[0];if(!f)return;try{if(f.size>49152)throw Error('Choose a return up to 48 KiB.');const raw=await f.text();if(current==='review')check(raw)}catch(err){pending=null;notice=err.message;review()}},'change');
 on('accept',()=>{saved=pending;pending=null;try{localStorage.setItem(key,JSON.stringify(saved));temporary=false}catch{temporary=true}review();$('savedBox').scrollIntoView({block:'nearest'});msg(temporary?'Session only. Export your case to keep it.':'Regression saved to your local library')});
 on('openSaved',()=>reopen(saved.focus));on('export',()=>download('pulse-case.json',JSON.stringify(saved,null,2)+'\n','application/json'));
}
function audit(){
 main.innerHTML=head('Did the receiver warn for the right request?','Paste a normalized event log or start with the synthetic sensor example.',btn('exampleFile','↓ &nbsp; Example log','secondary')+btn('kit','↓ &nbsp; Get C test kit'))+`
 <div class="grid"><section class="box pad stack"><div class="spread"><h2>Application events</h2>${btn('restore','Reset example','plain')}</div>
 <textarea id="events" rows="12" maxlength="8192" spellcheck="false" aria-label="Normalized event log">${esc(logText)}</textarea>
 <div class="actions">${btn('run','Audit trace →')}${btn('saveLog','Save log','secondary')}</div></section>
 <section class="box pad stack" id="auditResult" aria-live="polite"></section></div>
 <details class="box pad block"><summary>Map your application log into four events</summary>
 <p>Number requests from 1 in opening order. Record the true request ID for auditing, the actual tag and the actual decision. Use one event per line. A separate instrumented ID is essential when tags repeat.</p>
 <pre>OPEN 1 1 0     request ID, priority (1 or 2), assigned tag (0–3)
TAKE 1         ID of the pulse received
CHECK 1 1      ID of that pulse, actual alert (0 or 1)
CLOSE 1        ID of the request closed</pre>
 <p>Remove comments and extra spaces. Use 1–32 complete requests with at most one open request, two queued pulses and one held pulse. Each request emits exactly one pulse on open. Priorities and FIFO ties must match the model. Logs outside that scope are rejected. Sensor data, serial captures and device timestamps are unnecessary.</p></details>
 <p class="scope">This checks the reported decisions and models a different policy on the same event order. Test the real integration, load, deadlines and physical response separately.</p>`;
 function show(){
   logText=$('events').value;
   try{
     const a=auditTrace(logText,engine);
     $('auditResult').innerHTML=`<div class="spread"><h2>${a.wrong?a.wrong+' wrong decision'+(a.wrong>1?'s':''):'All decisions match'}</h2>${badge(logText.trim()===data.example.trim()?'Synthetic example':'Local log',a.wrong?'red':'green')}</div>
     <p>${a.checks.length} checks · ${a.wrong-a.missed} false alerts · ${a.missed} missed</p>
     <div class="scroll"><table><thead><tr><th>Step</th><th>Pulse</th><th>Active</th><th>Logged</th><th>Expected</th></tr></thead><tbody>
     ${a.checks.map(v=>`<tr class="${v.observed!==v.expected?'mark':''}"><td>${v.step}</td><td>R${v.from} · t${v.tag}</td><td>${v.active?'R'+v.active+' · t'+v.current:'—'}</td><td>${v.observed?'Alert':'Quiet'}</td><td>${v.expected?'Alert':'Quiet'}</td></tr>`).join('')}
     </tbody></table></div><div class="note good"><b>Reserve through check</b><p>${a.replayWrong} wrong decisions when the model replays this order with the repaired allocator.</p></div>
     <div class="actions">${btn('resultFile','↓ &nbsp; Audit JSON','secondary small')}${a.p==='12211'&&a.word===report.samples[1][1]?btn('seeCase','Replay this order →','ghost small'):''}</div>`;
     on('seeCase',()=>goCase(1));on('resultFile',()=>download('trace-audit.json',JSON.stringify(a,null,2)+'\n','application/json'));
   }catch(e){$('auditResult').innerHTML=`<div class="note fail"><b>Log outside the model</b><p>${esc(e.message)}</p></div><p>See the event format below, or reset the example.</p>`}
 }
 on('kit',kit);on('exampleFile',()=>download('sensor-example.txt',data.example));on('saveLog',()=>download('events.txt',$('events').value));
 on('restore',()=>{$('events').value=data.example;show()});on('run',show);
 on('events',e=>{logText=e.target.value;$('auditResult').innerHTML='<p>Run the audit to refresh the results.</p>'},'input');show();
}

function station(){
 const rec=data.station.records;
 function arr(r,j){return r.excerpt.slice(1+j*9,9+j*9).map(Number)}
 const [a,b]=[0,1].map(j=>arr(rec[0],j));
 const x=i=>52+i*69,y=v=>205-21*(v-7);
 const line=(a,c)=>`<polyline points="${a.map((v,i)=>x(i)+','+y(v)).join(' ')}" fill="none" stroke="${c}" stroke-width="3.8" stroke-linecap="round" stroke-linejoin="round"/>${a.map((v,i)=>`<circle cx="${x(i)}" cy="${y(v)}" r="5" fill="${c}" stroke="#fff" stroke-width="1.8"/>`).join('')}`;
 main.innerHTML=crumb('02 &nbsp; / &nbsp; Reconnect')+head('Both runs finish on platform 14.','Look at message five. An old connection sends platform 9 after the new one has already sent 12.',btn('records','↓ &nbsp; Guest excerpts','secondary'))+`
 <div class="grid"><section class="box pad"><div class="spread"><h2>Station display</h2>${badge('QNX 8.0.0 · x86_64','green')}</div>
 <svg class="stationChart" viewBox="0 0 570 250" role="img" aria-label="Chart of messages 1 through 8. At message 5 the original display changes to 9, while the repair keeps 12.">
 <rect x="296" y="17" width="64" height="203" rx="9" fill="#fff1e8"/>
 ${[7,9,12,14].map(n=>`<text x="10" y="${y(n)+5}" font-size="14" fill="#53637e">${n}</text><path d="M40 ${y(n)}H548" stroke="#e1e8f4"/>`).join('')}
 ${line(a,'#d24e28')}${line(b,'#058367')}
 ${a.map((_,i)=>`<text x="${x(i)}" y="242" text-anchor="middle" font-size="15" fill="#344769">${i+1}</text>`).join('')}
 <text x="${x(4)}" y="${y(12)-15}" fill="#00765c" font-weight="bold" text-anchor="middle" font-size="19">12</text>
 <text x="${x(4)}" y="${y(9)+25}" fill="#bc381c" font-weight="bold" text-anchor="middle" font-size="19">9</text></svg>
 <div class="legend"><span><i class="dot" style="background:#d24e28"></i>Original</span><span><i class="dot" style="background:#058367"></i>Generation check</span></div>
 <div class="note">The receiver accepts a newer connection and remembers its revision. A late update from the previous connection can no longer reset the display.</div></section>
 <section class="box pad stack"><div class="spread"><h2>Two archived boots</h2>${badge('QEMU · guest','green')}</div>
 <p>The station program used QNX message passing. Each guest returned eight values for each version of the receiver.</p>
 ${rec.map((r,i)=>`<div><div class="spread"><b>Boot ${i+1}</b><small>${r.utc.slice(0,19).replace('T',' ')} UTC</small></div><pre class="tight">Original   ${arr(r,0).map(v=>String(v).padStart(2)).join('  ')}
Fixed      ${arr(r,1).map(v=>String(v).padStart(2)).join('  ')}</pre></div>`).join('')}
 <small>This evidence covers the station program only. The priority pulse experiment has separate QNX 8 guest recordings.</small></section></div>
 <details class="box pad block"><summary>Inspect the archived serial excerpts</summary><p>${esc(data.station.context)}</p>${rec.map(r=>`<pre class="scroll">${esc(r.header.join('\n')+'\n…\n'+r.excerpt.join('\n'))}</pre><div class="hash">Original serial SHA-256 &nbsp; ${r.serialSha256}</div>`).join('')}</details>`;
 on('records',()=>download('station-captures.json',JSON.stringify(data.station,null,2)+'\n','application/json'));
}
function learn(){
 const lesson=(t,s)=>`<section class="box lesson"><span class="num"></span><div><h3>${t}</h3>${s}</div></section>`;
 main.innerHTML=head('Catch a stale pulse before the bench test.','A hands-on QNX 8 codelab · Start in the browser. Use a C11 compiler and Node.js 22+ for the host steps.',btn('kit','↓ &nbsp; Get C test kit'))+`
 <div class="stack steps">
 ${lesson('Follow the recorded kernel events',`<p>Open the trace and choose Show records. For R1, compare the kernel send and receive with the application check. Switch from Boot A to Boot B to repeat the same decision. Use Evidence to inspect the separate one- and two-vCPU full runs.</p><div class="actions">${link('transport','Trace the QNX pulse →','ghost small')}</div>`)}
 ${lesson('Predict which request should alert',`<p>Imagine a sensor service that reuses four tags. R1 closes while its notification is still waiting. R2 and R3 go first. At step 15 the old R1 pulse carries tag 0 and the open R5 request has the same tag. Only R5’s own pulse should alert.</p><div class="actions">${btn('try','Show step 15 →','ghost small')}</div>`)}
 ${lesson('Test the tempting fix',`<p>Choose <b>Release on receipt</b>. R1 leaves the queue at step 13. R5 opens at step 14, before the receiver checks R1. Now apply the fix to keep the tag reserved through step 15. Compare the two tags and check the real alert at step 19.</p><div class="actions">${btn('early','Start with release on receipt →','ghost small')}</div>`)}
 ${lesson('Turn it into a build check',`<p>Download the kit to an empty folder. Run the deliberately broken allocator first. It should stop at step 15 with exit code 3. The second command should pass and create <code>return.txt</code>.</p><pre>node pulse-kit.mjs --demo-bug
node pulse-kit.mjs</pre><p>Open the return in Review a run. Save the regression, export the case and open it in a second browser to compare the same checkpoint.</p><div class="actions">${link('review','Review a run →','ghost small')}</div>`)}
 ${lesson('Try your own C policy or events',`<p>Initialize a local header, edit <code>choose_tag</code> and rerun the test. The low four bits of <code>busy</code> mark reserved tags. This checks alert decisions against full request identity. Only compile source you trust.</p><pre>node pulse-kit.mjs --init
node pulse-kit.mjs --test policy.h</pre><p>Or map the decisions from your service into an event log. The trace reader checks application logic. Timing and physical behavior need a separate target test.</p><div class="actions">${link('audit','Audit events →','ghost small')}</div>`)}
 ${lesson('Optional QNX 8 target run',`<p>On a host with the QNX SDP 8 environment loaded, generate the C file and build for a matching x86_64 guest. Copy the binary to an executable directory in the guest.</p><pre>node pulse-kit.mjs --emit &gt; priority.c
qcc -Vgcc_ntox86_64 -std=c11 -O2 -DHUB_REQUIRE_QNX priority.c -o pulse</pre>
 <p>In the guest, start with <code>./pulse</code>. If it reports END, run <code>./pulse --all &gt; qnx.txt</code>. Copy qnx.txt back and run <code>node pulse-kit.mjs --verify qnx.txt</code>. Check the reported version and architecture yourself. A different order, failure or timeout is a result to investigate.</p>`)}
 </div>`;
 on('try',()=>goCase(1));on('early',()=>goCase(1,1));on('kit',kit);
}
function fifo(){
 main.innerHTML=crumb('03 &nbsp; / &nbsp; Pulse review')+'<iframe id="frame" sandbox="allow-scripts allow-downloads allow-popups allow-popups-to-escape-sandbox" title="Pulse patch review"></iframe>';
 $('frame').srcdoc=data.fifo.replace('</style>','.top .brand{display:none}.top{display:flex}.top #mode{flex:1;max-width:max-content}</style>');
}
function route(){
 const names={home,transport,pulse,evidence,audit,review,learn,station,fifo};
 const incoming=location.hash.slice(1);current=Object.hasOwn(names,incoming)?incoming:'home';
 document.querySelectorAll('header a').forEach(a=>a.classList.toggle('active',a.hash==='#'+(['station','pulse','fifo'].includes(current)?'home':current)));
 if(current!=='review'){pending=null;notice=''}
 names[current]();window.scrollTo(0,0);document.title='QNX Hub · '+(main.querySelector('h1')?.textContent||'Pulse review');
}
window.addEventListener('hashchange',route);
window.addEventListener('keydown',e=>{
 if(current!=='pulse'||['INPUT','SELECT','TEXTAREA'].includes(e.target.tagName)||e.altKey||e.ctrlKey||e.metaKey)return;
 if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();$(e.key==='ArrowLeft'?'prev':'next').click()}
});
if(location.pathname==='/trace.html'&&['127.0.0.1','localhost'].includes(location.hostname)){
 const brand=document.querySelector('a.brand');brand.href='/';brand.title='Back to the project catalog';
}
loadSaved();route();
// END

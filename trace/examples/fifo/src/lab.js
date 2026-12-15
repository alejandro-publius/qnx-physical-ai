(() => {
 const {parse,report,score,fixture,receipt,restore,gaps}=Pairs;
 for(const b of data.boots.slice(0,2))Hub.verify(b.raw,data.source,'QNX',b.run,'x86_64');
 const boots=data.boots.slice(2).map(b=>({...b,...parse(b.raw,b.source,b.run)}));
 let state={cpu:1,gap:512,delay:0,rule:'8',limit:1000,timing:false};
 const boot=()=>boots[state.cpu-1], row=()=>boot().rows.find(r=>r.gap===state.gap&&r.delay===state.delay);
 const fmt=ns=>(ns/1000).toLocaleString('en-US',{minimumFractionDigits:3,maximumFractionDigits:3})+' µs';
 const label=x=>x==='lease'?'Hold ticket':x==='quiet'?'Mute all':x==='0'?'Slot only':x+'-bit counter';
 const route=mode=>{
   stop();patchReview.stop();
   for(const [key,panel] of [['review','reviewLab'],['lab','wrapLab'],['fifo','fifoLab']]){
     $(panel).hidden=mode!==key;
     $(key+'Mode').setAttribute('aria-pressed',mode===key);
   }
   $('evidence').onclick=mode==='review'?patchReview.evidence:mode==='lab'?raw:evidence;
   if(mode==='fifo')render();
   window.scrollTo(0,0);
 };
 $('reviewMode').onclick=()=>route('review');
 $('labMode').onclick=()=>route('lab');
 $('fifoMode').onclick=$('seeFIFO').onclick=()=>route('fifo');
 $('inspectShort').onclick=()=>{
   state.rule=patchReview.rule();state.gap=512;state.delay=0;state.cpu=1;paint();route('lab');
 };
 $('rule').innerHTML=['8','lease','quiet','0','1','2','3','4','5','6','7','9'].map(x=>'<option value="'+x+'">'+label(x)+'</option>').join('');
 $('rule').onchange=()=>{state.rule=$('rule').value;paint()};
 const arc=(a,r)=>[80+Math.sin(a)*r,78-Math.cos(a)*r].map(x=>x.toFixed(2)).join(' ');
 function dial(r,bad){
   const c=bad?'#ffaf8c':'#77e7d1', active=state.rule==='lease', mute=state.rule==='quiet';
   const val=active?(r.pressure?'2 / 2':'1 / 2'):mute?'OFF':r.gen-1;
   const note=active?'tickets in use':mute?'all alerts':(r.gen===2?'slot reuse':'slot reuses');
   const ticks=Array.from({length:40},(_,i)=>'<path d="M'+arc(i*Math.PI/20,i%5?59:54)+'L'+arc(i*Math.PI/20,64)+'" stroke="'+(i%5?'#506881':c)+'" stroke-width="2"/>').join('');
   return `<div class="dial"><svg viewBox="0 0 160 155" aria-hidden="true"><circle cx="80" cy="78" r="49" fill="#12243b" stroke="#304967"/>${ticks}
   <circle cx="80" cy="14" r="5" fill="${c}"/>
   <text x="80" y="86" text-anchor="middle" font-family="var(--mono)" font-size="${active?22:28}" font-weight="600" fill="${c}">${val}</text>
   <path d="M0 78H11M149 78H160" stroke="${c}" stroke-width="2"/></svg>${note}</div>`;
 }
 function tile(r,left) {
   const gen=left?1:r.gen,slot=left?0:r.slot;
   const key=state.rule==='lease'?'Ticket '+(left?r.old:r.ticket):state.rule==='quiet'?'Muted':state.rule==='0'?'Slot '+slot:'Counter '+(gen%(2**Number(state.rule)));
   return `<div class="idTile ${left?'':'blue'}"><div>${left?'HELD PULSE':'ACTIVE REQUEST'}</div><strong>R${left?41:r.active}</strong><small>Slot ${slot} · Gen ${gen}</small><b>${key}</b></div>`;
 }
 function paint(){
   const r=row(),{rule,gap,cpu,delay}=state,s=score(r,rule,state.limit);
   const lease=rule==='lease',quiet=rule==='quiet';
   $('rule').value=rule;
   document.querySelectorAll('[data-cpu],[data-ms]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.cpu?+b.dataset.cpu===cpu:+b.dataset.ms===delay));
   $('wrapDiagram').innerHTML=tile(r,true)+dial(r,s.stale||!s.valid)+tile(r,false);
   const bad=s.stale||!s.valid;
   const headline=s.stale?'False alert':quiet?'Valid alert lost':'Correct decision';
   const sub=s.stale?'R41 passed as R'+r.active:quiet?'Both pulses were ignored':'R41 rejected · R'+r.active+' kept';
   $('outcome').innerHTML=`<div class="decision ${bad?'bad':''}">${icon(bad?'no':'yes',20)}<b>${headline}</b><span>${sub}</span></div>`;
   $('cases').innerHTML=boot().rows.filter(x=>x.delay===delay).map(x=>{
     const v=score(x,rule,null);
     return `<button class="${v.pass?'':'collision'}" data-gap="${x.gap}" aria-pressed="${x.gap===gap}">R${x.active}<small>${v.stale?'False':!v.valid?'Miss':'OK'}</small></button>`;
   }).join('');
   $('boundary').textContent=gap===512?'Try R551 →':'Try R553 →';
   $('currentNote').textContent=gap===512?'256 reuses bring the low byte back to 1.':gap===510?'One reuse before the eight-bit collision.':('The sender advanced '+gap+' request'+(gap===1?'':'s')+'.');
   $('finding').textContent=s.stale?'Two requests, one identity':quiet?'Silence hides a real alert':lease?'Reserve until checked':r.slot?'Different slots':'The counter holds here';
   $('why').innerHTML=lease?(r.pressure?
     'R41 keeps ticket 0 until the observer finishes. R'+r.active+' gets ticket 1. A third claim is refused. The sender can try again after acknowledgment.':
     'R41 and R42 use separate slots. Each can safely hold ticket 0. Try R553 to see what happens when both tickets in one slot are busy.'):
     quiet?'Muting the stale pulse also drops the current warning. Both decisions must pass.':
     r.slot?'R42 uses slot 1 while R41 owns slot 0. The slot alone distinguishes this pair. Try the same guard on R553.':
     rule==='0'?'R41 and R'+r.active+' both used slot 0. Checking only the slot confuses the old pulse with a current alert.':
     s.stale?'The observer still holds R41. After '+(r.gen-1)+' reuse'+(r.gen===2?'':'s')+', generations <strong>1</strong> and <strong>'+r.gen+'</strong> both read <strong>1</strong> in '+rule+' bit'+(rule==='1'?'':'s')+'. Both pulses pass the guard.':
     'The low '+rule+' bits distinguish these generations. A wider counter postpones the collision. A free ticket can identify an outstanding pulse without counting every reuse.';
   $('pairStats').innerHTML=`<div class="row"><span>Old pulse · R41</span><b class="${s.stale?'bad':'good'}">${s.stale?'Accepted':'Rejected'}</b></div><div class="row"><span>Real alert · R${r.active}</span><b class="${s.valid?'good':'bad'}">${s.valid?'Kept':'Missed'}</b></div>`;
   $('repair').innerHTML=(lease?'Compare 8-bit counter':'Hold ticket until checked')+icon('right',19);
   timing();
 }
 function timing(){
   const r=row(),v=score(r,state.rule,state.limit),duration=v.ns,pre=r.r1-r.s1,post=r.check-r.r1;
   $('timeLine').innerHTML=`<div class="timeRail"><span><b>${fmt(pre)}</b> to observation</span><em></em><span><b>${fmt(post)}</b> to check</span><em></em><strong class="${v.late?'bad':'good'}">${fmt(duration)} · ${v.late?'Late':'Within limit'}</strong><div class="meter"><i style="width:${duration?100*pre/duration:0}%"></i></div></div>`;
   $('timingNote').textContent='R'+r.active+' from send to check in the guest. '+(r.delay?'The observer deliberately pauses for 3 ms.':'Includes control messages and scheduling.');
   const f=report(boots,state.rule,null);
   $('aggregate').textContent=(f.pass?'Pass':'Block')+' · '+(64-f.failures.length)+'/64 identity checks';
   $('policyStatus').textContent='Both guests · 32 held and 32 current pulses · Timing scored separately';
 }
 $('cases').onclick=e=>{const b=e.target.closest('button');if(b){state.gap=+b.dataset.gap;paint();$('cases').querySelector('[aria-pressed=true]').focus({preventScroll:true})}};
 $('boundary').onclick=()=>{state.gap=state.gap===512?510:512;paint()};
 $('repair').onclick=()=>{state.rule=state.rule==='lease'?'8':'lease';paint()};
 document.querySelectorAll('[data-cpu]').forEach(b=>b.onclick=()=>{state.cpu=+b.dataset.cpu;paint()});
 document.querySelectorAll('[data-ms]').forEach(b=>b.onclick=()=>{state.delay=+b.dataset.ms;paint()});
 $('limit').oninput=()=>{const x=$('limit');if(x.value&&x.validity.valid){state.limit=+x.value;timing()}else $('timingNote').textContent='Enter 1 to 1,000,000 µs. Last valid limit is '+state.limit+' µs.'};
 $('limit').onchange=()=>{$('limit').value=state.limit;timing()};
 function raw(){
   const b=boot(),r=row(),line=b.line+1+b.rows.indexOf(r);
   modal('From the guest console',`
    <div class="kicker">QNX 8.0.0 / X86-64 / ${b.cpu} VCPU${b.cpu===1?'':'S'}</div>
    <h3>R41 → R${r.active} · serial.log line ${line}</h3>
    <p>The sender (PID ${b.sender}) calls MsgSendPulse and then MsgSend. The observer (PID ${b.observer}) reads the pulse, checks it and replies. It holds the first ticket across intervening requests.</p>
    <pre id="guestRow"></pre>
    <p>Fields in order are gap, requested pause (ms), active ID, slot, full generation, held and current tickets, collision mask, stale decision, valid decision and refusal of a third claim. The final five times are nanoseconds since the probe started.</p>
    ${box(['Collision widths (bits)',Array.from({length:10},(_,i)=>i).filter(i=>r.mask & (1<<i)).join(', ')||'None'],['R41 sent → observed',r.s0+' → '+r.r0],['Current sent → observed',r.s1+' → '+r.r1],['Check timestamp',r.check],['Held pulse age',fmt(r.check-r.s0)],['Ticket pair saturated',r.pressure?'Yes · retry after reply':'No'])}
    <p>The C probe evaluates counter widths 0–9 from the full generation in the payload. Width 0 uses just the slot. The masked comparison and the ticket comparison share the same pulse. The mute option is a simulated negative control.</p>
    <details><summary>Receipt and source hashes</summary><pre id="bridgeHashes"></pre></details>
    <div class="tags"><button class="primary" id="saveRows">Save transcript</button><button class="outline" id="saveBridge">Save bridge.c</button><button class="outline" id="showRows">All rows</button></div>
    <h3>What this establishes</h3><p>Scripted local IPC between two processes with one sender and one held pulse. Two tickets per slot require backpressure if both are busy. The next reservation is checked after acknowledgment. This setup assumes reliable delivery and a single owner. A lost acknowledgment, a crash or several writers would require a separate recovery protocol.</p><p>Two QEMU configurations share one x86-64 architecture. The intervals include synchronization and emulation. They cannot predict board timing. Hashes bind the bundled files and cannot authenticate the operator.</p>`);
   $('guestRow').textContent=r.raw;
   $('bridgeHashes').textContent=['Run '+b.run,b.start+' to '+b.end,'Serial SHA-256',b.serialHash,'C source SHA-256',b.source,'Probe ELF SHA-256 (build record)',b.program,'Receipt SHA-256',b.pin].join('\n');
   $('saveRows').onclick=()=>download('bridge-'+b.cpu+'.txt',b.raw);
   $('saveBridge').onclick=()=>download('bridge.c',data.bridge);
   $('showRows').onclick=()=>{$('guestRow').textContent=b.raw;$('showRows').hidden=true};
 }
 $('rawPair').onclick=raw;
 $('getTest').onclick=()=>{
   const c=fixture(boot(),row(),state.rule);
   modal('Take this case into C',`<h3>${label(state.rule)} · R41 and R${row().active}</h3>
    <p>The host fixture uses the two recorded inputs. It exits 1 for a false or missed alert and 0 when both decisions pass. Edit <code>accept()</code> to test your own guard. Allocation and timing stay in the QNX probe.</p>
    <button id="saveFixture" class="primary">Save pulse-case.c</button>
    <pre>cc -std=c11 -Wall -Wextra -Werror pulse-case.c -o pulse-case\n./pulse-case</pre>
    <pre id="fixtureText"></pre>`);
   $('fixtureText').textContent=c;$('saveFixture').onclick=()=>download('pulse-case.c',c);
 };
 function ci(){
   modal('Review both guests',`<p>Evaluate the selected rule on all eight request gaps, with and without the injected pause, in both QNX recordings. Every stale and valid decision must pass.</p>
    <label><input id="withLimit" type="checkbox" ${state.timing?'checked':''}> Also require every current pulse to reach its check within ${state.limit} µs</label>
    <div id="gateResult" role="status"></div><pre id="gateCmd"></pre>
    <div class="tags"><button id="saveReport" class="primary">Save JUnit</button><button id="saveReview" class="outline">Save review</button></div>
    <h3>Recheck a teammate’s review</h3>
    <p>In a second copy of this page, choose the saved JSON. Hub recomputes every decision from its own records and restores the case. The review contains settings and evidence references. It has no personal information or reviewer authentication.</p>
    <input type="file" id="openReview" aria-label="Open review JSON" accept=".json"><div role="status" id="returnStatus"></div>
    <button id="restore" class="outline" hidden>See restored case</button>
    <details><summary>Read the failed checks</summary><pre id="failedChecks"></pre></details>`);
   function refresh(){
     const r=report(boots,state.rule,state.timing?state.limit:null);
     $('gateResult').innerHTML='<h3 class="'+(r.pass?'good':'bad')+'">'+(r.pass?'Pass':'Block')+' · '+r.failures.length+' of '+r.tests.length+' failed</h3>';
     $('gateCmd').textContent='node native/verify.mjs --rule '+state.rule+(state.timing?' --limit-us '+state.limit:'')+' --junit result.xml';
     $('failedChecks').textContent=r.failures.map(x=>x.suite+' '+x.name+' · '+x.reason).join('\n')||'All passed';
     $('saveReport').onclick=()=>download('pulse-'+state.rule+(state.timing?'-'+state.limit+'us':'')+'.xml',r.xml);
     $('saveReview').onclick=()=>download('review-R'+row().active+'.json',JSON.stringify(receipt(boots,state),null,2)+'\n');
   }
   refresh();
   $('withLimit').onchange=()=>{state.timing=$('withLimit').checked;refresh()};
   let seq=0;
   $('openReview').onchange=async e=>{
     const file=e.target.files[0], token=++seq, status=$('returnStatus'), button=$('restore');
     button.hidden=true;status.textContent='';
     if(!file)return;
     try{
       if(file.size>16000)throw Error();
       const saved=restore(boots,await file.text());
       if(token!==seq||!status.isConnected)return;
       status.textContent='Verified · '+saved.checks+' checks · '+(saved.pass?'Pass':'Block')+' · '+label(saved.selection.rule);
       status.className='good';button.hidden=false;
       button.onclick=()=>{state={...saved.selection};$('limit').value=state.limit;paint();$('dialog').close()};
     }catch{if(token===seq){status.className='bad';status.textContent='Rejected. This review does not match these recordings.'}}
   };
 }
 $('handoff').onclick=ci;
 paint();route(location.hash==='#orders'?'fifo':location.hash==='#timing'?'lab':'review');
})();

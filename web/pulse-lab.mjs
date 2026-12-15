import capture from './pulse-observations.json' with {type:'json'};
import {appendFiles} from './append.mjs';

const report=capture.review.reports[0];
const records=capture.raw.split('\n');
const pairs=records.filter(r=>r.startsWith('I ')).map(line=>{
  const [,serial,slot,generation,ticket,old,current]=line.split(' ');
  return {serial:+serial,slot:+slot,generation:+generation,ticket:+ticket,old,current,line};
});
const owner=report.ownership,timing=records.filter(r=>r.startsWith('T ')).map(s=>s.split(' '));
const changes=[
  ['slot-only','Slot only','Two requests reuse the same slot. The slot number alone cannot tell them apart.'],
  ['ticket-only','Ticket only','Different slots can issue the same ticket. The receiver needs the slot too.'],
  ['low-byte','8-bit counter','Keeping only the low byte repeats the first generation after 256 uses of this slot.'],
  ['nine-bit','9-bit counter','Adding a bit delays the first collision until this slot has been reused 512 times.'],
  ['ten-bit','10-bit counter','This rule passed through R1067. Another 1,022 requests expose the same mistake.'],
  ['silent','Drop every pulse','Rejecting every alert also loses the one that belongs to the current request.'],
  ['early-reuse','Release too soon','The sender offers the held ticket again before the observer has finished with it.'],
  ['assume-release','Assume a release','An observer reply arrived without permission to release the ticket. The sender treated it as permission.'],
  ['ignore-release','Ignore a release','The observer released the second ticket. The sender kept it busy and refused useful work.'],
  ['strict-limit','Reject equality','Exactly one millisecond is within the budget. A strict comparison rejects it.'],
  ['rounded-time','Drop nanoseconds','Converting to whole microseconds before comparing can let a late alert through.']
];
const fmt=n=>n.toLocaleString('en-US');
export function pulseBundle(){
  return appendFiles(Uint8Array.from([80,75,5,6,...Array(18).fill(0)]),[
    ['host.txt',capture.raw],['junit.xml',capture.xml],
    ['review.json',JSON.stringify(capture.review,null,2)+'\n'],['review.sha256',capture.digest+'  review.json\n']
  ]);
}

export function showPulseLab({main,h,I,download}){
  document.title='A stale dashboard alert · QNX Hub';
  let chosen=4,row=2047,lost=1,time=4;
  const command='node tools/pulse-guard/mutations/verify.mjs';
  const root='https://github.com/alejandro-publius/qnx-physical-ai/tree/main/tools/pulse-guard/mutations';
  main.innerHTML=`<article class="pl-trial">
    <nav><a href="#industry/automotive">Automotive</a> / Pulse delivery</nav>
    <h1>Why did an old dashboard alert get through?</h1>
    <p class="pl-lede">The dashboard is still holding an alert for request 41. The sender reuses two places in memory, called slots. Can the receiver tell an old alert from the current one?</p>
    <div class="pl-origin">${I('terminal',15)} Linux host · two processes · POSIX pipes <span>Recorded C test</span></div>
    <section class="pl-grid">
      <aside aria-label="Choose a fault"><h2>Change one rule</h2>
        ${changes.map(([,label],i)=>`${({0:'<h3>Alert identity</h3>',6:'<h3>Ticket ownership</h3>',9:'<h3>1 ms budget</h3>'})[i]||''}
          <button data-fault="${i}" aria-pressed="false">${label} ${I('arrow',14)}</button>`).join('')}
      </aside>
      <section class="pl-scene" aria-label="Compare the two rules"></section>
    </section>
    <details><summary>How we checked the decisions</summary>
    <p>We compared each pulse with the intended request number. The C rules under test see only a slot, a generation and a ticket. The clean rule holds a ticket until its owner confirms the check. A second use of the same slot gets the other ticket.</p>
    <p>${report.detected} of ${capture.review.mutations} deliberately faulty rules disagreed with the expected answer at least once. The controls also had to pass. This measures this set of changes. It does not estimate how often real software fails.</p>
    <p>The old QNX 8 recordings cover R42 through R1067 on one and two virtual CPUs. The ticket, 8-bit and 9-bit decisions in that range agree with this host run. The new ten-bit rule, ownership cases and exact timing boundaries were tested on the host. This is a standalone exercise with illustrative dashboard wording. No vehicle or third-party cockpit ran here.</p>
    <p><a href="/select.html#pulse-patch">Open the earlier QNX test →</a> · <a href="${root}" target="_blank" rel="noopener noreferrer">C source and guest instructions ↗</a></p>
    </details>
    <section class="pl-return"><div><h2>Repeat the test</h2><p>Download the raw rows, JUnit and review. Extract to <code>returned</code>. From the Hub repository, run</p>
    <code>${command} verify returned</code><p>Or run a new test with Node.js 22.14+ and a C11 compiler.</p>
    <code>${command} host my-run</code></div>
    <button class="blue" data-export>${I('download',16)} Download evidence</button></section>
  </article>`;
  const lab=main.querySelector('.pl-trial'),scene=lab.querySelector('.pl-scene');
  const pick=(label,id,selected=false)=>`<button data-case="${id}" aria-pressed="${selected}">${label}</button>`;
  const token=(type,request,line1,line2)=>`<section><small>${type}</small><strong>${request}</strong><span>${line1}</span><span>${line2}</span></section>`;
  const compare=(name,a,b)=>`<div class="pl-check"><span>${name}</span><b>${a}</b><b class="${a===b?'pl-agree':'pl-diff'}">${b}</b></div>`;
  const identity=()=>{
    const r=pairs[row],bit=chosen+1;
    const result=x=>x==='1'?'Accept':'Reject';
    const bad=r.old[bit]!==r.old[0]||r.current[bit]!==r.current[0];
    const bits=[0,0,8,9,10,0][chosen];
    const cropped=g=>bits?`Low ${bits} bits · ${g%(2**bits)}`:'Generation · '+g;
    const number='R'+r.serial;
    return {bad,where:number,raw:r.line,html:`<div class="pl-pair">
        ${token('Held alert','R41','Slot 0 · Ticket 0',cropped(1))}
        ${token('Current alert',number,'Slot '+r.slot+' · Ticket '+r.ticket,cropped(r.generation))}
      </div>
      <div class="pl-timeline"><label for="pl-index">Inspect request <strong>${number}</strong></label>
        <input type="range" id="pl-index" min="0" max="${pairs.length-1}" value="${row}" aria-valuetext="${number}">
        <div><span>R42</span><button data-case="earlier" ${row?'':'disabled'}>Previous</button>${pick('Old limit · R1067','prefix')}${pick('First miss','first')}
        <button data-case="later" ${row===pairs.length-1?'disabled':''}>Next</button><span>R2091</span></div>
      </div>`,
      checks:compare('Held R41',result(r.old[0]),result(r.old[bit]))+
        compare('Current '+number,result(r.current[0]),result(r.current[bit])),
      message:bad?(r.old[bit]==='1'?'The old alert was accepted.':'The current alert was lost.'):'Both rules made the right decision here.',
      detail:`R41 has generation 1. ${number} has generation ${fmt(r.generation)}. ${bits?'The counter compares only the low '+bits+' bits.':'The reserved ticket rule compares both the slot and the ticket.'}`};
  };
  const allocation=()=>{
    const baseline=owner[lost],item=owner[2*(chosen-5)+lost];
    const ticket=t=>t<0?'Wait':'Ticket '+t;
    const bad=item.second!==baseline.second||item.available!==baseline.available;
    return {bad,where:lost?'Release withheld':'Release received',
      raw:records.find(s=>s.startsWith('O '+(chosen-5)+' '+lost+' ')),
      html:`<div class="pl-pair">${token('Held request','R41','Slot 0 · Ticket 0','Still in use')}
        ${token('Next request','R43','Slot 0 · Ticket '+item.second,lost?'Release withheld':'Release received')}</div>
        <div class="pl-switch">${pick('Receive release',0,!lost)}${pick('Withhold release',1,!!lost)}</div>`,
      checks:compare('Assigned to R43',ticket(baseline.second),ticket(item.second))+
        compare('Next reservation',ticket(baseline.available),ticket(item.available))+
        compare('After both release',ticket(baseline.retry),ticket(item.retry)),
      message:bad?(item.stale?'R43 reused R41’s ticket.':item.available<0?'A free ticket was refused.':'A busy ticket was offered again.'):'The two rules agree for this reply.',
      detail:'A reply always arrives. We vary whether it releases the second ticket. The last check releases both tickets and tries again.'};
  };
  const budget=()=>{
    const r=timing[time],a=r[3],b=r[chosen-5];
    const word=v=>v==='1'?'On time':'Late';
    return {bad:a!==b,where:fmt(+r[2])+' ns',raw:r.join(' '),
      html:`<div class="pl-pair">${token('Inclusive limit','1 ms','1,000,000 ns','Allowed at equality')}
        ${token(time<2?'Measured on host':'Boundary input',fmt(+r[2])+' ns',fmt(+r[2]-1e6)+' ns from limit',word(a))}</div>
        <div class="pl-switch">${['No pause','3 ms pause','−1 ns','Exact','+1 ns','+999 ns','+1 µs'].map((l,i)=>pick(l,i,i===time)).join('')}</div>`,
      checks:compare('Time to check',word(a),word(b)),message:a===b?'Both rules agree here.':a==='1'?'An on-time alert was rejected.':'A late alert was accepted.',
      detail:'The first two values came from the host clock. The five inputs around 1 ms test arithmetic with exact numbers.'};
  };
  function render(dragging=false){
    for(const b of lab.querySelectorAll('[data-fault]'))b.setAttribute('aria-pressed',String(+b.dataset.fault===chosen));
    const [id,label,why]=changes[chosen],t=report.results[id];
    const s=chosen<6?identity():chosen<9?allocation():budget();
    const focus=scene.contains(document.activeElement)?document.activeElement:null;
    const index=focus?.id==='pl-index',action=focus?.dataset.case;
    const html=`<h2>${label}</h2><p>${why}</p>${s.html}
      <div class="pl-compare"><div class="pl-check pl-heading"><span>Check</span><b>Control</b><b>Changed rule</b></div>${s.checks}</div>
      <div class="pl-result ${s.bad?'pl-miss':''}" role="status">${I(s.bad?'info':'check',19)}
        <div><strong>${h(s.message)}</strong><p>${h(s.detail)}</p></div></div>
      <details><summary>${fmt(t.misses)} of ${fmt(t.checks)} decisions changed · inspect raw row</summary>
      <code>${h(s.raw)}</code><p>${chosen<6?'Each bit in the last two columns is a decision for the held and current pulses. The first bit is the control. The others follow the order at left.':
      chosen<9?'The row gives the rule number, withheld flag, first and second tickets, stale decision, next reservation and retry. −1 means wait.':
      'The row gives the case, elapsed nanoseconds and decisions for the inclusive, strict and rounded rules. 1 means on time.'}</p></details>`;
    if(dragging){
      // Replacing a range input during a drag breaks its pointer capture.
      const next=document.createElement('template');
      next.innerHTML=html;
      const target=next.content;
      for(const selector of ['.pl-pair','.pl-timeline label','.pl-timeline div','.pl-compare','.pl-result','details'])
        scene.querySelector(selector).replaceWith(target.querySelector(selector));
      scene.querySelector('input').setAttribute('aria-valuetext','R'+pairs[row].serial);
      return;
    }
    scene.innerHTML=html;
    if(index)scene.querySelector('input').focus({preventScroll:true});
    else if(action)scene.querySelector(`[data-case="${action}"]`)?.focus({preventScroll:true});
  }
  function first(){
    if(chosen<6)row=pairs.findIndex(r=>r.old[chosen+1]!==r.old[0]||r.current[chosen+1]!==r.current[0]);
    else if(chosen<9)lost=chosen===7?1:0;
    else time=timing.findIndex(r=>r[3]!==r[chosen-5]);
  }
  lab.onclick=e=>{
    const b=e.target.closest('button');if(!b)return;
    if(b.hasAttribute('data-export'))return download('pulse-review.zip',pulseBundle());
    const action=b.dataset.case;
    if(b.hasAttribute('data-fault')){chosen=+b.dataset.fault;first();}
    else if(action==='earlier')row--;
    else if(action==='later')row++;
    else if(action==='first')first();
    else if(action==='prefix')row=1025;
    else if(chosen<9)lost=+action;
    else time=+action;
    render();
  };
  lab.oninput=e=>{if(e.target.id==='pl-index'){row=+e.target.value;render(true);}};
  first();render();
}

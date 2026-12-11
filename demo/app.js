/* Scene, controls and export for the offline exhibit. No requests leave the page. */
(() => {
  'use strict';
  const M = globalThis.ParcelModel;
  const el = id => document.getElementById(id);
  const n2 = n => String(n).padStart(2,'0');
  const make = (tag, text, parent) => {const n=document.createElement(tag);n.textContent=text;parent.append(n);return n;};
  const $ = (root, q) => root.querySelector(q);
  // Original schematic drawing: sensor fork, signal cone, roller rail, transfer
  // station, and a taped parcel. Only its projected progress changes.
  function diagram(id) {
    const rollers = Array.from({length:18},(_,i)=>`<path d="M${17+i*21} 118l13-18"/><circle cx="${18+i*21}" cy="126" r="2"/>`).join('');
    const ticks = Array.from({length:21},(_,i)=>`<path d="M${15+i*18} 154v-${i%5?3:6}"/>`).join('');
    return `<svg class="diagram" viewBox="0 8 400 155" preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false">
      <defs><pattern id="grid${id}" width="18" height="18" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".65" fill="#546059"/></pattern>
      <pattern id="warning${id}" width="7" height="5" patternUnits="userSpaceOnUse" patternTransform="skewX(-32)"><rect width="3" height="5" fill="#b8a274"/></pattern></defs>
      <rect x="3" y="16" width="394" height="125" fill="url(#grid${id})"/>
      <g fill="none" stroke="#40534c" stroke-width="1"><path d="M8 142h379M20 142l25-29m43 29 25-29m43 29 25-29m43 29 25-29m43 29 25-29M10 27v-6h7m376 0h-7m7 0v6"/></g>
      <g fill="#202f2d" stroke="#91a091" stroke-width="1.15" stroke-linejoin="round">
        <path d="M13 120 28 97h348l12 4-16 20z" fill="#37463f"/>
        <path d="M13 120h359v10H13z"/><path d="m372 120 16-19v9l-16 20z" fill="#43574d"/>
        <path d="M36 130h7l-3 11h-6zm271 0h7l-3 11h-6z"/>
      </g>
      <g fill="none" stroke="#698171" stroke-width="1.3">${rollers}</g>
      <g fill="none" stroke="#9bb6a3" stroke-width="1"><path d="M329 91V53l7-8h17v43M329 54h22M352 86l8-7V51l-7-6"/>
        <path d="m332 89 3-5h8l-3 5z" fill="#bfdab3"/><path d="M351 58h6m-6 5h6"/>
        <path d="M347 42 363 26h24" stroke="#617769"/></g>
      <path class="cone" d="m335 90-24 19h48l-20-19" fill="#c8e2a9" fill-opacity=".09" stroke="#a7caab" stroke-width=".7" stroke-dasharray="3 3"/>
      <g fill="#afc1ad" font-family="monospace" font-size="6.3" letter-spacing=".7"><text x="365" y="23">S–01</text><text x="15" y="161">0</text><text x="192" y="161">50</text><text x="363" y="161">100</text></g>
      <g fill="none" stroke="#617469" stroke-width=".9">${ticks}</g>
      <g class="parcel" transform="translate(0 0)"><path d="m27 111 28 6 34-5-16-5z" fill="#111c19" opacity=".65"/>
      <g stroke="#342e21" stroke-width="1.2" stroke-linejoin="round"><path d="m28 87 15-10 34 3-13 12z" fill="#f0d9a4"/>
      <path d="m28 87 36 5v23l-36-5z" fill="#d6ad6d"/><path d="m64 92 13-12v23l-13 12z" fill="#a98755"/>
      <path d="m43 89 14-11 8 .6-14 11.5v9.5l-8-1z" fill="#f6e5b6" stroke="none"/>
      <path d="m31 98 9 1v6l-9-1z" fill="#faf0cb" stroke="none"/></g>
      <g stroke="#58442e" stroke-width=".7"><path d="m32 99 .1 4m1.3-4 .1 4m2-4 .1 4m1-3.8 .1 4m1.7-3.5 .1 3.5"/></g></g>
      <rect x="17" y="121" width="28" height="3" fill="url(#warning${id})" opacity=".9"/><rect x="334" y="121" width="32" height="3" fill="url(#warning${id})" opacity=".9"/>
    </svg>`;
  }
  const lanes = ['A','B'].map((id,i)=>{
    const lane=document.createElement('div');lane.className='lane';
    lane.innerHTML=`<div class="laneheader"><div class="lane-ident"><span class="lane-index">${id}</span><h3 class="lane-name"><small>${i?'Corrected comparator':'Naive comparator'}</small>${i?'Freshness-aware':'Distance only'}</h3></div><span class="verdict" data-testid="lane-${id}"><span aria-hidden="true"></span><b></b></span></div>${diagram(id)}<div class="lane-read"><span class="distance"></span><b class="position"></b></div>`;
    el('lanes').append(lane);return lane;
  });
  let history, stream, clock=0, sequence=M.SCENE, receipt=null;
  const scripted=()=>stream==='script'||stream==='receipt';
  const landing = () => {sequence=M.SCENE;history=sequence.slice(0,2);stream='script';receipt=null;};
  const latest = () => M.run(history).at(-1);
  const messages={
    initial:['Before the first observation.','Both lanes hold. No clearance has been observed.'],
    ready:['Two fresh readings agree.','Both lanes say continue after two current, clear readings. Try Stall feed to take the sensor away.'],
    gap:['The feed is silent.','Both lanes hold on an explicit missing sample. Step once: the transport will deliver a cached packet from before the stall.'],
    restart:['The sensor has restarted.','The old sequence is retired. The corrected lane needs two clear readings from the new epoch.'],
    oldEpoch:['A late reading looks good.','Its distance is plausible, but its epoch is wrong. Lane B rejects this old reading.'],
    one:['One fresh reading. Not enough yet.','The corrected lane is still holding. One more consecutive clear reading is needed.'],
    near:['The parcel is too close.','Both rules see a distance below the fictional 300 mm threshold and hold. This clears the readiness streak.'],
    invalid:['This observation is invalid.','The corrected lane refuses to treat malformed data as clearance.'],
    oldTick:['This tick has already passed.','The corrected lane cannot use a late or repeated logical tick to resume.'],
    repeated:['An old packet looks clear.','The baseline sees enough distance and advances. The corrected lane sees a repeated sequence and keeps holding.'],
    jump:['The sequence skipped a reading.','The corrected lane holds and starts a new recovery streak from subsequent observations.']
  };
  function paint() {
    const states=M.run(history),s=states.at(-1),e=s.event;
    const verdicts=receipt?receipt.rows.slice(0,history.length):null;
    const imported=!!(verdicts&&verdicts.length);
    const pausePref=matchMedia('(prefers-reduced-motion: reduce)').matches;
    lanes.forEach((lane,i)=>{
      const moving=i?(imported?verdicts.at(-1).verdict==='CONTINUE':s.checked):s.baseline;
      const status=moving?'CONTINUE':'HOLD';
      const steps=i?(imported?verdicts.filter(r=>r.verdict==='CONTINUE').length:s.bSteps):s.aSteps;
      $(lane,'.lane-name small').textContent=i?(receipt?'Imported verdict':'Corrected comparator'):'Naive comparator';
      const pill=$(lane,'.verdict');pill.dataset.state=status;$(pill,'b').textContent=status;$(pill,'span').textContent=moving?'▶':'Ⅱ';
      const known=s.lastDistance!==null;
      $(lane,'.distance').textContent=i?(imported?'Receipt / '+verdicts.at(-1).reason:('Fresh / '+s.streak+' of 2')):(known?'Distance / '+s.lastDistance+' mm':'No distance / marker');
      // A new stylized parcel enters after eight advances, not at every frame.
      const slot=steps%9,g=$(lane,'.parcel'),pos=slot*34;const last=Number(g.dataset.pos||0);
      g.classList.toggle('snap',pausePref||pos<last||Math.abs(pos-last)>34);
      g.style.transform='translate('+pos+'px, 0px)';g.dataset.pos=String(pos);
      $(lane,'.position').textContent='Parcel '+n2(1+Math.floor(steps/9))+' · '+Math.round(slot/8*100)+'%';
      $(lane,'.cone').style.opacity=(!e||e.kind!=='sample'||s.reason==='oldEpoch'||s.reason==='repeated')?'.16':'1';
    });
    el('frame-counter').textContent='TICK '+n2(e?e.tick:0);
    const eventName=!e?'NO SAMPLES':e.kind==='gap'?'MISSING SAMPLE':e.kind==='restart'?'SOURCE RESTART':s.reason==='oldEpoch'?'LATE SAMPLE':'DISTANCE SAMPLE';
    el('source').textContent=(stream==='receipt'?'IMPORTED':stream==='script'?'REPLAY':'MANUAL')+' / '+eventName;
    let words=messages[s.reason];
    if(s.reason==='ready'&&e.tick!==2) words=e.tick===3&&stream==='script'
      ?['The parcel advances.','Both lanes still agree. On the next tick, the sensor stops sending readings.']
      :['The corrected lane resumes.','Two consecutive current, clear samples have arrived. Compare how far each lane advanced on the same input.'];
    if(stream==='stalled'&&s.reason==='gap')words=['Both lanes hold on a missing sample.','Step once to replay a cached reading. The source stays stalled until you restart it.'];
    if(stream==='stalled'&&s.reason==='repeated')words=['The old packet fools lane A.','The packet still says clear; its sequence has not advanced. Restart sensor, then Step twice to recover lane B.'];
    if(stream==='script'&&history.length===M.SCENE.length) words=['Both lanes finish. Their traces differ.',
      'Only the distance-only lane advanced on stale packets. Replay the incident or export the observations to compare with the native runner.'];
    if(imported) {
      const row=verdicts.at(-1),agree=(row.verdict==='CONTINUE')===s.checked;
      words=['Receipt: '+row.verdict+'.','Runner reason: '+row.reason+'. The local model independently says '+(s.checked?'CONTINUE':'HOLD')+'. '+(agree?'They agree on this observation.':'The verdicts disagree on this observation.')];
    }
    el('receipt-note').hidden=!receipt;
    el('receipt-note').textContent=receipt?('Imported '+receipt.name+' · '+receipt.rows.length+' ordered IDs matched · '+receipt.agree+'/'+receipt.rows.length+' verdicts agree with the local model. IDs do not authenticate source values or prove the runner platform. Reset replay to exit.'):'';
    el('stepTitle').textContent=words[0];el('stepCopy').textContent=words[1];
    el('fresh-meter').innerHTML='<i class="'+(s.streak>0?'on':'')+'" aria-hidden="true"></i><i class="'+(s.streak>1?'on':'')+'" aria-hidden="true"></i><span>'+s.streak+'/2 fresh</span>';
    const atEnd=scripted()&&history.length===sequence.length,maxed=!scripted()&&history.length>=80;
    el('play-label').textContent=clock?'Pause':atEnd?(receipt?'Replay receipt':'Replay incident'):stream==='receipt'?'Play receipt':stream==='script'?'Play incident':'Play';
    $(el('play'),'.glyph').textContent=clock?'Ⅱ':'▶';el('play').setAttribute('aria-pressed',String(Boolean(clock)));
    el('step').disabled=atEnd||maxed;el('stall').disabled=maxed||!!receipt;el('restart').disabled=maxed||!!receipt;
    el('play').disabled=maxed&&!clock&&!atEnd;el('play').title=clock?'Pause playback':'Play one logical tick at a time';
    $(document,'.progress b').style.width=(scripted()?100*history.length/sequence.length:100)+'%';
    const table=el('trace');table.replaceChildren();
    states.slice(1).map((x,i)=>({x,i})).slice(-8).reverse().forEach(({x,i})=>{
      const row=document.createElement('tr'),v=x.event;
      [v.tick,v.epoch,v.seq,v.kind,v.kind==='sample'?v.value+' mm':'—',x.baseline?'CONTINUE':'HOLD',receipt?receipt.rows[i].verdict:(x.checked?'CONTINUE':'HOLD')].forEach(cell=>make('td',String(cell),row));table.append(row);
    });
  }
  function stop(){if(clock){clearInterval(clock);clock=0;}}
  function nextManual(kind) {
    const s=latest(),t=history.at(-1)?.tick+1||1;
    if(kind==='restart')return M.marker(t,s.epoch+1,1,'restart');
    if(kind==='gap')return M.marker(t,s.epoch,s.seq+1,'gap');
    if(kind==='cached') {const last=history.findLast(e=>e.kind==='sample'&&e.epoch===s.epoch);
      return last?M.sample(t,last.epoch,last.seq,last.value):M.marker(t,s.epoch,s.seq+1,'gap');}
    return M.sample(t,s.epoch,s.seq+1,[422,394,379,411][(t-1)%4]);
  }
  function step(){
    if(scripted() && history.length<sequence.length)history.push(sequence[history.length]);
    else if(!scripted()&&history.length<80)history.push(nextManual(stream==='stalled'?'cached':'sample'));
    if((scripted()&&history.length===sequence.length)||(!scripted()&&history.length>=80))stop();
    paint();
  }
  el('step').onclick=()=>{stop();step();};
  el('play').onclick=()=>{
    if(clock){stop();paint();return;}
    if(scripted()&&history.length===sequence.length){history=[];}
    clock=setInterval(step,1350);step();
  };
  el('stall').onclick=()=>{stop();stream='stalled';history.push(nextManual('gap'));paint();};
  el('restart').onclick=()=>{stop();stream='fresh';history.push(nextManual('restart'));paint();};
  el('reset').onclick=()=>{stop();landing();el('receipt-feedback').textContent='';paint();};
  el('download').onclick=()=>{
    const blob=new Blob([M.csv(history)],{type:'text/csv'}),url=URL.createObjectURL(blob),a=document.createElement('a');
    a.href=url;a.download='parcel-sentinel-observations.csv';document.body.append(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  el('load-receipt').onclick=async()=>{
    const note=el('receipt-feedback');
    const smallText=async file=>{if(file.size>65536)throw new Error('Choose a CSV of 64 KiB or less.');return await file.text();};
    try{
      const file=el('receipt-file').files[0];if(!file)throw new Error('Choose the runner verdict CSV first.');
      const opt=el('observation-file').files[0],rows=M.receipts(await smallText(file));
      const options=opt?[M.observations(await smallText(opt))]:[M.SCENE,history];
      const inputs=options.find(candidate=>M.sameIds(candidate,rows));
      if(!inputs)throw new Error('No ordered ID match. Select the corresponding observation CSV as well.');
      const ours=M.run(inputs).slice(1);
      const agree=rows.filter((r,i)=>(r.verdict==='CONTINUE')===ours[i].checked).length;
      stop();sequence=inputs.slice();stream='receipt';history=sequence.slice(0,1);
      receipt={rows,name:file.name,agree};paint();
      note.textContent='Loaded '+rows.length+' reported verdicts. Lane B now replays the file; lane A stays distance-only.';
      el('play').focus();
    }catch(e){note.textContent=e.message;}
  };
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&clock){stop();paint();}});
  landing();paint();
})();

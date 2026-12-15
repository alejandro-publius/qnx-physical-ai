export function mountWrites(model,kit){
  const raw=new Blob([kit().slice(...model.compressed)]);
  Promise.resolve().then(async()=>{
    const data=await new Response(raw.stream().pipeThrough(new DecompressionStream('gzip'))).json();
    renderWrites(model,kit,data);
  }).catch(()=>{
    document.getElementById('writes').textContent='This browser could not open the compressed LCD recording. Try a recent Chrome or Safari release, or run node evidence.mjs in the LCD source folder.';
  });
}
function renderWrites(model,kit,data){
  const $=name=>document.getElementById('w'+name),txt=(name,value)=>{$(name).textContent=value};
  const tag=(kind,label)=>{const el=document.createElement(kind);el.textContent=label;return el};
  const fmt=n=>n.toLocaleString('en-US'),hex=n=>n.toString(16).toUpperCase().padStart(2,'0');
  const stream=lcdStream(),names=['Cleanup only','Report at end','Stop on error'];
  const methods=['cleanup','deferred','stop'];
  const records=methods.map(p=>data[p].log.trimEnd().split('\n'));
  // Five-column glyphs for the exact alphabet sent by the sample.
  const glyphs={
    ' ':[0,0,0,0,0], H:[127,8,8,8,127],e:[56,84,84,84,24],l:[0,65,127,64,0],o:[56,68,68,68,56],
    ',':[0,80,48,0,0],w:[60,64,48,64,60],r:[124,8,4,4,8],d:[56,68,68,72,127],'!':[0,0,95,0,0],
    C:[62,65,65,65,34],n:[124,8,4,4,120],Q:[62,65,81,33,94],N:[127,2,4,8,127],X:[99,20,8,20,99]};
  const canvas=$('Screen'),ctx=canvas.getContext('2d');
  function draw(frame){
    const lines=frame.before.slice(),active=frame.data&&frame.column!==null;
    if(active){
      const s=lines[frame.line],i=frame.column;
      lines[frame.line]=s.slice(0,i)+String.fromCharCode(frame.code)+s.slice(i+1);
    }
    ctx.clearRect(0,0,1136,210);
    for(let r=0;r<2;r++)for(let c=0;c<16;c++){
      const x=5+c*71,y=5+r*105;
      const hot=active && r===frame.line && c===frame.column;
      const bits=glyphs[lines[r][c]]??glyphs[' '];
      ctx.fillStyle=hot?'#5b4031':'#0a2732';ctx.fillRect(x,y,61,94);
      if(hot){ctx.strokeStyle='#ffbc67';ctx.lineWidth=3;ctx.strokeRect(x-2,y-2,65,98)}
      for(let a=0;a<5;a++)for(let b=0;b<7;b++){
        const on=bits[a]&(1<<b);
        ctx.fillStyle=on?(hot?'#ffc475':'#78f6d1'):(hot?'#6a503c':'#12404a');
        ctx.fillRect(x+4+a*11,y+6+b*12,9,10);
      }
    }
    canvas.setAttribute('aria-label','Intended text at this instruction. Row 1 '+(lines[0].trim()||'empty')+'. Row 2 '+(lines[1].trim()||'empty')+'.');
  }
  const allowed=['write','dual','close','clean'];
  const seed=document.querySelector('meta[name="lcd-replay"]')?.content?.split('/')??[];
  let position=+seed[0],job=null,returned=null,savedPacket=null;
  const used=new Set();
  const sha=async text=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),n=>hex(n).toLowerCase()).join('');
  if(!Number.isInteger(position)||position<1||position>7794)position=44;
  if(allowed.includes(seed[1]))$('Scenario').value=seed[1];
  function update(){
    const scenario=$('Scenario').value;
    const at=scenario==='write'?position:scenario==='dual'?44:0;
    const end=Number(scenario==='dual'||scenario==='close');
    const focus=at||7794;
    const idx=at===0?end:!end?at+1:7796;
    const result=records.map(a=>parseHost(a[idx]).row);
    const extra=at?(result[0].calls-at):0;
    const both=scenario==='dual';
    txt('Title',at?(extra?'The client attempted '+fmt(extra)+(extra===1?' more write':' more writes')+' after a failure':'The final write failed'):(end?'Cleanup failed after the last write':'All 7,794 writes succeeded'));
    txt('Lead',at?(both?'The virtual service also exits before cleanup. All three programs report failure, but only one stops at the failed write.':
      'The client that checks only cleanup exits 0 even when a write fails. Select a write to compare the three clients in the recorded tests.'):
      end?'After the final transfer, the service exits before the client closes the handle. All three versions detect the failed cleanup.':
      'With no fault, all three versions must send the same byte sequence, clean up once and return success.');
    const frame=stream.frames[Math.floor((focus-1)/6)],step=(focus-1)%6;
    const token=frame.data?(frame.code===32?'Space':'“'+String.fromCharCode(frame.code)+'”'):'Command';
    draw(frame);txt('Position',frame.phase);
    txt('Instruction',token+(frame.data?' · R'+(frame.line+1)+' C'+(frame.column+1):'')+' · 0x'+hex(frame.code));
    $('Hex').replaceChildren(...frame.bytes.map((value,i)=>{
      const b=tag('button','');b.append(tag('span',['Data','E ↑','E ↓'][i%3]),tag('strong',hex(value)));
      b.setAttribute('aria-label','Write '+(focus-step+i)+', byte 0x'+hex(value));
      b.setAttribute('aria-pressed',String(!!at&&i===step));b.onclick=()=>{move(focus-step+i);$('Hex').children[i].focus({preventScroll:true})};return b;
    }));
    txt('Byte',at?'0x'+hex(stream.writes[at-1])+' rejected · '+(step<3?'high':'low')+' nibble · '+['set data','enable high','enable low'][step%3]:'Last instruction · display clear · 6 writes');
    $('Slide').value=focus;$('At').value=focus;
    $('Prev').disabled=focus<=1;$('Next').disabled=focus>=7794;
    document.querySelectorAll('[data-write]').forEach(b=>b.setAttribute('aria-pressed',String(at===+b.dataset.write)));
    txt('ScenarioText',at?'Fail only write '+fmt(at)+(end?', then stop the service before cleanup.':'. Keep the service available for cleanup.'):
      end?'All transfers accepted. The handle becomes invalid before cleanup.':'No transfer or cleanup errors.');
    $('Outcomes').replaceChildren(...result.map((v,i)=>{
      const row=tag('div','');row.className='w-columns'+(i===2?' w-ok':'');
      const later=at?v.calls-at:0;
      const number=tag('b',at?fmt(later):'—');
      if(later)number.className='w-excess';
      row.append(tag('span',names[i]),tag('b',String(v.exit)),number,tag('b',String(v.cleanupCount)));
      return row;
    }));
    txt('Interpret',at?(extra?'Only the client that stops on error avoids further writes. The exit code alone cannot show this difference.':'There are no later writes to suppress. Both error checks catch the final failure.'):
      end?'All three paths call cleanup exactly once and report its error.':'The normal path is unchanged. The ordering and data checksums agree.');
    const native=[...(returned&&returned.at===at?[returned]:[]),...model.guests].map(g=>({...g,subset:g.rows.filter(r=>r.at===at&&r.end===end)})).filter(g=>g.subset.length===3);
    txt('Origin',native[0]?.custom?'Returned QNX service · '+native[0].cpu+' vCPU':native.length===2?'QNX service · 2 and 4 vCPU':native.length?'QNX service · '+native[0].cpu+' vCPU':'Application test · QNX and Mac');
    txt('Detail',native.length?'The guest service counted each transaction. The app-level tests also agree.':'The host and QNX app tests inject the return code. This position has no service-level recording.');
    txt('RawLegend',native.length?'Each row lists the policy, fault position, service exit flag, LCD marker, attempts, failed index, byte, accepted count, checksum, write status, cleanup count, cleanup status, close error, cached handle, mutex, app return and process exit.':'Rows below come from the application-level double. No service recording exists at this position.');
    const service=native.map(g=>g.cpu+' vCPU · QNX 8.0.0 · boot '+g.token.slice(0,10)+(g.custom?' · returned test block':' · qnx'+g.cpu+'.txt')+'\n'+g.subset.map(t=>'L'+t.line+'   '+t.raw).join('\n')).join('\n\n');
    const app='QNX application test and host · identical rows\nFault, teardown, calls, failed index, byte, accepted, checksum, cleanups, cleanup status, calls after cleanup, app return\n'+
      methods.map((m,i)=>m.padEnd(10)+' '+records[i][idx]).join('\n');
    txt('Raw',(service?service+'\n\n':'')+app);
    txt('Coverage','The QNX resource manager ran 168 trials covering 28 different single-write positions and controls. The separate application test runs 7,794 single-write failures and four controls per implementation on both QNX x86_64 and macOS. FNV-1a checks the attempted byte sequence. These totals are test counts, not field failure rates. ARM64 is build-only.');
    txt('CheckTitle','Check write '+fmt(at||44)+' and three controls');
    $('Kit').textContent='Download test kit';
  }
  function move(n){
    position=Math.min(7794,Math.max(1,Math.round(n)||1));$('Scenario').value='write';update();
  }
  $('Slide').oninput=e=>move(+e.target.value);
  $('At').onchange=e=>move(+e.target.value);
  $('At').onkeydown=e=>{if(e.key==='Enter')move(+e.target.value)};
  $('Prev').onclick=()=>move(+$('At').value-1);$('Next').onclick=()=>move(+$('At').value+1);
  document.querySelectorAll('[data-write]').forEach(b=>b.onclick=()=>move(+b.dataset.write));
  $('Scenario').onchange=update;
  $('View').onclick=()=>{$('Proof').hidden=false;$('Proof').scrollIntoView({block:'start'})};
  $('Hide').onclick=()=>{$('Proof').hidden=true;scrollTo(0,0)};
  $('Save').onclick=()=>{
    const fresh=cleanSession.cloneNode(true);
    fresh.querySelector('meta[name="lcd-replay"]').content=position+'/'+$('Scenario').value;
    fresh.querySelector('meta[name="r-session"]').content='';
    fresh.querySelector('meta[name="lcd-native"]').content=savedPacket&&returned.at===position&&$('Scenario').value==='write'?btoa(JSON.stringify(savedPacket)):'';
    download(new Blob(['<!doctype html>\n'+fresh.outerHTML],{type:'text/html'}),'QNX-LCD-'+$('Slide').value+'.html');
  };
  txt('Diff',model.callerPatch);
  const notify=(message,state)=>{txt('Return',message);$('Return').dataset.state=state};
  $('Kit').onclick=()=>{
    const at=$('Scenario').value==='write'?position:44;
    const id=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>hex(b).toLowerCase()).join('');
    job=lcdJob(model.contract,at,id);
    download(appendSelection(kit(),job,model.patch),'QNX-LCD-'+at+'-'+id.slice(0,8)+'.zip');
    $('Checked').replaceChildren();
    notify('Write '+fmt(at)+' · request '+id.slice(0,8)+'. Run the kit and open a matching result.','wait');
  };
  async function receive(data,inPage){
    const pending=job;
    const g=await readNative(data,model,pending,sha);
    if(pending!==job)throw Error('A new request replaced this comparison.');
    if(pending && used.has(g.token))throw Error('This request already has a QNX return.');
    if(pending)used.add(g.token);
    returned=g;savedPacket=data;
    if(inPage)update();else move(g.at);
    notify((pending?'New QNX return':'Saved QNX replay')+' · write '+fmt(g.at)+' · 12 / 12 rows match · 5 matching executables · '+g.cpu+' vCPU.','pass');
  }
  $('Open').onclick=()=>$('File').click();
  $('File').onchange=async e=>{
    const file=e.target.files[0];e.target.value='';if(!file)return;
    $('Checked').replaceChildren();
    try{
      if(file.size>8192)throw Error('Select a JSON report up to 8 KiB.');
      const data=JSON.parse(await file.text());
      if(data?.schema==='hub.lcd.native/1'){await receive(data,false);return}
      const checked=inspectGate(data,model.contract,job);
      const who=model.source===data.source?'fixed source':model.deferred===data.source?'deferred control':'other source';
      move(data.job.at);
      const label=job?'Matching request':'Saved result';
      notify(label+' · '+who+' · '+checked.passed+' / 4 host checks passed. '+(checked.first||'Source SHA-256 '+data.source.slice(0,12)+'…'),checked.first?'fail':'pass');
      $('Checked').replaceChildren(...checked.rows.map(({actual:v,at,end,why},i)=>{
        const n=tag('div','');
        n.append(tag('b',['Clean control','Write failure','Cleanup failure','Both failures'][i]),tag('span','Exit '+v.exit+' · '+fmt(v.calls)+' writes · '+v.cleanupCount+' cleanup'+(v.cleanupCount===1?'':'s')));
        if(why)n.append(tag('span',why));return n;
      }));
    }catch(err){notify('Could not compare this result. '+err.message,'fail')}
  };
  update();
  const carry=document.querySelector('meta[name="lcd-native"]')?.content;
  if(carry){
    Promise.resolve().then(()=>receive(JSON.parse(atob(carry)),true)).catch(e=>notify('Could not open the replay. '+e.message,'fail'));
  }
}

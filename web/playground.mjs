function mountPlayground(model,resolveArchive,settings,kit){
  const $=k=>document.getElementById('pg'+k),set=(k,v)=>{$(k).textContent=v};
  const root=document.getElementById('playground');
  const elem=(tag,text='',cls='')=>{const el=document.createElement(tag);el.textContent=text;if(cls)el.className=cls;return el};
  const txt=n=>n.toLocaleString('en-US'),hex=n=>'0x'+n.toString(16).toUpperCase().padStart(2,'0');
  const hexBytes=buf=>Array.from(new Uint8Array(buf),x=>x.toString(16).padStart(2,'0')).join('');
  const hash=async s=>hexBytes(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)));
  const save=(data,file,type='text/plain')=>download(new Blob([data],{type}),file);
  const button=(title,fn)=>{const el=elem('button',title);el.type='button';el.onclick=fn;return el};
  const show=(s,bad=false)=>{$('Message').hidden=!s;$('Message').dataset.error=String(bad);set('Message',s)};
  const initial={stock:44,cleanup:44,deferred:44,miss:194,changed:115};
  let key='cleanup',at=44,end=0,archive,engine,active=null,waiting=null,scanToken=0,fileToken=0,busy=false;
  const previous=new Map();
  const request=()=>active??=makeCase(engine,key,at,end,hexBytes(crypto.getRandomValues(new Uint8Array(16))));
  function renderHero(a,b){
    let title,lead;
    if(key==='miss'&&!a.why){
      title='This write passes. Will the others?';
      lead='This version deliberately skips one error check. Scan all writes to find the transfer that gets through.';
    }else if(key==='changed'){
      title=a.first?'The first wrong byte is at write '+txt(a.first)+'.':'The fault masks a later error.';
      lead=a.first?'The program tries to print “?” instead of “!”. Its exit code can still look correct. Compare the bytes or scan every write.':
        'Both programs stopped before the wrong character. Run the full scan to test the rest of the message.';
    }else if(a.later){
      title='One failed write. '+txt(a.later)+' more '+(a.later===1?'attempt.':'attempts.');
      lead=(a.row.exit?'Both clients report an error. Only the repair stops at the rejected write.':
        'The '+(key==='miss'?'deliberately flawed client':key==='stock'?'original sample':'client')+' reports success. The repair stops at write '+txt(at)+', cleans up and reports failure.');
    }else if(a.why){
      title='The final write failed silently.';
      lead='There are no later writes to count. Check the exit status to see which client detected the fault.';
    }else{
      title='Both clients passed this case.';
      lead='They stopped on the failed transfer, cleaned up once and returned an error. Change the position or scan the entire sequence.';
    }
    set('Title',title);set('Lead',lead);
  }
  function renderTrace(a){
    const index=Math.floor((at-1)/6),n=(at-1)%6,frame=engine.pattern.frames[index];
    const clean=engine.run(key,0,0,true).bytes;
    const data=clean.subarray(index*6,index*6+6),value=(data[0]&240)|(data[3]>>4);
    const mark=frame.data?(value===32?'Space':'“'+String.fromCharCode(value)+'”'):'Command';
    set('Frame','Instruction '+txt(index+1)+' / 1,299');
    set('Char',mark+(frame.data?' · Row '+(frame.line+1)+', column '+(frame.column+1):' · '+frame.phase));
    set('Which',frame.data?frame.phase+(value!==frame.code?' · expected “'+String.fromCharCode(frame.code)+'”':''):'LCD controller instruction');
    set('Hex',hex(value));
    // This is an enable-bit diagram from the clean control, not a sampled electrical signal.
    const svgNS='http://www.w3.org/2000/svg';
    const steps=Array.from(data,(byte,i)=>{
      const pos=index*6+i+1,label=['Data','E ↑','E ↓'][i%3];
      const b=button('',()=>{select(key,pos,end);$('Steps').children[i].focus({preventScroll:true})});
      const svg=document.createElementNS(svgNS,'svg');
      svg.setAttribute('viewBox','0 0 70 20');svg.setAttribute('preserveAspectRatio','none');svg.setAttribute('aria-hidden','true');
      const line=document.createElementNS(svgNS,'path');
      line.setAttribute('d',byte&4?'M0 17H7V3H70':i%3===2?'M0 3H7V17H70':'M0 17H70');
      line.setAttribute('stroke','currentColor');line.setAttribute('stroke-width','2');line.setAttribute('fill','none');
      svg.append(line);
      b.append(elem('span',label),svg,elem('b',hex(byte)),elem('span','#'+pos));
      b.setAttribute('aria-label','Fail write '+pos+' · '+hex(byte));
      b.setAttribute('aria-pressed',String(i===n));
      return b;
    });
    $('Steps').replaceChildren(...steps);
    set('Focus','Write '+txt(at)+' · '+['data','enable high','enable low'][n%3]);
    set('Rejected',hex(a.row.byte)+' rejected');
    set('Caption','Clean transfer sequence · Select any byte to fail it and rerun both C clients.');
  }
  function renderRow(t){
    const r=t.row,el=elem('div');
    el.setAttribute('role','row');el.dataset.pass=String(!t.why);
    const add=(v,cls='')=>{const c=elem('span',v,cls);c.setAttribute('role','cell');el.append(c);return c};
    add(labels[t.name]);
    const track=add(txt(r.calls),'pg-meter'),meter=elem('meter');
    meter.max=7794;meter.value=r.calls;meter.setAttribute('aria-label','Writes attempted');track.append(meter);
    add(txt(t.later));add(String(r.cleanupCount));add(String(r.exit));add(t.why?'Fail':'Pass','pg-badge');
    el.title=[r.calls+' attempts',r.cleanupCount+' cleanup',t.why||'All checks passed'].join(' · ');
    return el;
  }
  function renderEvidence(rows){
    let matched=0,service=0,bulk=0;
    const logs=rows.map(r=>{
      const {saved,device,agreement}=archive.lookup(r);
      if(!agreement)throw Error('A recorded QNX measurement differs from this run.');
      if(saved||device.length)matched++;
      if(device.length)service++;if(saved)bulk++;
      const c=model.clients[r.name];
      return [labels[r.name]+'   '+(r.why?'FAIL · '+r.why:'PASS'),
        'C source  '+c.source,'Wasm      '+c.wasm,'Browser   '+r.raw,
        ...(saved?['application.txt.gz · L'+saved.line+'   '+saved.raw]:[]),
        ...device.map(e=>e.path+' · '+e.cpu+' vCPU · L'+e.line+'   '+e.raw),
        ...(!saved&&!device.length?['No saved QNX case for this input.']:[])].join('\n');
    });
    const proof=service===2?'Both clients match recorded QNX service runs.':matched===2?'Both clients match saved QNX measurements.':
      matched===1?'One client has matching QNX evidence.':'Browser run only. This case has no saved QNX match.';
    set('Proof',proof);
    set('Sources','Same source and fault. The saved QNX application test used a simulated bus ('+bulk+'/2 clients). The separate service test used a QNX resource manager ('+service+'/2). The trace shows logical transfers, without hardware timing.');
    set('Raw',['Browser and application columns','write, cleanup fault, attempts, rejected write, byte, accepted count, stream hash, cleanups, cleanup status, writes after cleanup, exit','','QNX application boot '+model.bulk,...logs].join('\n\n'));
  }
  function render(){
    const rows=pairFor(key).map(k=>engine.run(k,at,end,true));
    $('At').value=$('Range').value=String(at);$('End').checked=Boolean(end);$('Policy').value=key;
    $('Range').setAttribute('aria-valuetext','Write '+txt(at)+' of 7,794');
    $('Prev').disabled=at===1;$('Next').disabled=at===7794;
    for(const b of $('Presets').children)b.setAttribute('aria-pressed',String(b.dataset.pg===key+'/'+at));
    set('CaseLabel','Write '+txt(at)+(end?' + cleanup failure':' · normal cleanup'));
    renderHero(...rows);renderTrace(rows[0]);
    $('Results').replaceChildren(...rows.map(renderRow));
    renderEvidence(rows);
    set('Fix',repairs[key]==='guard'?'The repaired client guards every transfer, preserves the intended text and stops at the first error. The exercise uses a deliberately altered sample.':
      'The repair propagates errors from the low-level transfer to main. It calls cleanup once, even if rendering failed. The patch applies to the original sample at 4d3db29.');
    set('Code',model.patches[repairs[key]].text);
  }
  function select(next,n,close,imported=false){
    fileToken++;show('');
    if(next!==key){
      cancelScan();$('Summary').hidden=true;$('Code').hidden=true;$('Diff').setAttribute('aria-expanded','false');set('Diff','View patch');
    }
    key=next;at=Math.max(1,Math.min(7794,Math.round(n)||at));end=close;
    active=imported||null;
    render();
  }
  function cancelScan(){
    scanToken++;
    if(busy)$('Summary').hidden=true;
    busy=false;set('Scan','Scan all 7,794 writes →');
  }
  function scanned(result,appCount,serviceCount){
    const [a,b]=result.results;
    set('Heading',txt(a.failing)+' failing '+(a.failing===1?'position':'positions')+' → '+txt(b.failing));
    set('Done',txt(result.total)+' browser runs');
    set('Description','The repair passed '+txt(b.passed)+' of '+txt(b.count)+' cases. Each write was rejected twice, with and without a cleanup fault, plus two controls. '+(a.controlFailures?'The original also failed '+a.controlFailures+' control cases. ':'')+'The six slots below count failing positions before repair. Select a slot to inspect its first failure.');
    $('Histogram').replaceChildren(...a.byStep.map((n,i)=>{
      const b=button('',()=>{select(key,a.first[i],0);$('Title').scrollIntoView({block:'center'})});
      b.disabled=!n;b.append(elem('small','Slot '+(i+1)),elem('b',txt(n)));return b;
    }));
    $('ScanEvidence').hidden=false;
    set('ScanEvidence',txt(appCount)+' saved QNX application rows and '+txt(serviceCount)+' saved service observations matched. '+txt(result.regressed)+' positions regressed.');
    $('Progress').hidden=true;
  }
  async function scan(){
    if(busy){cancelScan();return}
    const token=++scanToken;
    const current=()=>token===scanToken;
    busy=true;set('Scan','Cancel scan');
    $('Histogram').replaceChildren();$('ScanEvidence').hidden=true;
    $('Progress').hidden=false;$('Progress').value=0;$('Summary').hidden=false;
    set('Heading','Scanning both clients');set('Done','Starting…');
    set('Description','Running the bundled C programs locally and checking the available QNX records.');
    $('Summary').scrollIntoView({block:'nearest'});
    let appCount=0,serviceCount=0;
    try{
      const result=await sweep(engine,key,{
        current,pause:()=>new Promise(done=>setTimeout(done,0)),
        progress:(n,total)=>{$('Progress').value=n;set('Done',txt(n)+' / '+txt(total))},
        observe:t=>{
          const match=archive.lookup(t);
          if(!match.agreement)throw Error('Different QNX observation at write '+t.at+'.');
          appCount+=Number(!!match.saved);serviceCount+=match.device.length;
        }
      });
      if(current()&&result)scanned(result,appCount,serviceCount);
    }catch(e){if(current()){set('Heading','Scan interrupted');set('Description',e.message);$('Progress').hidden=true}}
    finally{if(current()){busy=false;set('Scan','Scan all 7,794 writes →')}}
  }
  function remember(r){
    previous.set(r.id,r);
    if(previous.size>60)previous.delete(previous.keys().next().value);
  }
  function controls(){
    $('Open').onclick=()=>$('File').click();
    $('File').onchange=async e=>{
      const f=e.target.files[0];e.target.value='';if(!f)return;
      const ticket=++fileToken;
      try{
        if(f.size<=0||f.size>65536)throw Error('Choose one JSON result under 64 KiB.');
        const packet=JSON.parse(await f.text());
        const isCase=packet?.schema==='hub.playground.case/1';
        const result=isCase?{request:verifyCase(engine,packet),summary:'Replayed all eight observations in this browser.'}:
          await verifyReply(engine,packet,settings,hash,previous.get(packet?.request?.id)||null);
        if(ticket!==fileToken)return;
        const r=result.request,issued=previous.has(r.id);
        select(r.key,r.at,r.end,r);
        const from=isCase?'':issued?' · Matches a case saved here.':' · Separate request replayed.';
        show(result.summary+from+' Authorship is unverified.');
        if(issued&&r.id===waiting&&!isCase)set('Pending','Matched case '+r.id.slice(0,10)+' · '+result.summary);
      }catch(e){if(ticket===fileToken)show('Could not open result. '+(e instanceof SyntaxError?'Choose valid JSON.':e.message)+' The current case is unchanged.',true)}
    };
    $('Policy').onchange=e=>select(e.target.value,initial[e.target.value],0);
    $('At').onchange=e=>select(key,Number(e.target.value),end);
    $('At').onkeydown=e=>{if(e.key==='Enter')$('At').onchange(e)};
    $('Range').oninput=e=>select(key,+e.target.value,end);
    $('Prev').onclick=()=>select(key,at-1,end);$('Next').onclick=()=>select(key,at+1,end);
    $('End').onchange=e=>select(key,at,Number(e.target.checked));
    for(const b of $('Presets').children)b.onclick=()=>{const [k,n]=b.dataset.pg.split('/');select(k,+n,0)};
    $('Scan').onclick=scan;
    $('Evidence').onclick=()=>{
      const hide=!$('Logs').hidden;
      $('Logs').hidden=hide;$('Evidence').setAttribute('aria-expanded',String(!hide));
      set('Evidence',hide?'Inspect measurements ↓':'Hide measurements ↑');if(!hide)$('Logs').scrollIntoView({block:'nearest'});
    };
    $('Diff').onclick=()=>{
      const hide=!$('Code').hidden;$('Code').hidden=hide;$('Diff').setAttribute('aria-expanded',String(!hide));
      set('Diff',hide?'View patch':'Hide patch');if(!hide)$('Code').scrollIntoView({block:'start'});
    };
    $('Replay').onclick=()=>{
      // Export only three constrained choices, never an imported packet or a snapshot of the live DOM.
      const fresh=cleanSession.cloneNode(true);
      fresh.querySelector('meta[name="hub-home"]').content='play';
      fresh.querySelector('meta[name="play-start"]').content=[key,at,end].join('/');
      fresh.querySelector('title').textContent='QNX Hub · LCD replay · Write '+at;
      save('<!doctype html>\n'+fresh.outerHTML,'LCD-'+key+'-'+at+'.html','text/html');
    };
    $('Case').onclick=()=>{const r=request();remember(r);save(JSON.stringify(r,null,2)+'\n','LCD-'+at+'-case.json','application/json')};
    $('Patch').onclick=()=>save(model.patches[repairs[key]].text,'LCD-'+repairs[key]+'.patch');
    $('Kit').onclick=()=>{
      const r=request();remember(r);waiting=r.id;
      download(appendSelection(kit,r,model.patches[repairs[key]].text),'LCD-'+key+'-'+at+'.zip');
      set('Pending','Case '+r.id.slice(0,10)+' · Open the result here to check the request and both client builds.');
    };
  }
  let ready=false;
  async function start(){
    if(root.hidden){fileToken++;cancelScan();return}
    if(ready)return;
    ready=true;
    try{
      const text=await resolveArchive();
      if(await hash(text)!==model.record)throw Error('Saved QNX application results differ.');
      archive=archiveIndex(text,model);
      engine=makeEngine(model);
      const seed=document.querySelector('meta[name="play-start"]').content;
      if(seed){
        const match=/^([a-z]+)\/([1-9]\d{0,3})\/([01])$/.exec(seed);
        if(match&&Object.hasOwn(repairs,match[1])&&+match[2]<=7794){
          key=match[1];at=+match[2];end=+match[3];
          show('Replayed write '+txt(at)+' locally. Both programs ran again in this browser.');
        }else show('The saved selection is invalid. Showing the first example.',true);
      }
      render();controls();$('Body').hidden=false;$('Kit').disabled=$('Replay').disabled=$('Open').disabled=false;
    }catch(e){
      set('Title','The live test could not start.');
      set('Lead',e.message);
      $('Open').disabled=true;
      const link=elem('a','Inspect the recorded experiment instead →');link.href='#regression';
      $('Message').hidden=false;$('Message').replaceChildren(link);
    }
  }
  addEventListener('hashchange',start);start();
}

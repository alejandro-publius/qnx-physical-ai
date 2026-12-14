function mountSensor(bundle,kit){
  const {model,capture,saved,native,patch,increment,full}=bundle;
  const $=k=>document.getElementById('st'+k),root=document.getElementById('sensor');
  const set=(k,text)=>{$(k).textContent=text};
  const make=(tag,text='',cls='')=>{const v=document.createElement(tag);v.textContent=text;v.className=cls;return v};
  const button=(text,pressed,action)=>{
    const b=make('button',text);b.type='button';b.setAttribute('aria-pressed',String(pressed));b.onclick=action;return b;
  };
  const save=(n,content,type='text/plain')=>download(new Blob([content],{type}),n);
  const notify=(message,bad=false)=>{$('Notice').hidden=!message;$('Notice').dataset.error=String(bad);set('Notice',message)};
  const num=n=>n.toLocaleString('en-US'),hex2=n=>n.toString(16).toUpperCase().padStart(2,'0');
  const sha=async bytes=>hex(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)));
  const frames=validateFrames(capture),sourceCopy=input=>Array.from({length:input[0]},(_,i)=>reading(input,i).slice());
  let pending=null,nativeCases;
  const broken=hex(encode(frames,'TTT')),recovered=hex(encode(frames,'TT.'));
  function showPending(){
    $('Pending').hidden=!pending;
    if(pending)set('Pending','Review '+pending.id.slice(0,8)+' · '+(pending.replay.input===hex(input)?'current replay':'another replay')+
      ' · Extract the kit and run node review.mjs. Open return.json here. After a reload, open request.json first.');
  }
  let review=null,position=0,input,index=0,byte=0,pattern,source,baseline,run,verified,version=0;
  function clearReview(){
    review=null;$('Revision').hidden=true;
  }
  function selectDifference(value){
    if(!review)return;
    const {failures,rows,at,source:identity,platform}=review;
    const total=failures.length;
    position=Math.max(0,Math.min(total-1,Math.trunc(Number(value)||0)));
    const row=total?failures[position]:0,item=rows[row];
    $('Revision').hidden=false;
    $('Back').disabled=position<=0;$('Next').disabled=position>=total-1;
    $('At').max=total||1;$('At').disabled=!total;$('At').value=position+1;
    set('Verdict',num(total)+' of '+num(rows.length)+' cases differ from Hub’s policy');
    set('Origin','Reported host · '+platform+' · source '+identity.slice(0,16)+' · Recompile to confirm the source and outcomes.');
    const expected=describe(run('bounded',item.input));
    const observed=describe(at(row));
    const deltas=[];
    for(const [key,label] of [['exit','exit'],['attempts','attempts'],['printed','printed'],['reads','reads'],['cleanups','cleanups'],['ended','normal stop'],['init','initialization commands']]){
      if(expected[key]!==observed[key])deltas.push(label+' '+observed[key]+' instead of '+expected[key]);
    }
    set('Delta',total?'Difference '+num(position+1)+' · '+item.id+' · '+(deltas.join(', ')||'Printed values or positions differ.'):'All recorded bytes match. Showing the first clean control.');
    loadCase(item.input.slice(),'From scan','',sourceCopy(item.input),true);
  }
  function preset(value){
    const stale=value==='stale';
    const data=encode(frames,stale?'......':value);
    if(stale)data.set(frames[0],3+7*5);
    loadCase(data,stale?'Stale control':'Recorded + faults',value,frames.slice(0,6));
    if(stale){index=5;draw()}
  }
  function loadCase(next,origin,id='',base=sourceCopy(next),retain=false){
    validate(next);if(!retain)clearReview();version++;notify('');input=next;source=origin;pattern=id;baseline=base;
    index=byte=0;$('Inspect').open=false;draw();
  }
  function state(i){
    const fault=input[2+i*7];
    if(fault)return fault===1?'Write':'Read';
    const ok=checks(reading(input,i));
    return ok[0]&&ok[1]?'OK':'CRC';
  }
  function draw(){
    const raw=names.map(n=>run(n,input)),results=raw.map(describe),[stock,prior,fixed]=results;
    const corrupt=stock.printed-prior.printed;
    const stop=!input[1]&&fixed.exit===1&&!fixed.ended;
    const repeated=!input[1]&&input[0]>1&&fixed.printed===input[0]&&hex(reading(input,0))===hex(reading(input,input[0]-1));
    const stale=pattern==='stale';
    let title,lead,why;
    if(stale){
      title='The old reading passes both checks.';
      lead='The last payload repeats the first. Its checksum is still valid, so all three clients print it.';
      why='The sensor bytes carry no sequence number. A producer timestamp or sequence at acquisition would let the receiver test freshness separately.';
    }else if(repeated){
      title='The last reading matches the first.';
      lead='The bytes match and both checksums pass. All three clients print the repeated value.';
      why='A steady sensor and a replay can give identical bytes. Without an acquisition time or sequence number the receiver cannot distinguish them.';
    }else if(input[1]){
      title='The controller reported a service error.';
      lead=input[1]===4?'The adapter returns a cleanup error to the sample.':'An initialization command failed before the first measurement.';
      why='The Hub version attempts cleanup and reports failure. The cleanup control assumes the library actually returns the error.';
    }else if(stop){
      title=prior.printed===0?'Zero valid readings. Exit 0.':'Three failed readings in a row.';
      lead='PR #4 discards bad data and keeps retrying. It exits 0 when the test ends normally at reading '+input[0]+'. Hub stops at attempt '+fixed.attempts+', cleans up and returns 1 so a supervisor can respond.';
      why='Hub counts failed reads, writes and checksum errors. A valid reading resets the count. We chose three failures in a row as the limit for this test.';
      if(fixed.attempts===input[0])why='Both tests end at attempt '+fixed.attempts+'. The stop reason differs. Hub reports the third consecutive failure before the normal end-of-test stop.';
    }else if(!corrupt&&fixed.printed===input[0]){
      title='Every reading passed both checks.';
      lead='All three clients printed '+fixed.printed+(fixed.printed===1?' reading.':' readings.')+' Select an input and flip a data bit to see how the checksums respond.';
      why='The clean control verifies that the repair still delivers data. CRCs check integrity. A duplicate with an intact checksum can still get through.';
    }else{
      title=fixed.printed?'A good reading resets the counter.':'The failure limit has not been reached.';
      lead=corrupt?'The original client prints '+corrupt+(corrupt===1?' reading with an invalid checksum. PR #4 and Hub discard it.':' readings with invalid checksums. PR #4 and Hub discard them.'):'The I²C operation failed. This sequence does not contain three consecutive invalid readings.';
      why='An isolated fault does not end the sample. The repaired client counts consecutive invalid measurements, including failed bus operations.';
    }
    const key=hex(input),canToggle=!review&&(key===broken||key===recovered);
    const restored=key===recovered;
    set('Scope',nativeCases.has(key)?'This input also ran on QNX 8 · QEMU':'Browser case · outside the recorded QNX suite');
    if(canToggle&&restored)lead='Reading 3 passes both checksums. Hub clears the two failures, prints the valid reading and exits 0 at the normal stop.';
    if(canToggle&&!restored)lead='After three bad readings, PR #4 reports success at shutdown. Hub stops, cleans up and returns 1 so a supervisor can respond.';
    set('Title',title);set('Intro',lead);set('Why',why);
    set('Source',pattern==='......'?'sigrok · SHT31':source);set('Count',input[0]+' scheduled');
    for(const b of $('Scenarios').children)b.setAttribute('aria-pressed',String(pattern===b.dataset.climate));
    $('Timeline').replaceChildren(...Array.from({length:input[0]},(_,i)=>{
      const s=state(i);
      const b=button('No. '+(i+1),i===index,()=>{index=i;draw();$('Timeline').children[i].focus({preventScroll:true})});
      b.dataset.state=s==='OK'?'ok':'bad';b.append(make('strong',s));b.setAttribute('aria-label','Reading '+(i+1)+' · '+({CRC:'Checksum error',Read:'Read failed',Write:'Write failed',OK:'Checksum valid'})[s]);return b;
    }));
    set('Label','Reading '+(index+1)+' · byte '+(byte+1));
    const buf=reading(input,index),ok=checks(buf),bad=!!input[2+7*index];
    const selected=codes.findIndex(k=>hex(encode([baseline[index]],k).slice(2,9))===hex(input.slice(2+7*index,9+7*index)));
    $('Fault').value=selected<0?'custom':codes[selected];
    $('Bytes').replaceChildren(...Array.from(buf,(v,i)=>{
      const b=button(hex2(v),i===byte,()=>{byte=i;draw();$('Bytes').children[i].focus({preventScroll:true})});
      if(!bad&&i%3===2)b.dataset.crc=ok[i<3?0:1]?'good':'bad';
      b.setAttribute('aria-label','Byte '+(i+1)+', hexadecimal '+hex2(v));return b;
    }));
    $('Bits').replaceChildren(...Array.from({length:8},(_,j)=>{
      const n=7-j,v=(buf[byte]>>n)&1;
      const b=button(String(v),!!v,()=>{
        input=flip(input,index,byte*8+n);input[2+index*7]=0;clearReview();pattern='';source='Edited locally';version++;notify('');draw();
        $('Bits').children[j].focus({preventScroll:true});
      });
      b.setAttribute('aria-label','Flip bit '+n+' of byte '+(byte+1));return b;
    }));
    const numbers=stock.values[index];
    const frame=numbers?'Original output · '+numbers[0].toFixed(2)+' °C · '+numbers[1].toFixed(2)+'% RH. ':'';
    set('Reading',bad?'This operation returns a bus error. The six bytes are unused. Toggle a bit to restore a payload.':
      frame+'Expected CRCs '+hex2(crc(buf[0],buf[1]))+' and '+hex2(crc(buf[3],buf[4]))+'. Choose a byte, then toggle a bit.');
    const titles=[...labels],sources=names.map(n=>model.clients[n].source);
    if(review){
      const chosen=review.failures[position]??0;
      results.push(describe(review.at(chosen)));titles.push('Imported host');sources.push(review.source);
    }
    $('Outcomes').replaceChildren(...results.map((r,n)=>{
      const block=make('div','','st-card'),header=make('div','','st-line'),events=make('div','','st-events');
      if(n===3)block.classList.add('st-import');
      header.append(make('strong',titles[n]),make('span',r.printed+' printed · exit '+r.exit));
      for(let j=0;j<input[0];j++){
        const unused=j>=r.attempts,valid=r.mask&(1<<j),last=!r.ended&&j===r.attempts-1&&r.exit;
        const tag=unused?'—':valid?(state(j)==='OK'?'Print':'Bad data'):last?'Stop':'Discard';
        const item=make('span',tag,unused?'skip':tag==='Bad data'?'bad':tag==='Print'?'ok':'');
        item.title='Reading '+(j+1)+' · '+(unused?'Not attempted':tag);events.append(item);
      }
      block.append(header,events);return block;
    }));
    set('Observed',titles.map((title,i)=>{
      const r=results[i];
      return title+' · '+sources[i]+'\n'+r.attempts+' attempted, '+r.reads+' read calls, '+r.cleanups+' cleanups, exit '+r.exit+
        '\n'+r.values.map((v,k)=>'#'+(k+1)+' '+(v?v[0].toFixed(4)+' °C, '+v[1].toFixed(4)+'% RH':'discarded')).join('\n');
    }).join('\n\n'));
    if(review){
      const selected=review.failures[position]??0;
      set('Observed',$('Observed').textContent+'\n\nSource reported by host · '+review.source+'\nAll outputs · '+review.digest+'\nHub bytes · '+hex(raw[2])+'\nHost bytes · '+hex(review.at(selected)));
    }
    const reduced=review?null:minimize(run,input);
    $('Guide').hidden=!canToggle&&(!reduced||reduced.input[0]===input[0]);
    $('Reduce').hidden=!!review||canToggle;
    $('Recover').hidden=!canToggle;
    set('Recover',restored?'Corrupt reading 3':'Restore reading 3');
    set('Effect',canToggle?'Hub exit '+fixed.exit+' · '+fixed.printed+' printed · '+fixed.cleanups+' cleanup':
      'Keep the same failure with the fewest consecutive readings.');
    $('Recover').onclick=()=>{
      const next=encode(frames,restored?'TTT':'TT.');
      loadCase(next,'Three-reading replay','',frames.slice(0,3));index=2;draw();
      $('Recover').focus({preventScroll:true});
    };
    showPending();
    $('Reduce').disabled=!reduced||reduced.input[0]===input[0];
    set('Reduce',!reduced?'No failure to isolate':reduced.input[0]===input[0]?'Shortest matching window':'Reduce to '+reduced.input[0]+(reduced.input[0]===1?' reading':' readings'));
    $('Reduce').onclick=()=>{
      if(!reduced)return;
      const n=input[0],m=reduced.input[0],begin=reduced.start;
      loadCase(reduced.input,'Reduced replay','',baseline.slice(begin,begin+m));
      if(!$('Recover').hidden)$('Recover').focus({preventScroll:true});
      notify('Reduced '+n+' readings to '+m+'. The same '+(reduced.reason==='persistent'?'exit-code difference':'checksum failure')+' remains. All shorter contiguous windows were checked.');
    };
  }
  function controls(){
    for(const b of $('Scenarios').children)b.onclick=()=>preset(b.dataset.climate);
    for(const [i,k] of codes.entries()){
      const option=make('option',i===0?'Base payload':faultLabels[i]);option.value=k;$('Fault').append(option);
    }
    const custom=make('option','Custom bits');custom.value='custom';custom.disabled=true;$('Fault').append(custom);
    $('Fault').onchange=()=>{
      const code=$('Fault').value;if(!codes.includes(code))return;
      input.set(encode([baseline[index]],code).subarray(2,9),2+7*index);
      clearReview();pattern='';source='Edited locally';version++;notify('');draw();
    };
    $('At').onchange=()=>selectDifference(Number($('At').value)-1);
    $('Next').onclick=()=>selectDifference(position+1);
    $('Back').onclick=()=>selectDifference(position-1);
    $('Close').onclick=()=>preset('TTTTTT');
    $('Reset').onclick=()=>preset('TTTTTT');
    $('Load').onclick=()=>{
      try{
        const rows=$('Paste').value.trim().split(/\r?\n/);
        ensure(rows.length<=6,'Use one to six lines.');
        const frames=rows.map(line=>octets(line.replace(/[ \t]/g,'')));
        loadCase(encode(frames,'.'.repeat(rows.length)),'Local payloads');
      }catch(e){notify(e.message,true)}
    };
    $('Case').onclick=()=>save('case.json',JSON.stringify(packet(model,run,input),null,2)+'\n','application/json');
    $('Patch').onclick=()=>save('sht3x-complete.patch',patch);
    $('All').onclick=()=>save('all-seven.patch',full);
    $('Add').onclick=()=>save('sht3x-after-pr4.patch',increment);
    $('Handoff').onclick=$('Bundle').onclick=()=>{
      try{
        const id=hex(crypto.getRandomValues(new Uint8Array(16)));
        const request=requestFor(id,bundle.patchHash,packet(model,run,input));
        const archive=appendSelection(kit,request,patch);
        download(archive,'QNX-Sensor-Review-'+id.slice(0,8)+'.zip');
        version++;pending=request;showPending();
        notify('Review kit prepared locally. It contains the selected readings, C sources, patch and checker. Nothing was sent.');
        $('Notice').scrollIntoView({block:'nearest'});
      }catch(e){notify(e.message,true)}
    };
    $('Kit').onclick=()=>save('QNX-Sensor-Kit.zip',kit,'application/zip');
    set('Code',increment);
    $('Run').onclick=()=>{verified=null;$('Summary').hidden=true;audit().catch(e=>notify(e.message,true))};
    $('Receipt').onclick=()=>save('qnx-sensor.json',JSON.stringify(native.report,null,2)+'\n','application/json');
    set('Record','QNX 8.0.0 x86_64 · QEMU · 2 vCPUs · simulated I²C\nKernel '+native.kernel+
      '\n'+native.compiler+'\nBoot '+native.token+'\nPlan SHA-256 '+native.plan+'\nSerial block SHA-256 '+native.serial+
      '\nBuild manifest SHA-256 '+native.build+'\nInputs SHA-256 '+native.report.inputs+'\n'+
      native.report.clients.map(c=>c.name+' output SHA-256 '+c.digest).join('\n'));
    $('Open').onclick=()=>$('File').click();
    $('File').onchange=async e=>{
      const file=e.target.files?.[0];e.target.value='';if(!file)return;
      const ticket=++version;
      try{
        const zipped=file.name?.endsWith('.gz')??false;
        ensure(file.size>0&&(zipped||file.size<=32768),'Choose a case, a receipt or a compressed scan.');
        const value=await reviewIO.filePacket(file,zipped);
        if(ticket!==version)return;
        if(value?.schema==='hub.sht31.request/1'){
          const selected=inspectRequest(model,run,bundle.patchHash,value);
          pending=value;loadCase(selected,'Review request');
          notify('Review '+pending.id.slice(0,8)+' restored. Open return.json to compare the measurements.');
        }else if(value?.schema==='hub.sht31.return/1'){
          ensure(pending,'Open the request.json from your original kit first.');
          notify('Checking all three programs against the returned measurements…');
          const {inputs,results}=await audit();
          if(ticket!==version)return;
          const {input:next,target}=inspectReturn(model,run,bundle.patchHash,pending,value,inputs,results);
          const id=pending.id.slice(0,8);pending=null;
          loadCase(next,'Checked return');
          notify('Review '+id+' matched this case, patch and all 89,259 outcomes. Reported host · '+target+'. The operator is unverified.');
        }else if(value?.schema==='hub.sht31.scan/1'){
          const candidate=await inspectScan(model,value,suite(capture),sha);
          if(ticket!==version)return;
          review=candidate;selectDifference(0);
        }else if(value?.schema==='hub.sht31.case/1'){
          loadCase(verifyPacket(model,run,value),'Imported case');notify('All three C programs reproduced the saved case.');
        }else{
          const {inputs,results}=await audit();
          if(ticket!==version)return;
          const platform=checkReceipt(model,value,inputs,results);
          notify('All three outputs match the submitted '+platform+' result. The platform and operator are self-reported.');
        }
      }catch(e){if(ticket===version)notify(e instanceof SyntaxError?'Invalid JSON. The current replay is unchanged.':e.message,true)}
    };
  }
  async function execute(){
    $('Run').disabled=true;$('Progress').hidden=false;$('Progress').value=0;
    try{
      const {rows,bytes}=suite(capture),inputs=await sha(bytes),results={};
      for(const [k,name] of names.entries()){
        const raw=new Uint8Array(OUT*rows.length);
        for(let i=0;i<rows.length;i++){
          raw.set(run(name,rows[i].input),i*OUT);
          if(i%2048===0){
            set('Audit',labels[k]+' · testing the full fixture independent of the selected example');
            $('Progress').value=k+i/rows.length;
            await new Promise(resolve=>setTimeout(resolve,0));
          }
        }
        const stats=compareResult(rows,raw,name);
        ensure(!stats.mismatches,'Browser differs from the reference for '+name);
        results[name]={digest:await sha(raw),stats};
      }
      for(const item of [...saved,native.report])checkReceipt(model,item,inputs,results);
      const a=results.original.stats,b=results.pr4.stats,c=results.bounded.stats;
      set('Audit',num(rows.length)+' scenarios per client. All three output digests match the QNX 8 guest and both macOS builds. The browser simulates sensor I/O.');
      const text=[
        'The original printed all '+num(a.one+a.two)+' payloads damaged by one or two bit flips. '+(b.one+b.two+c.one+c.two===0?'PR #4 and Hub rejected every one.':'PR #4 accepted '+num(b.one+b.two)+'. Hub accepted '+num(c.one+c.two)+'.'),
        'Hub stopped on all '+num(c.stopped)+' sequences with three consecutive failures. There were '+num(c.transient)+' early stops in the remaining '+num(c.sequence-c.stopped)+' sequences.',
        'The suite also checks 12 clean readings, two initialization errors, one cleanup failure and one intact replay. All three clients printed the replayed value.'
      ];
      $('Summary').replaceChildren(...text.map(t=>make('p',t)));$('Summary').hidden=false;
      return {inputs,results};
    }catch(e){set('Audit','Comparison failed. Check the original kit.');throw e}
    finally{$('Run').disabled=false;$('Progress').hidden=true}
  }
  function audit(){
    if(!verified)verified=execute().catch(e=>{verified=null;throw e});
    return verified;
  }
  function start(){
    if(root.hidden){version++;return}
    if(run)return;
    try{
      run=engine(model.clients);
      nativeCases=new Set(suite(capture).rows.map(row=>hex(row.input)));
      controls();preset('TTTTTT');$('Content').hidden=false;
    }catch(e){set('Title','Sensor replay unavailable');set('Intro',e.message)}
  }
  addEventListener('hashchange',start);start();
}

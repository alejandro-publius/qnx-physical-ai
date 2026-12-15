function mountSensor(bundle,kit,template,guardRecord,guardKit){
  const {model,capture,saved,native,patch,increment,full}=bundle;
  const $=k=>document.getElementById('st'+k),root=document.getElementById('sensor');
  const set=(k,text)=>{if($(k).textContent!==text)$(k).textContent=text};
  const make=(tag,text='',cls='')=>{const v=document.createElement(tag);v.textContent=text;v.className=cls;return v};
  const button=(text,pressed,action)=>{
    const b=make('button',text);b.type='button';b.setAttribute('aria-pressed',String(pressed));b.onclick=action;return b;
  };
  const save=(n,content,type='text/plain')=>download(new Blob([content],{type}),n);
  const notify=(message,bad=false)=>{$('Notice').dataset.error=String(bad);set('Notice',message)};
  const num=n=>n.toLocaleString('en-US'),hex2=n=>n.toString(16).toUpperCase().padStart(2,'0');
  const sha=async bytes=>hex(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)));
  const frames=validateFrames(capture),sourceCopy=input=>Array.from({length:input[0]},(_,i)=>reading(input,i).slice());
  let pending=null,nativeCases,comparison=null;
  const pageFor=request=>template.replace('@@REQUEST@@',btoa(JSON.stringify(request)));
  const broken=hex(encode(frames,'TTT')),recovered=hex(encode(frames,'TT.'));
  function showPending(){
    $('Pending').hidden=!pending||!!comparison;
    $('Open').hidden=$('Handoff').hidden=!$('Pending').hidden;
    if(pending)set('RequestText','Review '+pending.id.slice(0,8)+' · '+(pending.replay.input===hex(input)?'current replay':'another replay')+
      ' · Reviewers can open Start-Here.html offline or run node review.mjs in the kit. Use Open result to check comparison.json or return.json. Keep request.json to resume later.');
  }
  function clearPair(){
    comparison=null;$('Pair').hidden=true;
  }
  function viewPair(index){
    if(!comparison)return;
    const {pair,value}=comparison;
    const selected=pair[index];
    loadCase(selected.input.slice(),'Returned comparison','',frames.slice(0,6),false,true);
    $('Pair').hidden=false;
    $('Fail').setAttribute('aria-pressed',String(index===0));$('Good').setAttribute('aria-pressed',String(index===1));
    const message=index?'Reading 3 reset the count. Hub continued after 2 more failures and exited with code 0.':'Hub stopped after the third consecutive failure and exited with code 1 before reading 4.';
    set('PairText',message+' Reviewer assessment · '+value.assessment+'. Hub can’t verify the reviewer’s identity.');
    notify('Review '+value.request.id.slice(0,8)+' · All 6 results from the local replay match the QNX 8 recording. Both runs used simulated I²C input.');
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
    set('Verdict',num(total)+' of '+num(rows.length)+' cases differ from the expected results');
    set('Origin','Reported host · '+platform+' · source '+identity.slice(0,16)+' · Rebuild the source to confirm the results.');
    const expected=describe(run('bounded',item.input));
    const observed=describe(at(row));
    const deltas=[];
    for(const [key,label] of [['exit','exit'],['attempts','attempts'],['printed','printed'],['reads','reads'],['cleanups','cleanups'],['ended','normal stop'],['init','initialization commands']]){
      if(expected[key]!==observed[key])deltas.push(label+' '+observed[key]+' instead of '+expected[key]);
    }
    set('Delta',total?'Difference '+num(position+1)+' · '+item.id+' · '+(deltas.join(', ')||'Printed values or positions differ.'):'All output bytes match. The first test uses a valid reading.');
    loadCase(item.input.slice(),'From scan','',sourceCopy(item.input),true);
  }
  function preset(value){
    const stale=value==='stale';
    const data=encode(frames,stale?'......':value);
    if(stale)data.set(frames[0],3+7*5);
    loadCase(data,stale?'Stale reading':'Simulated faults',value,frames.slice(0,6));
    if(stale){index=5;draw()}
  }
  function loadCase(next,origin,id='',base=sourceCopy(next),retain=false,paired=false){
    validate(next);if(!retain)clearReview();if(!paired)clearPair();version++;notify('');input=next;source=origin;pattern=id;baseline=base;
    index=paired?2:0;byte=0;$('Inspect').open=false;draw();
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
      title='All 3 clients accepted an old reading';
      lead='The last reading repeats the first. Both checksums are valid, so all 3 clients printed the same value again.';
      why='The sensor data has no timestamp or sequence number. Add one when you collect each reading to help detect stale data.';
    }else if(repeated){
      title='The last reading matches the first';
      lead='Both checksums are valid. All 3 clients printed the repeated value.';
      why='The same bytes can mean a steady measurement or a replay. Record a timestamp or sequence number with each reading to tell them apart.';
    }else if(input[1]){
      title='Hub reported a service error';
      lead=input[1]===4?'The adapter returned an error during cleanup.':'A startup command failed before the first reading.';
      why='Hub attempted cleanup and returned 1. The cleanup test assumes the library passes the error back to the client.';
    }else if(stop){
      title=prior.printed===0?'The client exited successfully with no valid readings':'Hub stopped after 3 consecutive failures';
      lead='The client in pull request #4 kept retrying and returned 0 after reading '+input[0]+'. Hub stopped at attempt '+fixed.attempts+', cleaned up and returned 1 to alert the supervisor.';
      why='Hub counts consecutive read, write and checksum errors. A valid reading resets the count. This test sets the limit to 3.';
      if(fixed.attempts===input[0])why='Both clients stopped at attempt '+fixed.attempts+'. The checksum fix reached the end of the test. Hub stopped because 3 readings failed in a row.';
    }else if(!corrupt&&fixed.printed===input[0]){
      title='Every reading had valid checksums';
      lead='All 3 clients printed '+fixed.printed+(fixed.printed===1?' reading.':' readings.')+' Expand “Edit readings and faults” and flip a bit to test the checksums.';
      why='Checksums help detect changes to sensor data. A stale reading can still have valid checksums.';
    }else{
      title=fixed.printed?'Hub printed '+fixed.printed+' of '+input[0]+' readings':'Hub finished with no valid readings';
      lead=corrupt?'The original client printed '+corrupt+(corrupt===1?' reading with an invalid checksum. The checksum fix and Hub discarded it.':' readings with invalid checksums. The checksum fix and Hub discarded them.'):'An I²C operation failed. Hub continued because fewer than 3 readings failed in a row.';
      why='Hub counts consecutive read, write and checksum errors. Each valid reading resets the count.';
    }
    const key=hex(input),canToggle=!review&&(key===broken||key===recovered);
    const restored=key===recovered;
    set('Scope',nativeCases.has(key)?'Simulated I²C · This input also ran on QNX 8 in QEMU':'Simulated I²C · This input is outside the recorded QNX suite');
    if(canToggle&&restored)lead='Both checksums were valid for reading 3. Hub reset the failure count, printed the reading and exited with code 0.';
    if(canToggle&&!restored)lead='The client in pull request #4 discarded all 3 readings and returned 0. Hub cleaned up and returned 1 to alert the supervisor.';
    set('Title',title);set('Intro',lead);set('Why',why);
    $('Reset').hidden=pattern==='TTTTTT';
    set('Source',pattern==='......'?'sigrok · SHT31':source);set('Count',input[0]+' scheduled');
    for(const b of $('Scenarios').children)b.setAttribute('aria-pressed',String(pattern===b.dataset.climate));
    $('Timeline').replaceChildren(...Array.from({length:input[0]},(_,i)=>{
      const s=state(i);
      const b=button(String(i+1),i===index,()=>{index=i;draw();$('Timeline').children[i].focus({preventScroll:true})});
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
        input=flip(input,index,byte*8+n);input[2+index*7]=0;clearReview();clearPair();pattern='';source='Edited locally';version++;notify('');draw();
        $('Bits').children[j].focus({preventScroll:true});
      });
      b.setAttribute('aria-label','Flip bit '+n+' of byte '+(byte+1));return b;
    }));
    const numbers=stock.values[index];
    const frame=numbers?'Original output · '+numbers[0].toFixed(2)+' °C · '+numbers[1].toFixed(2)+'% RH. ':'';
    set('Reading',bad?'A bus error prevented the client from using these 6 bytes. Flip a bit to use the edited reading instead.':
      frame+'Expected checksums are '+hex2(crc(buf[0],buf[1]))+' and '+hex2(crc(buf[3],buf[4]))+'. Select a byte, then flip a bit.');
    const titles=[...labels],sources=names.map(n=>model.clients[n].source);
    if(review){
      const chosen=review.failures[position]??0;
      results.push(describe(review.at(chosen)));titles.push('Imported result');sources.push(review.source);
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
      'Replay the shortest sequence that reproduces this failure.');
    $('Recover').onclick=()=>{
      const next=encode(frames,restored?'TTT':'TT.');
      loadCase(next,'Three-reading replay','',frames.slice(0,3));index=2;draw();
      $('Recover').focus({preventScroll:true});
    };
    showPending();
    $('Reduce').disabled=!reduced||reduced.input[0]===input[0];
    set('Reduce',!reduced?'No failure to reproduce':reduced.input[0]===input[0]?'Shortest replay':'Reduce to '+reduced.input[0]+(reduced.input[0]===1?' reading':' readings'));
    $('Reduce').onclick=()=>{
      if(!reduced)return;
      const n=input[0],m=reduced.input[0],begin=reduced.start;
      loadCase(reduced.input,'Reduced replay','',baseline.slice(begin,begin+m));
      ($('Recover').hidden?$('Title'):$('Recover')).focus({preventScroll:true});
      notify('Reduced '+n+' readings to '+m+'. This is the shortest sequence that reproduces the '+(reduced.reason==='persistent'?'difference in exit codes':'checksum failure')+'.');
    };
  }
  function controls(){
    for(const b of $('Scenarios').children)b.onclick=()=>preset(b.dataset.climate);
    for(const [i,k] of codes.entries()){
      const option=make('option',i===0?'Original bytes':faultLabels[i]);option.value=k;$('Fault').append(option);
    }
    const custom=make('option','Custom bits');custom.value='custom';custom.disabled=true;$('Fault').append(custom);
    $('Fault').onchange=()=>{
      const code=$('Fault').value;if(!codes.includes(code))return;
      input.set(encode([baseline[index]],code).subarray(2,9),2+7*index);
      clearReview();clearPair();pattern='';source='Edited locally';version++;notify('');draw();
    };
    $('At').onchange=()=>selectDifference(Number($('At').value)-1);
    $('Next').onclick=()=>selectDifference(position+1);
    $('Back').onclick=()=>selectDifference(position-1);
    $('Close').onclick=()=>preset('TTTTTT');
    $('Reset').onclick=()=>{preset('TTTTTT');$('Reduce').focus()};
    $('Load').onclick=()=>{
      try{
        const rows=$('Paste').value.trim().split(/\r?\n/);
        ensure(rows.length<=6,'Enter up to 6 readings, one per line.');
        const frames=rows.map(line=>octets(line.replace(/[ \t]/g,'')));
        loadCase(encode(frames,'.'.repeat(rows.length)),'Pasted readings');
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
        const archive=appendSelection(kit,request,patch,pageFor(request));
        download(archive,'QNX-Sensor-Review-'+id.slice(0,8)+'.zip');
        version++;clearPair();pending=request;showPending();
        notify('Your review kit includes the C source files, patch and offline reviewer. Hub created the kit locally and didn’t send it to anyone.');
        $('Receive').focus();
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
    $('Open').onclick=$('Receive').onclick=()=>$('File').click();
    $('Page').onclick=()=>{if(pending)save('Start-Here.html',pageFor(pending),'text/html')};
    $('RequestFile').onclick=()=>{if(pending)save('request.json',JSON.stringify(pending,null,2)+'\n','application/json')};
    $('Good').onclick=()=>viewPair(1);
    $('Fail').onclick=()=>viewPair(0);
    $('Dismiss').onclick=()=>{if(comparison)loadCase(verifyPacket(model,run,comparison.value.request.replay),'Review request')};
    $('Keep').onclick=()=>{
      if(!comparison)return;
      const {value}=comparison;
      const retained=appendSelection(kit,value.request,patch,pageFor(value.request),value);
      download(retained,'QNX-Sensor-Tests-'+value.request.id.slice(0,8)+'.zip');
      notify('Extract the test kit and run node review.mjs test comparison.json to check both cases.');
    };
    $('File').onchange=async e=>{
      const file=e.target.files?.[0];e.target.value='';if(!file)return;
      const ticket=++version;
      try{
        const zipped=file.name?.endsWith('.gz')??false;
        ensure(file.size>0&&(zipped||file.size<=32768),'Select a nonempty JSON file up to 32 KiB or a compressed scan.');
        const value=await reviewIO.filePacket(file,zipped);
        if(ticket!==version)return;
        if(value?.schema==='hub.sht31.request/1'){
          const selected=inspectRequest(model,run,bundle.patchHash,value);
          pending=value;loadCase(selected,'Review request');
          notify('Review '+pending.id.slice(0,8)+' restored. Open comparison.json or return.json to check the measurements.');
        }else if(value?.schema==='hub.sht31.comparison/1'){
          const pair=inspectPair(model,run,capture,bundle.patchHash,pending,native.serial,value);
          ensure(pair.every(item=>nativeCases.has(item.record.input)),'These inputs are missing from the QNX recording. Open a comparison from the matching kit.');
          notify('Comparing these inputs with the QNX 8 recording…');
          await audit();
          if(ticket!==version)return;
          comparison={pair,value};viewPair(0);
        }else if(value?.schema==='hub.sht31.return/1'){
          ensure(pending,'Open request.json from your original review kit first.');
          notify('Checking all 3 clients against the returned results…');
          const {inputs,results}=await audit();
          if(ticket!==version)return;
          const {input:next,target}=inspectReturn(model,run,bundle.patchHash,pending,value,inputs,results);
          const id=pending.id.slice(0,8);pending=null;
          loadCase(next,'Checked return');
          notify('Review '+id+' matches the case, patch and all 89,259 results. The reviewer reported '+target+'. Hub can’t verify who ran the test.');
        }else if(value?.schema==='hub.sht31.scan/1'){
          const candidate=await inspectScan(model,value,suite(capture),sha);
          if(ticket!==version)return;
          review=candidate;selectDifference(0);
        }else if(value?.schema==='hub.sht31.case/1'){
          loadCase(verifyPacket(model,run,value),'Imported case');notify('All 3 C clients reproduced the saved case.');
        }else{
          const {inputs,results}=await audit();
          if(ticket!==version)return;
          const platform=checkReceipt(model,value,inputs,results);
          notify('All 3 outputs match the submitted '+platform+' result. Hub can’t verify the platform or who ran the test.');
        }
      }catch(e){if(ticket===version)notify(e instanceof SyntaxError?'Invalid JSON. Select the original file from the review kit. Your replay hasn’t changed.':e.message,true)}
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
            set('Audit',labels[k]+' · Running all '+num(rows.length)+' tests with the original inputs…');
            $('Progress').value=k+i/rows.length;
            await new Promise(resolve=>setTimeout(resolve,0));
          }
        }
        const stats=compareResult(rows,raw,name);
        ensure(!stats.mismatches,'Local output differs from the expected result for '+name);
        results[name]={digest:await sha(raw),stats};
      }
      for(const item of [...saved,native.report])checkReceipt(model,item,inputs,results);
      const a=results.original.stats,b=results.pr4.stats,c=results.bounded.stats;
      set('Audit',num(rows.length)+' tests per client. All 3 output hashes match the QNX 8 guest recording and both macOS builds. Your browser used simulated I²C input.');
      const text=[
        'The original client printed all '+num(a.one+a.two)+' readings with 1 or 2 flipped bits. '+(b.one+b.two+c.one+c.two===0?'The checksum fix and Hub rejected all of them.':'The checksum fix accepted '+num(b.one+b.two)+'. Hub accepted '+num(c.one+c.two)+'.'),
        'Hub stopped in all '+num(c.stopped)+' sequences with 3 consecutive failures. It stopped early in '+num(c.transient)+' of the other '+num(c.sequence-c.stopped)+' sequences.',
        'The suite also covers 12 valid readings, 2 startup errors, 1 cleanup failure and 1 stale reading. All 3 clients printed the stale reading.'
      ];
      $('Summary').replaceChildren(...text.map(t=>make('p',t)));$('Summary').hidden=false;
      return {inputs,results};
    }catch(e){set('Audit','Comparison failed. Open the original review kit and run the tests again.');throw e}
    finally{$('Run').disabled=false;$('Progress').hidden=true}
  }
  function audit(){
    if(!verified)verified=execute().catch(e=>{verified=null;throw e});
    return verified;
  }
  const startGuards=mountGuards(guardRecord,guardKit,bundle,sha,(row,candidate,position)=>{
    const frame=/^frame (\d+)(?: bits? (\d+))?/.exec(row.id);
    const offset=frame?Number(frame[1])-1:0;
    if(position>=0){
      review=candidate;selectDifference(position);
      baseline=frames.slice(offset,offset+row.input[0]);
    }else loadCase(row.input.slice(),'Regression test',row.group==='stale'?'stale':'',frames.slice(offset,offset+row.input[0]));
    if(frame?.[2])byte=Math.floor(Number(frame[2])/8);
    if(row.group==='sequence')index=Math.max(0,row.id.search(/[^.]/));
    $('Editor').open=true;
    draw();
    location.hash='sensor';
  });
  function start(){
    if(root.hidden){version++;return}
    if(root.classList.contains('view-guards'))startGuards();
    if(run)return;
    try{
      run=engine(model.clients);
      nativeCases=new Set(suite(capture).rows.map(row=>hex(row.input)));
      controls();preset('TTTTTT');$('Content').hidden=false;
      const encoded=document.querySelector('meta[name="hub-sensor-request"]')?.content;
      if(encoded){
        try{
          const request=JSON.parse(atob(encoded));
          const selected=inspectRequest(model,run,bundle.patchHash,request);
          pending=request;loadCase(selected,'Review request');
        }catch{notify('This request doesn’t match the review kit. Open the original request.json.',true)}
      }
    }catch(e){set('Title','Sensor replay unavailable');set('Intro',e.message+' Open the original review page in a browser that supports WebAssembly.')}
  }
  addEventListener('hashchange',start);start();
}

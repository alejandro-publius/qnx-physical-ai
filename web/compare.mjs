// Runs with the same frozen sample model and kit bytes as the other review tabs.
function mountComparison(model,lcd,kit,io,samples,samplesKit){
  const $=id=>document.getElementById('cx'+id);
  const root=document.getElementById('compare');
  const set=(k,v)=>{$(k).textContent=v};
  const fmt=n=>n.toLocaleString('en-US');
  const node=(tag,v='',cls='')=>{const el=document.createElement(tag);el.className=cls;el.textContent=v;return el};
  const button=(v,fn,cls='')=>{const b=node('button',v,cls);b.type='button';b.onclick=fn;return b};
  const save=(v,n,type='text/plain')=>download(new Blob([v],{type}),n);
  const fact=(title,v,ok)=>{
    const el=node('div');el.append(node('strong',title,ok?'cx-good':'cx-bad'),node('span',v));return el;
  };
  const columns=(host,...cells)=>{
    const row=node('div','','cx-column '+(host==='Matrix'?'cx-line':'cx-mask'));
    row.append(...cells.map(v=>node('span',v)));$(host).append(row);
  };
  const row=(values,colors,fn)=>{
    const b=button('',()=>{choose(b);fn()},'cx-line');
    b.setAttribute('aria-pressed','false');b.append(...values.map((v,i)=>node('span',v,colors[i]||'')));
    $('Matrix').append(b);return b;
  };
  function choose(b){
    $('Raw').open=false;
    for(const x of $('Matrix').querySelectorAll('button'))x.setAttribute('aria-pressed',String(x===b));
  }
  let token=0,live=false,mode='',engine,pendingImport=false;
  const names=[...samples.names,'Unlock + clear handle'];
  const audit=callerPairs(samples.recovery.table);
  const error=e=>{$('Error').hidden=!e;set('Error',e instanceof SyntaxError?'Choose a valid JSON scan.':e?.message||'')};
  const reset=which=>{
    mode=which;live=which!=='native';token++;
    error(null);$('Progress').hidden=true;$('Raw').open=false;
    $('Native').setAttribute('aria-pressed',String(!live));
    $('Live').setAttribute('aria-pressed',String(live));
    $('Kit').textContent=live?'LCD test kit ↓':'Seven-sample kit ↓';
    $('Note').disabled=false;$('Result').hidden=false;
    for(const k of ['Examples','Matrix','Chooser','Masks','Do'])$(k).replaceChildren();
    return token;
  };
  function native(a=35,b=37,focus){
    const d=recoveryComparison(samples.recovery.table,a,b);
    reset('native');
    const {changed,best,added}=d;
    const lost=changed.findIndex(r=>r.lost.length),gained=changed.findIndex(r=>r.gained.length);
    const device=i=>samples.samples[i].name;
    const preserving=best===b,all=d.afterPass===7;
    set('Evidence','Recorded QNX 8.0.0 · x86_64 QEMU');
    set('Source','Raspberry Pi samples · 4d3db29 · virtual I²C service');
    const equal=d.beforePass===d.afterPass;
    set('Title',d.lost?(equal?'Same score. Different failures.':d.lost===1?'One sample lost a working check.':d.lost+' samples lost working checks.'):
      all?'All seven samples recover and report the error.':d.gained?'The patch improves '+d.gained+(d.gained===1?' sample.':' samples.'):
      'No working checks were lost.');
    const summary=d.a===35&&d.b===37?'The BH1750 light sensor now reports a failed close. The LCD silently returns success.':d.lost===1&&d.gained===1?
      device(gained)+' gains a check. '+device(lost)+' loses one.':
      d.lost+' samples lost a check and '+d.gained+' gained one.';
    set('Lead',(equal?'Both revisions pass '+d.beforePass+' of 7 samples. ':'The pass count moves from '+d.beforePass+' to '+d.afterPass+' of 7. ')+
      (all?'Every clean control passes. Each client reports the failed close and can read again.':summary+' Select a sample to inspect the actual returns.'));
    set('Scope','Patch changes');
    columns('Masks','Edit group','Before','After');
    const editNames=['Report close errors','LCD 1602 caller','BH1750 caller','SHT3x caller','PCA9685 wrapper','Unlock and clear handle'];
    editNames.forEach((label,i)=>{
      const line=node('div','','cx-mask');line.append(node('span',label));
      [a,b].forEach((mask,j)=>{
        const box=node('input'),wrap=node('label');
        box.type='checkbox';box.id='cxBit'+j+'_'+i;box.checked=!!(mask&(1<<i));
        box.setAttribute('aria-label',(j?'After · ':'Before · ')+label);
        box.onchange=()=>{
          native(j?a:a^(1<<i),j?b^(1<<i):b);
          document.getElementById(box.id).focus({preventScroll:true});
        };
        wrap.append(box);line.append(wrap);
      });
      $('Masks').append(line);
    });
    $('Examples').append(button('Same score',()=>native()),button('PR 3 vs 13',()=>native(32,1)),button('All fixes',()=>native(33,63)));
    $('Reverse').onclick=()=>native(b,a);
    set('Review','Service restart');
    set('Count',d.beforePass+'/7 → '+d.afterPass+'/7');
    columns('Matrix','Sample','Before','After','Change');
    const label=o=>!o.report&&!o.read?'Neither':!o.report?'Read only':!o.read?'Report only':'Both';
    const detail=j=>{
      set('Detail',device(j)+' · service exit');
      set('Badge','QNX recordings '+a+' → '+b);
      const cases=[a,b].map((mask,i)=>{
        const v=samples.recovery.table[mask].rows[j],checks=i?d.right[j]:d.left[j];
        return fact((i?'After':'Before')+' · '+label(checks),
          'Cleanup returned '+v.error+'. The sample exited '+v.failure+'. '+(checks.read?'The next thread read byte 73.':'The follow-up read was skipped.')+
          ' Clean control exited '+v.clean+'.',checks.report&&checks.read);
      });
      $('Fact').replaceChildren(...cases);
      const lines=['recovery/apps.txt · clean control, then service exit',
        'Set, binary, condition, APP, sample, requests, close error, cleanup, app return, cached handle, mutex, next byte, read status, final cleanup, process exit.'];
      for(const mask of new Set([a,b,best])){
        const data=samples.recovery.table[mask].rows[j];
        for(const raw of data.raw)lines.push('L'+(samples.field.apps.split('\n').indexOf(raw)+1)+'  '+raw);
      }
      lines.push('','Pinned source · '+samples.field.refs[j].href);
      for(const w of d.witnesses)lines.push('Omit '+names[Math.log2(w.bit)]+' from set '+best+' and '+device(w.lost)+' loses a check in set '+w.reduced+'.');
      lines.push('','With both library edits held fixed, '+audit.trades+' of '+audit.equal+' equal-score pairs protect different samples across '+audit.rows.length+' distinct comparisons.','Verify from the seven-sample kit with node recovery/pairs.mjs --audit');
      set('RawLines',lines.join('\n'));
    };
    const selected=focus??(lost>=0?lost:gained>=0?gained:3);
    changed.forEach((v,j)=>{
      const l=d.left[j],r=d.right[j];
      const status=v.lost.length?(v.gained.length?'Trade-off':'Regressed'):v.gained.length?'Improved':'Unchanged';
      const el=row([device(j),label(l),label(r),status],['','','',v.lost.length?'cx-bad':v.gained.length?'cx-good':'cx-neutral'],()=>detail(j));
      if(j===selected){choose(el);detail(j)}
    });
    set('Rule','Both checks must pass. The program must report the failed close and a second thread must read byte 73 from the replacement service.');
    set('Next',preserving?(all?'Full coverage of these samples':'The candidate retains every working check'):
      'Keep both fixes · '+d.bestPass+' of 7 pass');
    set('Hint',preserving?(all?'The two library changes work with all four caller edits.':'Some samples still lack coverage. Try the complete patch to check all seven.') :
      'Add '+added.map(bit=>editNames[Math.log2(bit)]).join(' and ')+'. This is the smallest addition among 64 recorded combinations that keeps every check either revision passed.');
    if(!preserving)$('Do').append(button('Compare repair',()=>native(b,best,selected)));
    else if(!all)$('Do').append(button('Compare all fixes',()=>native(b,63)));
    if(best)$('Do').append(button('Save patch ↓',()=>save(recoveryPatch(samples,best),'QNX-samples-'+best+'.patch'),'cx-primary'));
    set('Limits','Each set uses 14 saved QNX runs. Patches apply to the pinned original. The library changes derive from PR #3 by Mohit242-bit and PR #13 by alejandro-publius.');
    set('More','Find a fix →');$('More').href='#select';
    $('Note').onclick=()=>save(recoveryNote(samples,d),'QNX-service-review.md','text/markdown');
  }
function showPair(d){
    const {left,right,counts,groups}=d;
    const own=left.kind==='host';
    reset(own?'host':'live');
    const first=groups.regressed[0]??groups.fixed[0]??groups.failing[0]??groups.passing[0];
    const b=right.rows[first];
    const same=d.beforePass===d.afterPass;
    set('Evidence',own?'Imported scans · '+left.host:'Live WebAssembly · two compiled C clients');
    set('Source','LCD 1602 · 7,794 writes · simulated bus');
    set('Title',counts.regressed?(same?'Same score. '+fmt(counts.regressed)+' new failures.':fmt(counts.regressed)+' newly failing cases.'):
      counts.failing?'No new failures. '+fmt(counts.failing)+' still fail.':'All 15,590 cases pass.');
    set('Lead',(same?'Both revisions pass '+fmt(d.afterPass)+' of 15,590 cases. ':'Passing cases change from '+fmt(d.beforePass)+' to '+fmt(d.afterPass)+'. ')+
      (counts.regressed?caseName(b.at,b.end)+' now fails. '+b.why:fmt(counts.fixed)+' cases improved.')+
      (own?'':left.name==='guard'||right.name==='guard'?' The guard checks both transfers.':' The two examples deliberately omit different error checks.'));
    set('Scope','Source revisions');
    for(const [index,v] of [left,right].entries()){
      const box=node('div','','cx-rev');
      box.append(node('small',index?'After':'Before'),node('strong',own?v.source.slice(0,16):labels[v.name]),
        node('code',fmt(index?d.afterPass:d.beforePass)+' passed · '+v.source.slice(0,12)));
      $('Masks').append(box);
    }
    const stats=node('div','','cx-rev');
    stats.append(node('strong',fmt(counts.regressed)+' new failures','cx-bad'),node('strong',fmt(counts.fixed)+' fixed','cx-good'),
      node('small',fmt(counts.failing)+' still fail · '+fmt(counts.passing)+' stayed green'));
    $('Masks').append(stats);
    $('Reverse').onclick=()=>showPair(revisionDiff(right,left));
    $('Examples').append(button('Run example',()=>play()),button(own?'Run repaired example':'Check repair',()=>play(!own&&right.name==='miss'?'miss':'shift','guard')));
    set('Review','Where behavior changed');
    set('Count',fmt(d.beforePass)+' → '+fmt(d.afterPass));
    columns('Matrix','Transfer','New failures','Fixed','Still fail');
    const describe=(kind,i)=>{
      const leftRow=left.rows[i],rightRow=right.rows[i];
      const pos=leftRow.at?explainPosition(leftRow.at):null;
      set('Detail',caseName(leftRow.at,leftRow.end)+(pos?' · '+pos.part+' bits · '+pos.action:''));
      set('Badge',({regressed:'New failure',failing:'Still failing',fixed:'Fixed',passing:'Still passing'})[kind]);
      $('Fact').replaceChildren(...[leftRow,rightRow].map((r,j)=>fact((j?'After':'Before')+' · '+(r.why?'Fail':'Pass'),
        fmt(r.row.calls)+' writes attempted. '+r.row.cleanupCount+(r.row.cleanupCount===1?' cleanup call.':' cleanup calls.')+' Exit '+r.row.exit+'. '+(r.why||''),!r.why)));
      set('RawLines',['Before SHA-256  '+left.source,'After SHA-256   '+right.source,'',
        'Write, cleanup fault, calls, rejection index, byte, accepted count, checksum, cleanups, cleanup result, calls after cleanup, exit.'+(own?' Host rows append mismatch position and actual byte.':''),
        'Before  '+leftRow.raw,'After   '+rightRow.raw].join('\n'));
    };
    const slot=i=>i<2?0:1+(((i>>1)-1)%6);
    const selectSlot=j=>{
      const choices=node('select');choices.setAttribute('aria-label','Result type');
      const byKind={};
      for(const [k,label] of [['regressed','New failures'],['fixed','Fixed'],['failing','Still fail'],['passing','Still pass']]){
        byKind[k]=groups[k].filter(i=>slot(i)===j);
        if(!byKind[k].length)continue;
        const option=node('option',label+' · '+fmt(byKind[k].length));option.value=k;choices.append(option);
      }
      let cursor=0;
      const prev=button('← Previous',()=>draw(cursor-1)),next=button('Next →',()=>draw(cursor+1)),count=node('small');
      function draw(n){
        const k=choices.value,list=byKind[k];cursor=n;
        prev.disabled=!n;next.disabled=n===list.length-1;
        count.textContent=fmt(n+1)+' / '+fmt(list.length);
        describe(k,list[n]);
      }
      choices.onchange=()=>draw(0);
      $('Chooser').replaceChildren(choices,prev,count,next);draw(0);
    };
    const parts=['Controls','1 · High data','2 · Enable ↑','3 · Enable ↓','4 · Low data','5 · Enable ↑','6 · Enable ↓'];
    d.slots.forEach((s,j)=>{
      const r=row([parts[j],fmt(s.regressed),fmt(s.fixed),fmt(s.failing)],['',s.regressed?'cx-bad':'',s.fixed?'cx-good':'',''],()=>selectSlot(j));
      if(slot(first)===j){choose(r);selectSlot(j)}
    });
    set('Rule','Each write runs with both cleanup outcomes. A new failure means a previously passing input failed. Controls inject no write fault.');
    set('Next',counts.regressed?'Block this regression':counts.failing?'Existing failures remain':'No failures in this scan');
    set('Hint',own?'The review includes source hashes, the first changed cases and the transfer breakdown. Rebuild from trusted source before relying on an imported result.':
      'From the LCD kit, run node contribute/gate.mjs contribute/examples/'+left.name+'.c contribute/examples/'+right.name+'.c to reproduce this comparison.');
    $('Do').append(button('Save strict JUnit ↓',()=>save(lcdJUnit(d,true),'LCD-strict.xml','application/xml')));
    if(!own&&right.name!=='guard')$('Do').append(button('Run repaired client',()=>play(right.name,'guard'),'cx-primary'));
    set('Limits',own?'Host records were checked for consistency. They do not identify the tester. Run the scans on the same host with the same tools.':'These local C runs use WebAssembly. The example is independent of the saved QNX service measurements.');
    set('More','Test your C file →');$('More').href='#regression';
    $('Note').onclick=()=>save(lcdNote(d),'LCD-comparison.md','text/markdown');
  }
  async function play(a='miss',b='shift'){
    files(false);
    const ticket=reset('running');
    $('Result').hidden=true;$('Note').disabled=true;
    $('Progress').value=0;$('Progress').hidden=false;
    set('Evidence','Local WebAssembly');set('Source','Simulated I²C bus');
    set('Title','Comparing every write…');set('Lead','Each client runs 15,590 times. Both cleanup outcomes are tested.');
    try{
      engine??=makeEngine(model);
      const results=[a,b].map(name=>({name,source:model.clients[name].source,kind:'wasm',host:'WebAssembly',all:true,rows:[]}));
      for(let i=0;i<15590;i++){
        for(const result of results)result.rows.push(engine.run(result.name,i>>1,i&1));
        if(i%512===511){
          $('Progress').value=i+1;
          await new Promise(resolve=>setTimeout(resolve,0));
          if(ticket!==token)return;
        }
      }
      if(ticket===token)showPair(revisionDiff(...results));
    }catch(e){if(ticket===token){native();error(e)}}
  }
  function files(open){
    $('Files').hidden=!open;$('Import').setAttribute('aria-expanded',String(open));
  }
  $('Import').onclick=()=>{files($('Files').hidden);if(!$('Files').hidden)$('FileA').focus()};
  $('Files').onsubmit=async e=>{
    e.preventDefault();
    if(mode==='running')native();
    const ticket=++token;
    try{
      const records=await Promise.all(['FileA','FileB'].map(async id=>{
        const f=$(id).files[0];
        if(!f)throw Error('Choose both a baseline and a candidate scan.');
        const packet=await io.filePacket(f,f.name.endsWith('.gz'));
        return inspectReceipt(packet,lcd,io.sha);
      }));
      if(ticket===token)io.compare(records);
    }catch(err){if(ticket===token)error(err)}
  };
  io.compare=records=>{
    const d=revisionDiff(...records);
    files(false);showPair(d);
    if(root.hidden){pendingImport=true;location.hash='compare'};
  };
  $('Native').onclick=()=>{files(false);native()};
  $('Live').onclick=()=>{files(false);play()};
  $('Kit').onclick=()=>save(live?kit:samplesKit(),live?'QNX-LCD-Regression.zip':'QNX-Seven-Samples.zip','application/zip');
  function start(){
    if(root.hidden){pendingImport=false;token++;if(mode==='running')mode='';return}
    if(pendingImport){pendingImport=false;return}
    if(location.hash==='#lcd-compare'){play();return}
    if(location.hash==='#compare'&&(mode==='live'||mode==='host')){native();return}
    if(!mode)native();
  }
  addEventListener('hashchange',start);start();
}

// The page only filters verified recordings. Never execute imported content.
export function mountFinder({table:original,names,edits,contract,samples,recovery},kit) {
  const $=id=>document.getElementById('f'+id);
  const text=(id,value)=>{$(id).textContent=value};
  const tag=(what,label='',cls='')=>{const n=document.createElement(what);n.textContent=label;n.className=cls;return n};
  let wanted=127, candidate, plan, returned, table, restart=true;
  let view=2;
  const readCount=(entry,scope)=>entry.rows.filter((row,i)=>(scope&(1<<i))&&row.next===73).length;
  const shownNames=[...names,'Unlock and clear handle'];
  const appNames=['10K potentiometer','GG board','LED control','LCD 1602','BH1750 light sensor','SHT3x sensor','PCA9685 controller'];
  const flags=[1,2,4,8,16,32];
  const appList=mask=>appNames.filter((_,i)=>mask&(1<<i)).join(', ');
  const diff=mask=>(mask&32?(mask&1?recovery.pair:recovery.retry):'')+
    edits.filter((s,i)=>mask&flags[i]&&(!i?!(mask&32):true)).join('');
  function walk(){
    const mode=Number($('case').value);
    const records=recovery.probes.filter(row=>row.mode===mode&&row.variant===view);
    const item=records[0];
    const fail=item.ce!==0,skip=item.retry===99;
    document.querySelectorAll('[data-library]').forEach(btn=>btn.setAttribute('aria-pressed',String(Number(btn.dataset.library)===view)));
    text('scenario',[
      'Close the handle while the first service is still running. Then start a new service.',
      'Try to read before a service exists. Start one and check whether another thread can acquire the lock.',
      'Close the private test handle just before cleanup. The service is still running.',
      'Read 42 from the first service. Wait for it to exit, run cleanup and start a replacement that returns 73.'
    ][mode]);
    const steps=[
      ['First read',item.first===0?'Byte '+item.before:'No service',item.oe?'warn':''],
      ['Close',item.cleanup===99?'Skipped':fail?'EBADF':'OK',fail?'warn':''],
      ['Library result',item.cleanup===99?'Open −1':item.cleanup===-4?'Error −4':fail?'Success 0':'OK 0',fail?(item.cleanup?'win':'warn'):''],
      ['Worker lock',item.lock?'Busy':'Free',item.lock?'warn':'win'],
      ['Next read',skip?'Skipped':'Byte '+item.value,skip?'warn':'win']
    ];
    $('steps').replaceChildren(...steps.map(([label,v,c])=>{
      const n=tag('li');n.append(tag('span',label),tag('b',v,c));return n;
    }));
    const message=fail?(item.cleanup===-4?'Cleanup reports the failure. ':'Cleanup hides the failure. '):
      mode===1?'The first open fails. ':'The clean close succeeds. ';
    text('readout',message+(skip?'A second thread finds the mutex busy, so the test skips the read.':'The test reads 73 from the replacement service in the same process.'));
    text('lines','QNX 8.0.0 x86_64 · '+recovery.names[view]+' · '+recovery.modes[mode]+'\nLibrary SHA-256 '+recovery.digests[view]+'\n\n'+records.map(r=>r.line).join('\n'));
  }
  $('console').onclick=()=>$('log').click();
  $('log').onchange=async e=>{
    const file=e.target.files[0];e.target.value='';if(!file)return;
    $('console').disabled=true;
    try{
      if(file.size>1048576)throw Error('Select a console log up to 1 MiB.');
      const r=checkConsole(await file.text(),recovery.plans,recovery.table);
      $('checked').className='fok';
      text('checked',(r.included?'Included boot ID':'Different boot ID')+' · '+r.token.slice(0,8)+' · '+r.runs+' of '+r.runs+
        ' rows match. All '+r.total+' outcomes agree across the full sweep. The log cannot prove who ran it.');
    }catch(err){
      $('checked').className='flost';
      text('checked','Could not verify this run. '+err.message);
    }finally{$('console').disabled=false}
  };
  $('case').onchange=walk;
  document.querySelectorAll('[data-library]').forEach(btn=>btn.onclick=()=>{view=Number(btn.dataset.library);walk()});
  walk();
  function work(){
    const all=population(wanted)*2*table.length;
    const jobs=new Map();
    for(const entry of table)entry.rows.forEach((r,i)=>{
      if(wanted&(1<<i)){
        if(!jobs.has(r.bin))jobs.set(r.bin,{app:appNames[i],masks:[]});
        jobs.get(r.bin).masks.push(entry.mask);
      }
    });
    const n=jobs.size*2,saved=all-n;
    text('work','For your selection, '+n+' runs reproduce the outcomes of '+all+' tests. The build uses '+jobs.size+' distinct application binaries. Each runs once with the service up and once after it exits.');
    text('needed',n+' runs needed');text('avoided',saved+' repeats avoided · '+(saved*100/all).toFixed(1)+'%');
    $('percent').style.width=(100*n/all)+'%';
    $('scope').hidden=wanted===127;
    text('builds',recovery.matching+' of 45 executable hashes matched across the two builds. The rows below group combinations by shared binary. The numbers on the right are edit masks.');
    text('joblist',Array.from(jobs,([id,v])=>'Binary '+id+' · '+v.app+' · '+v.masks.join(', ')).join('\n'));
  }
  $('scope').onclick=()=>select(127);

  function showImport(){
    const box=$('import');
    if(!returned){box.textContent='';return}
    const r=summarizeRun(returned,contract,reviewReturn,table,wanted);
    const rev=r.mask===null?'This source has no QNX recording.':
      (r.mask===plan.best.mask?'Matches the recommended source. ':'Different recorded source. ')+
      (r.different?r.different+' host observations differ.':'All 28 host observations agree with the matching QNX cases.');
    const known=restart&&r.mask!==null;
    const replay=known?readCount(table[r.mask],wanted):0;
    const extra=restart?(known?' Recorded on QNX, '+replay+' of '+population(wanted)+' follow-up reads succeeded.':' Reconnection unmeasured.'):'';
    text('import',(r.pass?'Host pass':'Host fail')+' · '+returned.target+' · '+r.cases+' host checks in scope. '+
      r.missed+' missed errors and '+r.dirty+' broken controls. '+rev +extra+' Source '+r.source.slice(0,12)+'.');
    box.className=r.pass&&!(r.different>0)&&(!restart||(known&&replay===population(wanted)))?'fok':'flost';
  }
  const rows=appNames.map((name,i)=>{
    const row=tag('label','','frow'),title=tag('span','','fapp'),tick=tag('input'),before=tag('span'),after=tag('span');
    tick.type='checkbox';tick.setAttribute('aria-label',name);tick.id='fapp-'+i;
    tick.onchange=()=>{const next=wanted^(1<<i);if(!next){tick.checked=true;return}select(next)};
    title.append(tick,tag('span',name));row.append(title,before,after);$('samples').append(row);
    return {tick,row,before,after};
  });
  function cell(n,yes,active){
    n.className=active?yes?'fok':'flost':'';
    n.textContent=active?yes?'Reported':'Missed':'—';
  }
  function update(){
    const report=covered(table[candidate].rows),prior=covered(table[1].rows);
    const score=restart?recovered(table[candidate].rows):report,lost=wanted&~score;
    const size=population(wanted),pass=population(wanted&score);
    const best=plan.best.mask===candidate;
    $('bar').replaceChildren();
    rows.forEach(({tick,row,before,after},i)=>{
      const b=1<<i;
      tick.checked=!!(wanted&b);tick.disabled=tick.checked&&size===1;
      row.classList.toggle('off',!tick.checked);
      cell(before,(restart?report:prior)&b,tick.checked);
      if(restart){
        const value=table[candidate].rows[i].next;
        cell(after,value===73,tick.checked);
        if(tick.checked)after.textContent=value===73?'Byte 73':'Skipped';
      }else cell(after,score&b,tick.checked);
      $('bar').append(tag('i','',tick.checked?(score&b?'ok':'missed'):''));
    });
    document.querySelectorAll('[data-want]').forEach(el=>el.setAttribute('aria-pressed',String(Number(el.dataset.want)===wanted)));
    text('score',size===1?(pass?'Error reported':'Error missed'):pass+' of '+size+' report the error');
    const editCount=population(plan.best.mask);
    const fail=population(lost);
    const why=lost?(fail<3?appList(lost)+(fail===1?' exits':' exit')+' 0 despite the failed close.':fail+' programs still exit 0 when cleanup fails.'):
      editCount===1?'The library fix in PR #13 is enough. Each selected program already checks the return value.':
      'PR #13 covers '+population(prior&wanted)+' of '+size+'. '+(editCount===2?'One local change covers':(editCount-1)+' local changes cover')+' the rest.';
    if(restart){
      const reads=readCount(table[candidate],wanted),seen=population(report&wanted);
      text('score',pass+' of '+size+' pass both checks');
      const whyReport=seen===size?'Every selected app reports the failure. ':seen+' of '+size+' report the failure. ';
      text('why',whyReport+(reads===size?'A test read in each process reaches the new service.':'The lock stays busy, so the test skips the next read.'));
      text('hint',best?'Uncheck “Unlock and clear handle” to see how it affects the next read.':'Restore changes to download the fix.');
    }else text('why',why);
    text('count','Minimum · '+editCount+(editCount===1?' change':' changes'));
    text('clean',size===1?'The clean control passes.':table[candidate].rows.filter((r,i)=>wanted&(1<<i)&&!r.clean&&!r.normal).length+' of '+size+(size===1?' clean control passes.':' clean controls still pass.'));
    $('restore').disabled=best;
    for(const item of $('changes').children){
      const on=!!(candidate&Number(item.dataset.bit));
      item.querySelector('input').checked=on;
      item.classList.toggle('off',!on);
    }
    if(!restart)text('hint',best?'Uncheck a change to see which errors go unreported.':'Restore changes to download the fix.');
    $('export').disabled=!best;
    $('plain').disabled=!best;
    const entry=table[candidate];
    text('source','Edit mask '+candidate+' · '+plan.candidates+' of '+table.length+' combinations cover your selection · 11 source files · SHA-256 '+entry.digest);
    text('raw',entry.rows.map((r,i)=>wanted&(1<<i)?appNames[i]+'\n'+r.raw.join('\n'):null).filter(Boolean).join('\n\n'));
    text('diffcode',diff(candidate)||'No changes to the original sample.');
    showImport();
  }
  function select(n){
    wanted=n;plan=choose(table,wanted,restart);candidate=plan.best.mask;
    $('changes').replaceChildren();
    for(const {bit,lost} of [...plan.losses].sort((a,b)=>(b.bit===32)-(a.bit===32))){
      const row=tag('label'),tick=tag('input');row.dataset.bit=bit;
      const i=flags.indexOf(bit);
      tick.type='checkbox';tick.id='fedit-'+bit;tick.setAttribute('aria-label',shownNames[i]);
      tick.onchange=()=>{candidate^=bit;update()};
      const n=population(lost);
      row.title='Removing just this change loses '+appList(lost);
      row.append(tick,tag('span',shownNames[i]),tag('small',bit===1?'PR #13':bit===32?'PR #3':n+(n===1?' app':' apps')+' · local'));
      $('changes').append(row);
    }
    update();
    if(restart)work();
  }
  document.querySelectorAll('[data-want]').forEach(btn=>btn.onclick=()=>select(Number(btn.dataset.want)));
  $('restore').onclick=()=>{candidate=plan.best.mask;update()};
  $('diff').onclick=()=>{$('patch').open=true;$('patch').scrollIntoView({block:'start'});$('patch').querySelector('summary').focus({preventScroll:true})};
  $('plain').onclick=()=>download(new Blob([diff(plan.best.mask)],{type:'text/plain'}),'change.patch');
  $('export').onclick=()=>{
    const {mask,digest}=plan.best;
    const blob=appendSelection(kit(),{format:restart?'hub-recovery/1':'hub-selection/1',wanted,mask,digest,apps:samples.filter((s,i)=>wanted&(1<<i)).map(s=>s.id)},diff(mask));
    download(blob,(restart?'QNX-Hub-Reconnect-':'QNX-Hub-Fix-')+wanted+'.zip');
    text('hint','Unzip the kit and run node selection/check.mjs');
  };
  $('open').onclick=()=>$('file').click();
  $('file').onchange=async e=>{
    const f=e.target.files[0];e.target.value='';if(!f)return;
    try{
      if(f.size>32000)throw Error('Select a review.json file up to 32 KB.');
      const data=JSON.parse(await f.text());
      summarizeRun(data,contract,reviewReturn,table,wanted);returned=data;showImport();
    }catch(err){
      returned=null;$('import').className='flost';
      text('import','Could not verify this result. '+(err instanceof SyntaxError?'Select JSON generated by the kit.':err.message));
    }
  };
  const oldSchema=$('schema').textContent;
  function goal(both){
    restart=both;table=restart?recovery.table:original;
    $('report').setAttribute('aria-pressed',String(!restart));
    $('restart').setAttribute('aria-pressed',String(restart));
    text('lead',restart?'Select samples to find the smallest tested patch that reports a failed close and lets the process read from the new service.':
      'Select samples to find the smallest tested patch that reports a failed I²C close.');
    text('col1',restart?'Error':'PR #13');text('col2',restart?'Next read':'Your patch');
    text('mode',restart?'Service restart':'Preclosed handle');
    $('walk').hidden=$('plan').hidden=$('native').hidden=!restart;
    $('original').hidden=restart;
    $('trace').open=$('patch').open=false;
    text('schema',restart?'Each line shows the mask, binary and fault flag. After APP come the sample ID, request count, close error, cleanup return, app return, cached handle, lock result, new byte, read and cleanup results, and exit. Code 99 means skipped. Zero in a skipped byte field means no measurement.':oldSchema);
    const stats=restart?[[table.length,'edit combinations'],[recovery.total,'QNX app runs'],[recovery.unique,'runs in the shorter test'],[recovery.probes.length,'library checks']]:
      [[32,'edit combinations'],[448,'QNX app runs'],['500,544','device requests'],[23,'ARM64 builds only']];
    $('facts').replaceChildren(...stats.map(([num,label])=>{const d=tag('div');d.append(tag('b',num),tag('span',label));return d}));
    select(wanted);
  }
  $('report').onclick=()=>goal(false);$('restart').onclick=()=>goal(true);
  goal(true);
}

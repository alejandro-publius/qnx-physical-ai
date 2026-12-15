// Only exact dependency bytes can match native evidence.
function mountImpact(model,samples,sampleKit,motor,motorBytes,examples){
  const root=document.getElementById('impact');
  const {impact:{original,base,meta,line},recovery}=samples;
  const $=name=>document.getElementById('ip'+name);
  const set=(name,value)=>{$(name).textContent=value};
  const make=(type,value,cls='')=>{
    const n=document.createElement(type);n.textContent=value;n.className=cls;return n;
  };
  const hash=async text=>{
    const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
    return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
  };
  const sourcePatch=mask=>recoveryPatch(samples,mask);
  const followUp=mask=>({0:recovery.pair,1:recovery.retry,32:line,33:''}[mask&33]+sourcePatch(30&~mask));
  const label=mask=>({0:'Original',1:'PR #13',32:'PR #3 · I²C only',33:'Both library changes',63:'Both + four caller repairs'}[mask]||'Recorded combination '+mask);
  const status=v=>v===null?'Unknown':v?'Yes':'No';
  let current,token=0,started=false,selected=-1;
  // Other reviews get a focused view. Returning to the patch
  // keeps the reviewer’s exact candidate, receipt and selected program.
  const checks={FieldTitle:['Field','field'],CopyTitle:['Copies','copies'],MotorTitle:['Motor','motor']};
  function showCheck(title){
    for(const [id] of Object.values(checks))$(id).hidden=checks[title]?.[0]!==id;
    $('Overview').hidden=!!title;
    $('Support').hidden=!title;
  }
  function focus(key){
    if(Object.hasOwn(checks,key)){
      showCheck(key);
      const hash='#'+checks[key][1];
      if(location.hash!==hash)location.hash=hash;
    }else if(key==='RunTitle'){
      $('RunPanel').open=true;
    }
    $(key).focus({preventScroll:true});
    $(key).scrollIntoView({block:'start'});
  }
  $('Back').onclick=()=>{
    showCheck();
    location.hash='impact';
    focus('Title');
  };
  $('Find').onclick=()=>focus('CopyTitle');
  $('ShowField').onclick=()=>focus('FieldTitle');
  $('MoreMotor').onclick=()=>select('motor');
  function guestPassed(){
    return current.receipt?.guest&&current.receipt.passed===model.apps.length;
  }
  // Show the actual small edit for this caller (or the shared library).
  // Long patches still have the complete diff below the results.
  function previewChange(i){
    const figure=$('Change');
    figure.hidden=true;
    if(current.uploaded||!current.patch)return;
    const lines=current.patch.split('\n');
    for(const index of model.apps[i].deps){
      const path=model.paths[index],start=lines.indexOf('+++ b/'+path);
      if(start<0)continue;
      const edits=[];
      for(const line of lines.slice(start+1)){
        if(line.startsWith('diff ')||line.startsWith('--- '))break;
        if(line.startsWith('+')||line.startsWith('-'))edits.push(line);
      }
      if(!edits.length||edits.length>4)return;
      figure.querySelector('figcaption').textContent=path.split('/').pop();
      figure.querySelector('pre').replaceChildren(...edits.map((line,i)=>
        make('span',line+(i===edits.length-1?'':'\n'),line.startsWith('+')?'added':'removed')));
      figure.hidden=false;
      return;
    }
  }
  function choose(i){
    selected=i;
    const {result,mask}=current;
    const app=result.apps[i],a=app.after;
    Array.from($('Matrix').children).forEach((b,index)=>b.setAttribute('aria-pressed',String(index===i)));
    set('Name',app.name);set('Build',a.known?'Build '+a.bin:'Unverified');
    $('Raw').open=false;
    previewChange(i);
    $('Steps').replaceChildren();
    const step=(title,detail,ok)=>{
      const n=make('div','',ok===null?'unknown':ok?'pass':'miss');
      n.append(make('span',title),make('strong',detail));$('Steps').append(n);
    };
    const deps=model.apps[i].deps.map((k,j)=>model.paths[k]+'\n'+a.inputs[j]);
    if(!a.known&&current.receipt?.guest){
      const {packet,apps}=current.receipt;
      const [clean,fault]=apps[i].results;
      const binary=packet.data.build.trimEnd().split('\n').find(line=>line.endsWith('  src/bin/hub-case'+(i+2))).split(' ')[0];
      set('Build','QNX rerun');
      set('Story',apps[i].pass?'This build passed both checks in the QNX guest. The program reported the error and the test read 73 after the service restarted.':
        'This build failed a check in the QNX guest. View the logs for the clean and failed closes.');
      step('Library cleanup',String(fault.cleanup),fault.cleanup===-4);
      step('Program exit',clean.exit+' clean · '+fault.exit+' on failure',clean.exit===0&&fault.exit===1);
      step('Follow-up read',fault.next===73?'73 · recovered':'Skipped',fault.next===73);
      set('Rows',[model.target+' · '+model.compiler,'QEMU · simulated I²C · 2 virtual CPUs',
        'Clean close',clean.raw,'Failed close',fault.raw,'Binary SHA-256',binary,
        'Record SHA-256',packet.digest,'Source inputs · SHA-256',...deps].join('\n'));
      return;
    }
    if(!a.known){
      set('Story',current.receipt?'The host result covers this source. This build still needs a QNX run.':
        'No recorded QNX build matches these source files. Run this version on QNX to check it.');
      step('Archive match','No match',null);
      if(current.receipt)step('Host test',current.receipt.apps[i].pass?'Passed':'Failed',current.receipt.apps[i].pass);
      step('Next step','Run on QNX',null);
      set('Rows',['No recorded QNX build matches these files.','Changed files',...app.changed,'Source inputs · SHA-256',...deps].join('\n'));
      return;
    }
    const [clean,fault]=a.rows;
    const comment=fault.cleanup===0?'The library returned success after the I²C service exited. The program received no error.':
      !a.report?'The library returned an error, but this program exited with code 0. A supervisor would see a successful exit.':
      !a.read?'The program reported the error. The library kept the lock and stale handle, so the test skipped the next read.':
      'The program reported the error. The library released the lock and the test read 73 from the replacement service.';
    set('Story',comment);
    step('Library cleanup',fault.cleanup===0?'0 · success':'−4 · error',fault.cleanup===-4);
    step('Program exit',fault.exit===1?'1 · failure':'0 · success',a.report);
    step('Follow-up read',a.read?'73 · recovered':'Skipped',a.read);
    const match=recovery.table[mask]?.rows[i];
    const raw=match?match.raw:a.rows.map(r=>r.raw);
    set('Rows',[
      model.target+' · '+model.compiler,'QEMU · virtual I²C resource manager',
      'Clean control · exit '+clean.exit+' · read '+clean.next,
      'Service exit · '+fault.calls.toLocaleString('en-US')+' transfers · mutex '+fault.lock+' · cached '+fault.cached,
      'Rows from recovery/'+(match?'apps.txt':'focused.txt'),...raw,
      'Binary SHA-256 · hub-case'+a.bin,a.binary,'Source inputs · SHA-256',...deps
    ].join('\n'));
  }
  function draw(){
    const {result,mask,delta,patch,uploaded}=current;
    const {after:a,unknown,apps}=result;
    const cases={
      0:['All 7 programs missed the error','The I²C service exited before cleanup. The library returned success and kept a stale handle, so the test skipped the next read.','View pull request #13',1],
      1:['4 of 7 programs missed the cleanup error','The I²C service exited before cleanup. With pull request #13, 3 programs reported the error. All 7 kept the lock, so the test skipped the next read.','View both library fixes',33],
      32:['All 7 programs missed the cleanup error','The I²C change in pull request #3 released the lock and cleared the stale handle. The next read succeeded for all 7 programs, but the library didn’t report the failed close.','View both library fixes',33],
      33:['4 of 7 programs still report success on failure','The next read succeeded for all 7 programs. The library returned an error, but 4 callers ignored it and exited with code 0.','View 4 caller fixes',63],
      63:['All 7 programs passed both checks','All 7 programs reported the cleanup error and the test read 73 after each restart. Only 1 of 64 recorded combinations passed both checks for every program.','View sensor patch','sensor']
    };
    const [title,lead,next,destination]=cases[mask]||(
      unknown?[a.known+' of 7 builds match the QNX archive',unknown+(unknown===1?' program needs':' programs need')+' a new QNX run because the source files changed.','View recorded fixes',63]:
      [a.passed+' of 7 programs passed both checks',a.report+' of 7 reported the error. The next read succeeded for '+a.read+' of 7.','View all fixes',63]);
    const sensor=a.source===examples.combined.source;
    $('CompareRun').hidden=!sensor;
    const selection=sensor?'Sensor patch':mask===1?'Pull request #13':mask===32?'I²C change from #3':mask===33?'Both library fixes':mask===63?'Library and caller fixes':
      mask>=0?label(mask):a.source===examples.practice.source?'LCD patch':'Custom patch';
    set('Selection',selection);
    $('RunPanel').open=false;
    $('Combined').hidden=sensor;
    for(const button of $('Cases').children)button.setAttribute('aria-pressed',
      String(button.dataset.case==='sensor'?sensor:Number(button.dataset.case)===mask));
    function update(){
      const {receipt}=current,guest=receipt?.guest,passed=guestPassed();
      const active=id=>receipt?.digest===examples.combined[id].digest;
      const headline=passed&&unknown?'All 7 programs passed in the QNX guest':
        sensor&&receipt&&!guest&&receipt.passed===7?'All 7 programs passed on the host':title;
      set('Title',headline);
      set('Lead',passed&&unknown?(sensor?'The new SHT3x build passed both checks in a separate QNX run with the 6 unchanged programs. The archive still matches 6 builds.':
         'This QNX run covers all 7 programs. The original archive stays unchanged.'):
         sensor&&!guest?'The archive covers 6 builds. The SHT3x source changed. Compare the recorded Mac and QNX guest results for the same patch.':lead);
      if(sensor){
        for(const [id,selected] of [['Only',!receipt],['Mac',active('host')],['Qnx',active('packet')]])
          $(id).setAttribute('aria-pressed',String(!!selected));
        set('Decision',passed?'7/7 passed · 4 controls matched':receipt?.guest?'Some QNX guest checks failed':
          receipt?.passed===7?'7/7 passed on host · QNX check pending':receipt?'Some host checks failed':'6/7 builds match');
        $('Decision').className=passed?'complete':'';
      }
      set('RunSummary',receipt?(guest?'QNX guest':'Host')+' run · 14 observations'+(guest?' and 4 controls':''):'Check a test result');
      set('Next',next);
      $('Next').onclick=async()=>{
        if(await select(destination)&&$('Title').getBoundingClientRect().top<120)focus('Title');
      };
      if(sensor&&!guest){
        set('Next',receipt?'View QNX results':'View Mac results');
        $('Next').onclick=async()=>{
          await $(receipt?'Qnx':'Mac').onclick();
          if($('Title').getBoundingClientRect().top<120)focus('Title');
        };
      }else if(sensor&&passed){
        set('Next','Download test kit');
        $('Next').onclick=()=>{$('Kit').click();focus('Feedback')};
      }else if(receipt&&unknown){
        set('Next','View test result');$('Next').onclick=()=>focus('RunTitle');
      }else if(a.source===examples.practice.source){
        set('Next','View Mac results');
        $('Next').onclick=async()=>{await $('ExampleRun').onclick();focus('RunTitle')};
      }
      set('Matched',a.known+'/7 exact matches'+(guest&&unknown?' in archive':''));
      set('Scope',(uploaded?'Your patch · ':'')+result.changed.length+' changed '+(result.changed.length===1?'file':'files')+
        ' · '+result.affected+(result.affected===1?' program affected · ':' programs affected · ')+(unknown?guest?unknown+' from the QNX rerun':unknown+' without QNX results':'clean controls passed'));
      $('Matrix').replaceChildren();
      const tally=[0,0,0],programs=[];
      for(const [i,app] of apps.entries()){
        const row=make('button','','ip-cols ip-line'),b=app.after;
        row.type='button';
        const fresh=guest&&!b.known;
        let values=[b.report,b.read,b.pass];
        if(fresh){
          const {results,pass}=receipt.apps[i],[clean,fault]=results;
          values=[clean.cleanup===0&&clean.exit===0&&fault.cleanup===-4&&fault.exit===1,
            results.every(r=>r.next===73&&r.cached===0&&r.lock===0),pass];
        }
        // The export uses the same checked values as the screen. Host rows
        // can explain a missing build, but cannot fill a QNX matrix cell.
        programs.push({name:app.name,values,bin:b.bin,fresh:!!fresh,
          observations:b.known?b.rows:receipt?.apps[i].results});
        const name=make('span',app.name);
        if(fresh)name.append(make('small','Rerun','ip-new'));
        row.append(name);
        for(const [k,value] of values.entries()){
          if(value)tally[k]++;
          const state=value===null?'unknown':value?'pass':'miss';
          const cell=make('span','');cell.append(make('span',value===null?'?':value?'✓':'×',state));
          row.append(cell);
        }
        row.setAttribute('aria-label',app.name+(fresh?' from QNX rerun':'')+'. Reports error '+status(values[0])+'. Reads again '+status(values[1])+'. Both '+status(values[2]));
        row.onclick=()=>{choose(i);if(window.matchMedia?.('(max-width: 880px)').matches)focus('Name')};$('Matrix').append(row);
      }
      $('Snapshot').onclick=()=>{
        const svg=impactSnapshot({headline,selection,programs,selected,tally,base,source:a.source,known:a.known,
          record:receipt&&{guest,passed:receipt.passed,mac:active('host')||receipt.digest===examples.practice.packet.digest}});
        download(new Blob([svg],{type:'image/svg+xml'}),'QNX-Patch-Snapshot.svg');
      };
      $('Totals').replaceChildren(...['Passed',...tally.map(n=>n+' / 7')].map(s=>make('strong',s)));
      choose(unknown?apps.findIndex(v=>!v.after.known):selected>=0?selected:Math.max(0,apps.findIndex(v=>!v.after.report)));
    }
    current.receiptChanged=update;
    update();
    $('Delta').hidden=!delta;
    $('MoreMotor').hidden=mask!==63;
    set('Label','Files changed · '+result.changed.length);
    set('DiffHelp','Comparing with '+base.slice(0,7)+'. The downloaded review excludes imported source code.');
    // Imported diffs are untrusted plain text. Highlight a bounded number
    // of lines and keep the full, copyable text intact for large patches.
    const diff=$('Diff');
    const lines=patch.split('\n');
    if(!patch||lines.length>1500){
      diff.textContent=patch||'No files changed. Select a patch to compare it with this revision.';
    }else{
      diff.replaceChildren(...lines.map((line,i)=>{
        const style=/^(diff |@@|--- |\+\+\+ )/.test(line)?'hunk':
          line.startsWith('+')?'added':line.startsWith('-')?'removed':'';
        return make('span',line+(i===lines.length-1?'':'\n'),style);
      }));
    }
    set('Hashes',[
      'Source set SHA-256',a.source,'QNX recording SHA-256',recovery.hashes['apps.txt'],
      ...meta.map(([id,commit,blob])=>label(id)+'\nRevision '+commit+'\nI²C blob '+blob)
    ].join('\n'));
    $('Next').hidden=$('Body').hidden=false;
  }
  async function evaluate(input,uploaded=false){
    const ticket=++token;
    tools.enable(false);
    $('Error').hidden=true;set('Feedback','');
    $('Note').disabled=$('Snapshot').disabled=$('Delta').disabled=$('Next').disabled=$('Kit').disabled=true;
    try{
      const patch=typeof input==='string'?input:await input();
      if(ticket!==token)return;
      const tree=uploaded||patch?applySampleDiff(original,patch):original;
      const result=await assessImpact(model,original,tree,hash);
      const mask=recovery.table.findIndex(v=>v.digest===result.after.source);
      if(mask>=0&&result.apps.some((app,i)=>app.after.bin!==recovery.table[mask].rows[i].bin))
        throw Error('The source files don’t match the recorded QNX builds.');
      let delta='';
      if(mask>=0&&mask!==63){
        delta=followUp(mask);
        const checked=await assessImpact(model,tree,applySampleDiff(tree,delta),hash);
        if(checked.after.passed!==7||checked.after.source!==recovery.table[63].digest)
          throw Error('The remaining fixes don’t match the recorded source files.');
      }
      if(ticket!==token)return;
      current={patch,result,mask,delta,uploaded};
      tools.reset();draw();return true;
    }catch(e){
      if(ticket!==token)return;
      set('Error','Hub couldn’t review this patch. '+e.message+(current?' Hub is still showing the previous patch.':''));
      $('Error').hidden=false;
      if(!current){set('Title','Hub couldn’t verify the source files');set('Lead','Open the original QNX Hub review file in an up-to-date browser.')}
    }finally{
      if(ticket===token&&current){
        $('Note').disabled=$('Snapshot').disabled=$('Delta').disabled=$('Next').disabled=$('Kit').disabled=false;
        tools.enable(true);
      }
    }
  }
  function select(mask){
    if(mask==='sensor')return evaluate(examples.combined.patch);
    if(mask==='motor'){
      showMotor('wrapper');
      focus('MotorTitle');
      return;
    }
    return evaluate(sourcePatch(mask));
  }
  function note(){
    const {result,mask,delta}=current;
    const lines=['# QNX Hub · '+(mask>=0?label(mask):result.after.source===examples.combined.source?'SHT3x sensor repair':'Custom source change'),'',
      'Base '+base+' · '+model.target+' · QEMU · virtual I²C service',
      '','Source set SHA-256 '+result.after.source,
      '','## Original QNX archive','','| Program | Reports failure | Reads again | Both | QNX binary SHA-256 |','| --- | --- | --- | --- | --- |'];
    for(const {name,after:a} of result.apps)lines.push('| '+[name,status(a.report),status(a.read),status(a.pass),a.binary||'Unverified'].join(' | ')+' |');
    lines.push('','Matched '+result.after.known+'/7 program inputs in the archive. '+
      (guestPassed()?'A passing QNX rerun covers this exact revision.':result.unknown?'The outstanding builds need a QNX run.':''),'',
      'Numbers describe archived clean-close and service-exit observations. No imported code ran.',
      'PR #3 covers I²C only. PR #13 returns the cleanup result. The combined changes are a local experiment.',
      '','Recording SHA-256 '+recovery.hashes['apps.txt'],'','Changed inputs',...result.changed.map(path=>'- '+path));
    if(current.receipt){
      const {headline,verdict,digest,lines:rows}=current.receipt;
      lines.push('','## Returned test',headline,verdict,'Record SHA-256 '+digest,'','~~~text',...rows,'~~~');
    }
    if(delta)lines.push('','Apply remaining.patch on top of the exact candidate above. Its output matches recorded set 63.');
    return lines.join('\n')+'\n';
  }
  for(const button of $('Cases').children)button.onclick=()=>select(button.dataset.case==='sensor'?'sensor':Number(button.dataset.case));
  $('Open').onclick=()=>$('File').click();
  $('File').onchange=async e=>{
    const item=e.target.files?.[0];e.target.value='';
    if(!item)return;
    await evaluate(async()=>{
      if(!item.size||item.size>262144)throw Error('Choose a .diff or .patch file between 1 byte and 256 KiB.');
      return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await item.arrayBuffer());
    },true);
  };
  const tools=mountPatchTools({model,original,sourcePatch,examples,hash,patchState:()=>current,evaluate,focus,$,set,make});
  mountField({model,original,packet:examples.field,linux:examples.fieldLinux,
    guest:examples.fieldGuest,hash,$,set,make,focus});
  function showMotor(id){
    const revision=motor.variants.find(v=>v.id===id);
    const count=revision.clients.filter(v=>v.fault.exit===1&&v.clean.exit===0).length;
    const repaired=id==='repaired';
    $('Variant').value=id;
    set('MotorTitle',count===2?'Both MotorKit programs reported the error':'Both MotorKit programs missed the error');
    set('MotorLead',repaired?'MotorKit returned the cleanup error to both programs. Both exited with code 1 on failure and code 0 after a clean close.':
      id==='original'?'The original library returned success when the close failed. Both the DC motor and stepper programs exited with code 0.':
      'The I²C library returned −4. MotorKit ignored the error, so the DC motor and stepper programs exited with code 0.');
    set('MotorToggle',repaired?'View library fixes':'View caller fixes');
    $('MotorToggle').onclick=()=>showMotor(repaired?'wrapper':'repaired');
    $('MotorRows').replaceChildren();
    const raw=[revision.label,'Host · simulated transfers · '+motor.source,'Result digest '+motor.digest];
    for(const {name,clean,fault} of revision.clients){
      const cell=make('div','');
      cell.append(make('strong',name),make('span',clean.transfers.toLocaleString('en-US')+' transfers'),
        make('span','Clean close · exit '+clean.exit),make('b','Failed close · exit '+fault.exit,fault.exit===1?'pass':'miss'));
      $('MotorRows').append(cell);
      raw.push('',name+' · cleanup '+fault.cleanup+' · exit '+fault.exit,
        'Transfers · SHA-256 '+fault.trace,'Cached descriptor '+fault.cached+' · locked '+fault.locked);
    }
    set('MotorRaw',raw.join('\n'));
  }
  for(const v of motor.variants){
    const option=make('option',v.label);option.value=v.id;$('Variant').append(option);
  }
  $('Variant').onchange=()=>showMotor($('Variant').value);
  $('MotorKit').onclick=()=>download(new Blob([motorBytes],{type:'application/zip'}),'QNX-MotorKit.zip');
  showMotor('wrapper');
  $('Note').onclick=()=>download(new Blob([note()],{type:'text/markdown'}),'QNX-Patch-Review.md');
  $('Delta').onclick=()=>{
    if(current.delta)download(new Blob([current.delta],{type:'text/plain'}),'remaining.patch');
  };
  $('Kit').onclick=()=>{
    const {mask,delta,result,receipt}=current;
    // Only ship public source reconstructed from Hub. Never include the
    // uploaded diff, its header, a local filename, or a path from a record.
    const example=[examples.practice,examples.combined].find(e=>e?.source===result.after.source);
    const proposal=mask>0?sourcePatch(mask):example?.patch;
    const kind=mask===0?'original':proposal?'proposal':'private';
    const h={schema:'hub.handoff/1',base:result.before.source,basis:result.basis,
      candidate:result.after.source,kind,record:receipt?.digest??null};
    const cmd='node scripts/review-patch.mjs --recheck'+(kind==='private'?' /path/to/your.patch':'');
    const files=[['review.md',note()+'\n## Recheck this selection\n\n~~~sh\n'+cmd+'\n~~~\n'],
      ['handoff.json',JSON.stringify(h)+'\n']];
    if(proposal)files.push(['proposal.patch',proposal]);
    if(receipt)files.push(['returned.json',JSON.stringify(receipt.packet)+'\n']);
    if(delta)files.push(['remaining.patch',delta]);
    download(appendFiles(sampleKit(),files),'QNX-Patch-Kit.zip');
    set('Feedback','Extract the test kit'+(kind==='private'?' and provide your original patch separately':'')+'. From the extracted folder, run '+cmd);
  };
  let previousRoute;
  function start(){
    const from=previousRoute;
    previousRoute=location.hash;
    if(root.hidden)return;
    const combined=location.hash==='#combined'||(!location.hash&&document.querySelector('meta[name="hub-home"]').content==='combined');
    const key=Object.keys(checks).find(k=>'#'+checks[k][1]===location.hash);
    showCheck(key);
    if(key){
      if(!started){started=true;select(1)}
      focus(key);
    }else if(combined){
      started=true;
      if(current?.receipt?.digest!==examples.combined.packet.digest)tools.replay();
    }else if(!started||(from==='#combined'&&location.hash==='#impact')){
      started=true;select(1);
    }
  }
  addEventListener('hashchange',start);start();
}

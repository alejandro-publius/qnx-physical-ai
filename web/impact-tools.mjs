// Keep source lookup and returned observations separate. The archive is immutable.
function mountPatchTools({model,original,sourcePatch,examples,hash,patchState,evaluate,focus,$,set,make}){
  let attempt=0,folderTicket=0,copyPatch='',busy=false;
  const {manifest,practice,combined}=examples;
  function enable(active){
    busy=!active;
    if(!active)attempt++;
    for(const key of ['RunOpen','ExampleRun','RunClear','Other','Combined','RunExport','Only','Mac','Qnx'])$(key).disabled=!active;
  }
  function clear(){
    attempt++;
    patchState().receipt=null;
    $('RunError').hidden=$('RunOutput').hidden=$('Receipt').hidden=true;
    $('RunTrace').open=false;
    $('Controls').hidden=true;set('ControlRows','');
    for(const k of ['RunError','RunVerdict','RunRows','Receipt','Feedback'])set(k,'');
    patchState().receiptChanged?.();
  }
  function reset(){
    clear();
    const {result}=patchState(),example=result.after.source===practice.source;
    $('ExampleRun').hidden=!example;
    $('Other').hidden=example;
    set('RunTitle',example?'Test results for the LCD patch':'Test results for this patch');
    set('RunHint',example?'No recorded QNX build matches the new LCD source. View the recorded Mac results or open a result for this patch.':
      'Open a result for this patch to check all 11 source files and 14 observations.');
  }
  function explanation(run){
    const pending=run.apps.filter(app=>!app.ref).map(app=>app.name);
    if(run.passed!==run.apps.length)return 'Failed checks in '+run.apps.filter(a=>!a.pass).map(a=>a.name).join(', ')+'.';
    if(run.guest)return 'This QNX run covers the revision. The original archive stays unchanged.';
    if(pending.length===1)return pending[0]+' still needs a QNX run.';
    return pending.length?pending.length+' programs still need a QNX run.':'All seven inputs match the QNX archive.';
  }
  async function attach(load,origin){
    if(busy||!patchState())return;
    const state=patchState(),ticket=++attempt;
    $('RunError').hidden=true;
    try{
      const packet=await load();
      const run=await bindPatchResult(model,state.result,packet,hash);
      if(ticket!==attempt||patchState()!==state)return;
      const platform=(run.guest?'QNX guest · ':'Host · simulated I²C · ')+run.label;
      const headline=origin+' · '+platform+' · '+run.passed+'/7 passed';
      const verdict=explanation(run);
      const lines=run.apps.flatMap(a=>[a.name+(a.pass?' · pass':' · failed'),
        ...a.results.map(r=>(r.fault?'  Failed close  ':'  Clean close   ')+r.raw+
          (r.issues.length?'\n    '+r.issues.join(' · '):''))]);
      state.receipt={headline,verdict,digest:packet.digest,lines,packet,guest:run.guest,passed:run.passed,apps:run.apps};
      state.receiptChanged?.();
      set('Feedback','');
      set('RunVerdict',headline+'. '+verdict);
      $('RunVerdict').className=run.passed===7&&(!state.result.unknown||run.guest)?'complete':'pending';
      $('Receipt').className='ip-status '+$('RunVerdict').className;
      set('Receipt','View '+(run.guest?'QNX guest':'host')+' results with '+run.passed+' of 7 programs passing');
      $('Receipt').hidden=state.result.after.source===combined.source;
      set('RunRows',[...lines,'','Source SHA-256 '+run.source,'Record SHA-256 '+packet.digest].join('\n'));
      $('Controls').hidden=!run.guest;
      set('ControlRows',run.guest?model.controls.map((row,i)=>{
        const lcd=inspectRow(row,model.apps.find(a=>a.id===2),i%2);
        return (i<2?'Original caller':'Checked caller')+' · '+(lcd.fault?'failed':'clean')+
          ' close · exit '+lcd.exit+' · read '+lcd.next+'\n'+lcd.raw;
      }).join('\n'):'');
      $('RunOutput').hidden=false;$('RunTrace').open=false;
    }catch(error){
      if(ticket!==attempt||patchState()!==state)return;
      const text=/sources do not match/.test(error.message)?'This result is for different source files. Open the matching patch or choose a result for this patch.':
        /contradict/.test(error.message)?'This result conflicts with the recorded QNX checks. Compare the clean and failed closes in the logs.':
        'Hub couldn’t verify this result. Choose an unchanged checkout JSON file (32 KiB or smaller).';
      set('RunError',text+(state.receipt?' Hub is still showing the previous result.':' No result was added.'));
      $('RunError').hidden=false;
    }
  }
  $('RunClear').onclick=clear;
  $('Receipt').onclick=()=>focus('RunTitle');
  $('RunExport').onclick=()=>$('Kit').click();
  $('RunOpen').onclick=()=>$('RunFile').click();
  $('RunFile').onchange=async e=>{
    const item=e.target.files?.[0];e.target.value='';
    if(item)await attach(async()=>{
      if(!item.size||item.size>32768)throw Error('Invalid result size.');
      return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await item.arrayBuffer()));
    },'Imported result');
  };
  $('ExampleRun').onclick=()=>attach(()=>practice.packet,'Saved example');
  $('Other').onclick=async()=>{
    if(await evaluate(practice.patch))focus('Title');
  };
  if(combined){
    $('Combined').hidden=false;
    set('Combined',combined.packet.data.kind==='qnx'?'View sensor patch on QNX':'View sensor patch on Mac');
    $('Combined').onclick=()=>replay(true);
    $('Only').onclick=clear;
    $('Mac').onclick=()=>attach(()=>combined.host,'Recorded Mac test');
    $('Qnx').onclick=()=>attach(()=>combined.packet,'Recorded rerun');
  }
  async function replay(scroll=false){
    if(!await evaluate(combined.patch))return;
    await attach(()=>combined.packet,'Recorded rerun');
    if(scroll&&patchState().receipt?.digest===combined.packet.digest)focus('Title');
  }
  const save=()=>download(new Blob([copyPatch],{type:'text/plain'}),'qnx-copies.patch');
  $('SaveCopies').onclick=()=>{if(copyPatch)save()};
  const count=manifest.projects.reduce((n,p)=>n+p.paths.length,0);
  set('CopyIntro',count+' exact copies of the original I²C library in '+manifest.projects.length+' public repositories. Select an example or check a local folder offline.');
  function showPlan(files,project,skipped=0,plan=planCopies(model,original,sourcePatch,files)){
    $('CopyState').className='';
    const {matches,unmatched}=plan;
    copyPatch=plan.patch;
    $('Paths').replaceChildren();
    $('CopyExports').hidden=!copyPatch;
    $('CopyPreview').open=false;
    set('CopyPatch',copyPatch);
    $('Link').hidden=!project;
    if(project)$('Link').href='https://github.com/'+project.repo+'/blob/'+project.commit+'/'+project.paths[0]+'#L280-L292';
    else $('Link').removeAttribute('href');
    const n=matches.reduce((total,m)=>total+m.fixes.length,0);
    set('CopyState',matches.length+' exact '+(matches.length===1?'copy':'copies')+' · '+n+' caller '+(n===1?'fix':'fixes')+
      (project?' · Reconstructed from '+project.commit.slice(0,7):' · Local folder')+
      (unmatched.length?' · '+unmatched.length+(unmatched.length===1?' different library file':' different library files'):'')+
      (skipped?' · '+skipped+(skipped===1?' skipped file':' skipped files'):'')+
      (project?.variants?' · This example includes only the library. Select the full project folder to check callers.':
        ' · No code ran'));
    $('FieldMatch').hidden=true;
    if(plan.variants?.length){
      $('FieldMatch').hidden=false;
      set('FieldMatch','View host results for '+new Set(plan.variants.map(row=>row.name)).size+' of 3 callers');
    }
    for(const row of matches){
      const line=make('div','');
      line.append(make('code',row.path),make('span',row.fixes.length?'Library and '+row.fixes.join(', '):'Library only · check your callers'));
      $('Paths').append(line);
    }
    for(const row of plan.withheld||[]){
      const line=make('div','');
      line.append(make('code',row.caller),make('span',row.reason+' · no caller fix'));
      $('Paths').append(line);
    }
    if(!matches.length)$('Paths').append(make('p',unmatched.length?'The library differs from the original, so Hub couldn’t create a patch.':
      'Hub couldn’t find rpi_i2c.c. Choose a folder that contains the QNX sample.'));
  }
  for(const [index,p] of manifest.projects.entries()){
    const option=make('option',p.repo);option.value=String(index);$('Project').append(option);
  }
  function display(index){
    ++folderTicket;
    const project=manifest.projects[index];
    $('Project').value=String(index);
    showPlan(copyExample(project,original),project);
  }
  $('Project').onchange=()=>display(Number($('Project').value));
  display(Math.max(0,manifest.projects.findIndex(p=>p.samples?.length)));
  $('FieldMatch').onclick=()=>focus('FieldTitle');
  $('PickFolder').onclick=()=>$('Folder').click();
  $('Folder').onchange=async e=>{
    const selected=Array.from(e.target.files||[]);e.target.value='';
    if(!selected.length)return;
    const ticket=++folderTicket;
    $('Project').selectedIndex=-1;
    $('FieldMatch').hidden=true;copyPatch='';$('Paths').replaceChildren();set('CopyPatch','');
    $('CopyExports').hidden=$('Link').hidden=true;$('Link').removeAttribute('href');
    $('CopyState').className='';set('CopyState','Checking local sample files…');
    try{
      const files=new Map();
      let skipped=0;
      if(selected.length>10000)throw Error('Folder limit.');
      for(const file of selected){
        if(ticket!==folderTicket)return;
        const path=(file.webkitRelativePath||'').split('/').slice(1).join('/');
        if(!copyPath(path)){skipped++;continue}
        if(files.size>=128||files.has(path))throw Error('File limit or duplicate path.');
        let text=null;
        if(file.size<=262144){
          const bytes=await file.arrayBuffer();
          try{text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes)}
          catch{/* Invalid text cannot match a sample. */}
        }
        if(text===null)skipped++;
        files.set(path,text);
      }
      if(ticket!==folderTicket)return;
      const plan=await planFieldCopies(model,original,sourcePatch,files,hash);
      if(ticket===folderTicket)showPlan(files,null,skipped,plan);
    }catch{
      if(ticket!==folderTicket)return;
      $('CopyState').className='error';set('CopyState','Hub couldn’t check this folder. Choose a readable folder with unique sample paths, up to 10,000 files and no more than 128 sample files.');
    }
  };
  return {reset,enable,replay};
}

// The downstream test has its own evidence. Changes here never qualify a QNX
// build or replace the result attached to the seven-program sample review.
async function mountField({model,original,packet,hash,$,set,make,focus}){
  let receipt,verified,attempt=0,stage='libraryOnly';
  const labels={original:'Original',libraryOnly:'Library fixes',checked:'Library and caller fixes'};
  const buttons=[...$('FieldStages').children];
  function render(){
    const {apps,repo,commit}=verified;
    $('FieldRows').replaceChildren();
    for(const b of buttons)b.setAttribute('aria-pressed',String(b.dataset.stage===stage));
    for(const app of apps){
      const row=make('tr',''),head=make('th',''),link=make('a',app.name);
      link.href='https://github.com/'+repo+'/blob/'+commit+'/'+app.caller+'#L'+app.line;
      link.target='_blank';link.rel='noreferrer';
      head.scope='row';head.append(link);
      const {cleanup,exit,next}=app[stage].failed;
      row.append(head,make('td',String(cleanup).replace('-','−')),make('td',String(exit),exit===1?'good':'bad'),
        make('td',next===73?'73':'Skipped'));
      $('FieldRows').append(row);
    }
    const n=apps.filter(a=>a[stage].failed.exit===1).length;
    set('FieldScore',n+' of '+apps.length+' callers reported the error');
    $('FieldSummary').className=n===apps.length?'complete':'';
    set('FieldStory',{
      original:'The library returned success and kept the lock. The test skipped the next read.',
      libraryOnly:'The library returned −4 and the test read 73. All 3 callers ignored the error and exited with code 0.',
      checked:'All 3 callers checked the result and exited with code 1. The test still read 73.'
    }[stage]);
    const next={original:'libraryOnly',libraryOnly:'checked',checked:'original'}[stage];
    set('FieldNext',{original:'View library fixes',libraryOnly:'View caller fixes',checked:'View original'}[stage]);
    $('FieldNext').onclick=()=>{stage=next;render()};
  }
  async function load(read,imported){
    const ticket=++attempt;
    $('FieldError').hidden=true;
    try{
      const candidate=await read();
      const value=await inspectField(candidate,model,original,hash);
      if(ticket!==attempt)return;
      verified=value;
      receipt=candidate;
      stage='libraryOnly';
      const {repo,commit,platform,apps,observations,cleanPassed,digest,patchSha256}=value;
      set('FieldHost',(imported?'Imported':'Recorded')+' host test · '+platform+' · Simulated I²C');
      set('FieldRepo',repo+' @ '+commit.slice(0,7));
      $('FieldRepo').href='https://github.com/'+repo+'/tree/'+commit;
      set('FieldIntro','These programs use the same I²C library in another repository. Compare the recorded host results after a failed close.');
      set('FieldControls',cleanPassed+' / '+observations/2+' clean closes returned exit code 0 across all 3 versions. These host results don’t count toward QNX coverage.');
      const rows=['Host · '+platform,'Revision '+commit,'Patch SHA-256 '+patchSha256,'Result SHA-256 '+digest,
        '','Input hashes',...Object.entries(candidate.data.inputs).map(([path,sha])=>sha+'  '+path),
        '','Raw rows · APP id calls error cleanup return cached lock next retry last exit'];
      for(const key of fieldStages){
        rows.push('',labels[key]);
        for(const app of apps){
          const {clean,failed}=app[key];
          rows.push(app.name,'  Clean   '+clean.raw,'  Failed  '+failed.raw);
        }
      }
      set('FieldRaw',rows.join('\n'));
      $('FieldReset').hidden=!imported;
      $('FieldDetails').open=false;
      render();
      $('FieldBody').hidden=false;
    }catch{
      if(ticket!==attempt)return;
      set('FieldError','Hub couldn’t verify this host result. Choose an unchanged JSON file from the field test (32 KiB or smaller).'+
        (receipt?' Hub is still showing the previous result.':''));
      $('FieldError').hidden=false;
      if(!receipt)set('FieldIntro','No verified host result is available.');
    }
  }
  for(const button of buttons)button.onclick=()=>{stage=button.dataset.stage;render()};
  $('FieldScan').onclick=()=>focus('CopyTitle');
  $('FieldSave').onclick=()=>download(new Blob([JSON.stringify(receipt,null,2)+'\n'],{type:'application/json'}),'QNX-Field-Host.json');
  $('FieldOpen').onclick=()=>$('FieldFile').click();
  $('FieldFile').onchange=e=>{
    const item=e.target.files?.[0];e.target.value='';
    if(item)return load(async()=>{
      if(!item.size||item.size>32768)throw Error('Invalid host result size.');
      return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await item.arrayBuffer()));
    },true);
  };
  $('FieldReset').onclick=()=>load(()=>packet,false);
  await load(()=>packet,false);
}

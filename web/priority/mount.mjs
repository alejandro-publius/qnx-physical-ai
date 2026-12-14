export function mount(root,api,report,matrix,script,cSource,recording){
  const $=id=>root.querySelector('#'+id);
  const show=(id,x)=>{$(id).textContent=x};
  const fmt=n=>Number(n).toLocaleString('en-US');
  let index=1,rule=0,step=15,custom=null;
  function paint(){
    const [base,w,originalStop]=report.samples[index];
    const p=custom||base;
    const trace=api.replay(api.config(p),w);
    const row=trace[step-1],s=row.s;
    const stop=custom?(trace.find(t=>t.result&&t.result.raw!==t.result.expected)?.step||originalStop):originalStop;
    for(let i=0;i<5;i++)$('request'+(i+1)).setAttribute('aria-pressed',String(p[i]==='2'));
    const {item,result:v,e,id}=row;
    const [,key,field,current]=report.policies[rule];
    const trueStep=trace.find(t=>t.result?.expected).step;
    const record=matrix.find(r=>r.prio===p);
    const urgent=p.split('').flatMap((u,j)=>u==='2'?['R'+(j+1)]:[]);
    show('pri',urgent.length?'Higher priority · '+urgent.join(', '):'One priority · FIFO');
    const op={O:'Open',C:'Close',D:'Receive',K:'Check'}[e];
    show('stepName','Step '+step+' of 20 · '+op+' R'+id);
    const title=v?(v[key]?(v.expected?'Valid alert':'False alert'):(v.expected?'Missed alert':'Correctly quiet')):op+' request '+id;
    show('decision',title);
    $('decision').className=v&&v[key]!==v.expected?'text-destructive':'';
    let description='';
    if(v){
      description='R'+id+' carries tag '+item[field]+'. '+(s.open?'R'+s.i+' is open with tag '+current(s)+'.':'No request is open.');
      if(s.open&&id!==s.i)description+=v[key]?' The tags match but the requests differ.':' The old pulse is ignored.';
      if(v.expected)description+=' This pulse belongs to the open request.';
    }else if(e==='O'){
      description='R'+id+' gets tag '+item[field]+'. '+(item[field]!==item.raw?'Tag '+item.raw+' is still reserved.':s.x?'The observer still holds R'+s.x.id+'.':'R'+id+' joins the queue.');
    }else if(e==='D'){
      description='The observer holds R'+id+' with tag '+item[field]+'. '+(rule===1?'The sender can reuse it now.':rule===2?'Its tag stays reserved until the check.':'The sender cycles through tags 0 to 3.');
    }else{
      const waiting=s.q.map(x=>'R'+x.id);
      description='R'+id+' closes. '+(waiting.length?'Next in the queue · '+waiting.join(' then ')+'.':'The queue is empty.')+(s.x?' The observer still holds R'+s.x.id+'.':'');
    }
    show('detail',description);
    let graph='<span class="text-muted text-small">R · tag</span><div class="lane text-small text-muted">';
    for(const x of [1,5,10,15,20])graph+='<span class="number pos'+x+'">'+x+'</span>';
    graph+='</div>';
    const descriptions=[];
    for(let r=1;r<=5;r++){
      const find=action=>trace.find(t=>t.id===r&&t.e===action);
      const o=find('O'),d=find('D').step,k=find('K').step;
      const tag=o.item[field];
      descriptions.push('R'+r+' tag '+tag+', sent '+o.step+', received '+d+', checked '+k);
      graph+='<span class="'+(r===id?'focusrow':'text-muted')+'">R'+r+' · '+tag+'</span>';
      const band=(kind,a,b)=>'<span class="'+kind+(a>step?' future':'')+' pos'+a+' end'+b+'"></span>';
      graph+='<div class="lane"><span class="rail"></span>'+band('waiting',o.step,d)+band('holding',d,k)
            +'<span class="pointer pos'+step+'"></span>'
            +'<span class="'+(step===k?'pin':k>step?'mark future':'mark')+' pos'+k+'"></span></div>';
    }
    $('tracks').innerHTML=graph;
    $('tracks').setAttribute('aria-label','Step '+step+' of 20. '+descriptions.join('. '));
    $('back').disabled=step===1;
    $('forward').disabled=step===20;
    $('step').value=String(step);
    $('step').setAttribute('aria-valuetext','Step '+step+', '+op+' request '+id);
    $('policy').value=String(rule);
    $('sample').value=String(custom?4:index);
    show('apply',rule===2?'Undo fix':'Apply fix');
    show('focus','Step '+stop);
    $('focus').disabled=step===stop;
    $('valid').disabled=step===trueStep;
    $('valid').onclick=()=>{step=trueStep;paint()};
    $('focus').onclick=()=>{step=stop;paint()};
    $('decision').parentElement.parentElement.dataset.result=v?(v[key]===v.expected?'ok':'wrong'):'other';
    const highlighted=report.policies[rule][0];
    const captured=recording.split('\n').find(line=>line.startsWith('P '+p+' '+highlighted+' '));
    show('raw',captured);
    show('profile',p.split('').join(' '));
    show('profileErrors',fmt(record.extra[rule]));
    show('profileNeed',fmt(record.need));
    show('score',fmt(record.bad[rule])+' of '+fmt(record.paths)+' orders fail at these priorities. '+fmt(record.need-record.miss[rule])+' of '+fmt(record.need)+' required alerts kept.');
  }
  $('back').onclick=()=>{step=Math.max(1,step-1);paint()};
  $('forward').onclick=()=>{step=Math.min(20,step+1);paint()};
  $('step').oninput=()=>{step=+$('step').value;paint()};
  $('policy').onchange=()=>{rule=+$('policy').value;paint()};
  $('sample').onchange=()=>{index=+$('sample').value;custom=null;step=report.samples[index][2];paint()};
  for(let i=0;i<5;i++)$('request'+(i+1)).onclick=()=>{
    const bits=(custom||report.samples[index][0]).split('');
    bits[i]=bits[i]==='2'?'1':'2';custom=bits.join('');paint();
  };
  $('resetPriorities').onclick=()=>{custom=null;paint()};
  $('apply').onclick=()=>{rule=rule===2?0:2;paint()};
  function save(filename,data){
    try{
      const url=URL.createObjectURL(new Blob([data],{type:'text/plain;charset=utf-8'}));
      const a=document.createElement('a');
      a.href=url;a.download=filename;root.appendChild(a);a.click();a.remove();
      setTimeout(()=>URL.revokeObjectURL(url),10000);
    }catch{
      show('checked','Saving is unavailable in this viewer. Open the source and reproduction guide below.');
    }
  }
  $('receipt').onclick=()=>save('host-all.txt',recording);
  $('js').onclick=()=>save('hub-priority.mjs',script);
  $('cpp').onclick=()=>save('hub-pulse.c',cSource);
  let attempt=0;
  $('capture').onchange=async()=>{
    const token=++attempt;
    const file=$('capture').files[0];
    if(!file){show('checked','Choose a text return to compare.');return}
    try{
      if(file.size>32768)throw Error('File exceeds 32 KiB.');
      const raw=await file.text();
      if(token!==attempt)return;
      const r=report.verify(raw,matrix);
      $('checked').className='text-small';
      show('checked','Matched '+r.checks+' checks'+(r.summaries?' and '+r.summaries+' summaries':'')+'. '+r.reported+' is self-reported. Origin unverified.');
    }catch(error){
      if(token!==attempt)return;
      $('checked').className='text-small text-destructive';
      show('checked','Return rejected. '+error.message);
    }
  };
  paint();
}

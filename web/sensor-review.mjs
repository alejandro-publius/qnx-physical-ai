function startComparison({model,capture,patchHash,serial,archive}){
  const $=id=>document.getElementById(id);
  const el=(tag,value='',cls='')=>{
    const node=document.createElement(tag);
    node.className=cls;node.textContent=value;
    return node;
  };
  const row=(...cells)=>{
    const line=el('div','','row');
    line.append(...cells.map(t=>el('span',t)));
    return line;
  };
  const fail=err=>{
    $('error').hidden=false;
    $('error').textContent='This review could not be verified. '+err.message;
    $('results').hidden=$('finish').hidden=true;
  };
  try{
    const request=JSON.parse(atob(document.querySelector('meta[name="hub-request"]').content));
    const run=engine(model.clients),input=inspectRequest(model,run,patchHash,request);
    $('reviewID').textContent='Review '+request.id.slice(0,8);
    const initial=names.map(n=>describe(run(n,input)));
    $('requestSummary').textContent='Sender’s case reproduced · '+input[0]+(input[0]===1?' reading':' readings')+' · Hub exit '+initial[2].exit;
    $('requestText').textContent='All three local results match the sender’s case and source identifiers.';
    $('requestRows').replaceChildren(row('Program','Readings printed','Exit code'),
      ...initial.map((v,i)=>row(labels[i],String(v.printed),String(v.exit))));
    $('provenance').textContent='Request '+request.id+'\nSample '+model.base+'\nPatch SHA-256 '+patchHash+
      '\nQNX serial SHA-256 '+serial+'\n'+names.map(n=>n+' source '+model.clients[n].source).join('\n');
    const options=[['T','Temperature bit'],['H','Humidity bit'],['W','Write error'],['R','Read error']];
    const short={T:'Temp',H:'Humid',W:'Write',R:'Read','.':'OK'};
    const addOption=(select,value,title)=>{const o=el('option',title);o.value=value;select.append(o)};
    const selectors=['T','R',''].map((value,i)=>{
      const label=el('label','Reading '+(i+1));
      const select=el('select');select.id='fault'+(i+1);
      if(i===2)addOption(select,'','Pick a fault…');
      for(const [key,text] of options)addOption(select,key,text);
      select.value=value;
      select.onchange=refresh;
      label.append(select);$('controls').append(label);return select;
    });
    for(const choice of reviewChoices)addOption($('assessment'),choice,choice);
    let selected=null;
    function scenario(item,i){
      const block=el('div','','case'),line=el('div','','line'),track=el('div','','track');
      const actual=describe(run('bounded',item.input));
      line.append(el('strong',i?'Good third reading':'Third consecutive fault'),
        el('span','Exit '+actual.exit+' · '+actual.printed+' printed · '+actual.cleanups+' cleanup'));
      [...item.pattern].forEach((fault,k)=>{
        const skip=k>=actual.attempts;
        const label=skip?'Skip':fault==='.'?'OK':short[fault];
        const cell=el('div','',skip?'cell skip':fault==='.'?'cell good':'cell bad');
        const reason=options.find(v=>v[0]===fault)?.[1]||'Good reading';
        cell.title='Reading '+(k+1)+' · '+reason+(skip?' · skipped':'');
        cell.setAttribute('aria-label',cell.title);
        cell.append(el('small','0'+(k+1)),el('span',label));track.append(cell);
      });
      block.append(line,track);
      return block;
    }
    function refresh(){
      selected=null;$('saved').textContent='';$('error').hidden=true;
      $('assessment').selectedIndex=0;
      $('results').hidden=$('finish').hidden=true;
      const faults=selectors.map(s=>s.value).join('');
      if(faults.length!==3)return;
      try{
        const pair=comparePair(model,run,capture,faults);
        compareGuest(pair,archive);
        const label=v=>'Exit '+v.exit+' · '+v.printed+' printed';
        $('programs').replaceChildren(row('Program','Third fault','Good third'),
          ...names.map((name,i)=>row(labels[i],...pair.map(v=>label(describe(run(name,v.input)))))));
        $('cases').replaceChildren(...pair.map(scenario));
        $('agreement').textContent='6 of 6 match the QNX 8 recording';
        $('message').textContent='The repair stopped at reading 3. With one good reading in its place, the next two failures stayed below the limit and reading 6 was printed.';
        $('results').hidden=$('finish').hidden=false;
        selected={faults,pair};
      }catch(err){fail(err)}
    }
    $('save').onclick=()=>{
      if(!selected)return;
      try{
        const report=pairReport(request,serial,selected.faults,selected.pair,$('assessment').value);
        inspectPair(model,run,capture,patchHash,request,serial,report);
        const file=new Blob([JSON.stringify(report,null,2)+'\n'],{type:'application/json'});
        const a=el('a');a.download='comparison.json';a.href=URL.createObjectURL(file);
        document.body.append(a);a.click();a.remove();window.setTimeout(()=>URL.revokeObjectURL(a.href),30000);
        $('saved').textContent='Comparison prepared locally. The sender can open the JSON in QNX Hub.';
      }catch(err){fail(err)}
    };
    $('task').hidden=false;
  }catch(err){fail(err)}
}

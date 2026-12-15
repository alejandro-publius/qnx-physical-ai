export function mountQueue({boots,source,code,gate},kit){
  const $=name=>document.getElementById('q-'+name);
  const tag=(name,value='',cls='')=>{const n=document.createElement(name);n.textContent=value;n.className=cls;return n};
  const words=(n,s)=>n+' '+s+(n===1?'':'s');
  const fmt=k=>String(k).padStart(3,'0');
  const caption=['The client stopped after the error. One request never reached the queue. The other queued a job without a reply.',
    'Both retries succeeded. When the service stopped after queuing the order, the retry added a second job.',
    'The client retried with a new ID, so the queue treated the retry as a new order.',
    'The client retried with the original ID. The queue accepted the missing order and ignored the duplicate. Both clients received a reply.',
    'The queue lost its history when the service stopped. It accepted a duplicate even though the client reused the ID.'];
  let policy=1,focus=1,path='ACC',boot=boots[0];
  const row=(p,s)=>boot.rows.find(v=>v.policy===p&&v.path===s);
  const kind=v=>v.queued>1?'double':!v.queued?'none':v.ack?'safe':'pending';
  const keyText=r=>'Order #'+fmt(r.key);
  const display=s=>s.replace(/C+$/,'✓');
  function scene(s,head){
    const r=row(policy,s),view=tag('div','','q-scene');
    view.append(tag('h3',head),tag('div','Write returns −3','q-errno'));
    const print=tag('div','','q-print');
    print.setAttribute('aria-hidden','true');
    const ids=r.attempts.filter((_,i)=>r.tries[i]!=='B').map(a=>a[0]);
    for(let i=0;i<r.queued;i++){
      const slip=tag('div','','q-slip');
      slip.append(tag('em','ORDER'),tag('strong','#'+fmt(ids[i])),tag('i'));
      print.append(slip);
    }
    if(!r.queued)print.append(tag('span','Empty queue','q-blank'));
    view.append(print,tag('div',words(r.queued,'ticket')+' queued','q-count'+(r.queued===1?'':' bad')),
      tag('small',!r.ack?'No retry · no reply':r.ignored?'Repeat ignored':'Retry added a job'));
    return view;
  }
  function paint(){
    $('title').textContent=['Stopping on error can lose an order','A retry queued the same order twice','A new ID allowed a duplicate order','Checking the ID prevented a duplicate','Clearing the history allowed a duplicate'][policy];
    $('tag').textContent=keyText(boot)+' · '+policies[policy];
    $('scenes').replaceChildren(scene('BCC','Exit before queueing'),scene('ACC','Exit after queueing'));
    $('outcome').textContent=caption[policy];
    $('cmd').textContent='node check.mjs --id '+boot.key;
    document.querySelectorAll('#queue [data-policy]').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.policy===policy)));
    const st=queueStats(boot.rows,policy);
    $('stat').textContent=st.dupes+' of 15 sequences produced duplicates.';
    $('extra').textContent=st.confirmed+' of 7 recoverable sequences confirmed one job.';
    $('hashes').textContent=boot.builds.join('\n')+'\n\nGuest log SHA-256\n'+boot.digest+'\n\nPortable kit SHA-256 over source list\n'+source;
    details();
  }
  function details(){
    const r=row(focus,path);
    for(const b of $('tables').querySelectorAll('button')){
      const active=b.dataset.path===path&&Number(b.dataset.mode)===focus;
      b.setAttribute('aria-pressed',String(active));
    }
    $('focus').textContent=policies[focus]+'  /  '+display(path);
    $('tally').textContent=words(r.queued,'job')+' · '+(r.ack?'reply received':'no reply');
    $('events').replaceChildren(...r.attempts.map(([id,raw,app,cleanup],i)=>{
      const li=tag('li'),when=r.tries[i];
      li.append(tag('small','Attempt '+(i+1)+' · #'+fmt(id)),
        tag('b',when==='B'?'Exit before queueing':when==='A'?'Exit after queueing':'Service replies'),
        tag('code','devctl '+raw+' · write '+app+' · cleanup '+cleanup));
      return li;
    }));
    const outcome=r.ack?'The client saw success.':'The client got no reply and cannot tell how many jobs made it through.';
    $('verdict').textContent=outcome+' The queue counted '+words(r.counts[0],'arrival')+', ignored '+r.ignored+' and kept '+words(r.queued,'job')+'. A distinct control order raised the total to '+r.counts[4]+'.';
    $('line').textContent='QNX 8.0.0 x86_64   ·   '+boot.token+'\n'+r.line+'\n\nSource and schedule SHA-256\n'+boot.id;
  }
  function tables(){
    $('tables').replaceChildren();
    for(const [group,heading] of [[schedules.slice(0,7),'Reply available within three attempts'],[schedules.slice(7),'No reply in three attempts']]){
      const box=tag('div','','q-table'),head=tag('div','','q-mrow');
      box.style.setProperty('--n',group.length);
      box.append(tag('h3',heading));head.append(tag('span','Jobs queued'));
      for(const s of group)head.append(tag('code',display(s)));
      box.append(head);
      policies.forEach((name,p)=>{
        const line=tag('div','','q-mrow');line.append(tag('span',name));
        for(const s of group){
          const r=row(p,s),b=tag('button',r.queued,kind(r));
          b.dataset.mode=p;b.dataset.path=s;
          b.title=name+' · '+display(s)+' · '+words(r.queued,'job')+(r.ack?', reply received':', no reply');
          b.setAttribute('aria-label',b.title);
          b.onclick=()=>{focus=p;path=s;details()};
          line.append(b);
        }
        box.append(line);
      });
      $('tables').append(box);
    }
  }
  document.querySelectorAll('#queue [data-policy]').forEach(b=>b.onclick=()=>{
    policy=focus=Number(b.dataset.policy);path=policy===0?'BCC':'ACC';paint();
  });
  $('boot').onchange=()=>{boot=boots[Number($('boot').value)];tables();paint()};
  $('smallest').onclick=()=>{
    const shortest=boot.rows.filter(r=>r.queued>1).sort((a,b)=>a.attempts.length-b.attempts.length||a.policy-b.policy||schedules.indexOf(a.path)-schedules.indexOf(b.path))[0];
    focus=shortest.policy;path=shortest.path;details();
    $('tables').querySelector('[aria-pressed=true]').focus({preventScroll:true});
  };
  for(const [from,to] of [['explore','lab'],['run','share']])$(from).onclick=()=>{
    $(to).setAttribute('tabindex','-1');$(to).focus({preventScroll:true});$(to).scrollIntoView({block:'start'});
  };
  $('save').onclick=()=>download(new Blob([boot.raw],{type:'text/plain'}),'QNX-Queue-'+boot.key+'.txt');
  $('download').onclick=()=>download(new Blob([kit()],{type:'application/zip'}),'QNX-Queue-Kit.zip');
  $('import').onclick=()=>$('file').click();
  $('file').onchange=async()=>{
    const file=$('file').files[0];$('file').value='';if(!file)return;
    const panel=$('feedback');panel.replaceChildren();panel.dataset.bad='false';
    try{
      if(file.size>131072)throw Error('Select a report or log up to 128 KiB.');
      const text=await file.text();
      if(text.trimStart().startsWith('{')){
        const parsed=JSON.parse(text);
        if(parsed.schema==='hub-queue-gate/1'){
          const {known,failing,dupes,first}=reviewGate(parsed,gate,schedules);
          panel.dataset.bad=String(failing>0);
          panel.append(tag('b',failing?failing.toLocaleString('en-US')+' of 3,600 host cases failed':'All 3,600 host cases passed'),
            tag('p',first?first.reason+' at ID '+first.key+' · '+display(first.path)+' · '+words(first.queued,'job')+' queued.':'One job confirmed whenever a reply was available.'),
            tag('p',(known?'Bundled header.':'Changed header. No matching QNX recording.')+' Host report only · '+parsed.candidate.slice(0,12)+' · sender unverified.'));
          if(first){
            const compare=tag('button','View recorded QNX control');
            compare.onclick=()=>{focus=3;path=first.path;details();$('explore').click()};
            panel.append(compare);
          }
          return;
        }
        const obj=validateQueueReturn(parsed,source);
        const counts=obj.results.map(g=>g.samples.reduce((sum,r)=>sum+(r[5]>1?r[1]:0),0));
        panel.append(tag('b','Host results match · '+(obj.platform==='darwin'?'macOS':'Linux')),
          tag('p',counts[0].toLocaleString('en-US')+' → '+counts[1]+' duplicate cases per 3,600. Order #'+fmt(obj.key)+' is included. Portable C only. Sender unverified.'));
      }else{
        const base=boots.find(b=>text.includes(' '+b.id));
        if(!base)throw Error('Unrecognized QNX queue plan.');
        const result=checkQueueLog(text,base.plan);
        panel.append(tag('b','75 QNX cases match · order #'+fmt(result.key)),tag('p',
          (boots.some(b=>b.token===result.token)?'Included boot ID.':'Different boot ID.')+' Same expected outcomes. Origin unverified.'));
      }
    }catch(e){panel.dataset.bad='true';panel.textContent='Could not verify the file. '+(e instanceof SyntaxError?'Invalid JSON.':e.message)}
  };
  $('code').textContent=code;tables();paint();
}

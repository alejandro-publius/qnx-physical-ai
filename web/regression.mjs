function mountRegression(lcd,checkout,examples,lcdKit,sampleKit){
  const $=k=>document.getElementById('rg'+k);
  const set=(k,s)=>{$(k).textContent=s};
  const el=(tag,s='',cls='')=>{const n=document.createElement(tag);n.textContent=s;n.className=cls;return n};
  const btn=(label,fn,cls='')=>{const b=el('button',label,cls);b.type='button';b.onclick=fn;return b};
  const fmt=n=>n.toLocaleString('en-US'),short=s=>s.slice(0,12);
  const sha=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),
    n=>n.toString(16).padStart(2,'0')).join('');
  const note=(s,bad=false)=>{set('Notice',s);$('Notice').dataset.error=String(bad)};
  const save=(body,name,mime='text/plain')=>download(new Blob([body],{type:mime}),name);
  const filePacket=async(blob,gz)=>{
    if(!blob.size||blob.size>2400000)throw Error('Select a report up to 2.4 MB.');
    if(!gz)return JSON.parse(await blob.text());
    const pieces=[],reader=blob.stream().pipeThrough(new DecompressionStream('gzip')).getReader();
    let size=0;
    for(;;){
      const {value,done}=await reader.read();
      if(done)break;
      if((size+=value.byteLength)>2400000){await reader.cancel();throw Error('Select a report up to 2.4 MB after decompression.')}
      pieces.push(value);
    }
    return JSON.parse(await new Blob(pieces).text());
  };
  let turn=0,suite=false,lens=null,position=4,picked=null,focus=3,rev=[],sourceNote='';
  const hashes={};
  function archived(name){
    if(!hashes[name])hashes[name]=(async()=>{
      const range=lcd.reports[name];
      const packet=await filePacket(new Blob([lcdKit.subarray(...range)]),name.endsWith('.gz'));
      const key=name.split('.')[0];
      const record=await inspectReceipt(packet,lcd,sha,lcd.sources[lcd.boots[key]||key]);
      return {packet,...record};
    })();
    return hashes[name];
  }
  const goto=(n,end=0)=>{
    position=Math.max(0,Math.min(7794,n));$('End').checked=!!end;
    $('Raw').hidden=true;$('Rows').setAttribute('aria-expanded','false');
    draw();
  };
  const find=(record,at,end)=>record?.rows.find(r=>r.at===at&&r.end===end);
  function draw(){
    const {scan,guest,prior,after,example}=lens;
    const block=example==='miss';
    const summary=scan||guest;
    const end=Number($('End').checked);
    const at=position;
    const dec=at?explainPosition(at):null;
    const available=[guest,prior,scan].find(r=>find(r,at,end));
    const row=find(available,at,end);
    const other=find(after,at,end);
    picked=available;
    $('At').value=String(at);
    $('At').min='0';
    $('At').disabled=!scan?.all;
    $('End').disabled=!find(guest,at,1-end)&&!find(prior,at,1-end)&&!find(scan,at,1-end);
    $('Story').hidden=!block;
    $('Example').parentElement.hidden=!example;
    if(example)$('Example').value=example;
    set('Title',block?'8 checks missed a write failure':example==='guard'?'The fixed client stops at the first error':
      example==='changed'?'First incorrect byte at write 115':example==='cleanup'?'Cleanup checks missed every write failure':
      fmt(summary.passed)+' of '+fmt(summary.rows.length)+' checks passed.');
    set('Lead',block?'The QNX test at write 194 passed. A host scan of all 7,794 writes found an unchecked transfer in every LCD instruction.':
      summary.first?summary.first.why:'All observed cases match the expected write sequence and cleanup behavior.');
    if(block){
      $('Story').replaceChildren(...[
        ['01  /  Original check','Write 194',prior,'No failure detected'],
        ['02  /  Retest','Write 4',guest,'Failure reproduced'],
        ['03  /  Repair','Same cases',after,'Three cases fixed']
      ].map(([tag,title,r,caption],i)=>{
        const b=btn('',()=>{goto(i?4:194);if(i===2)$('Pair').scrollIntoView({block:'start'})});
        b.append(el('span',tag),el('strong',title),el('b',r.passed+'/8',r.first?'rg-bad':'rg-good'),el('small',caption+' · QNX 8'));
        b.setAttribute('aria-pressed',String(i<2&&at===(i?4:194)));return b;
      }));
    }
    set('Origin',summary.kind==='host'?'Host · '+summary.host:'QNX 8 · '+guest.job.cpu+' vCPU');
    set('Count',fmt(summary.passed)+' / '+fmt(summary.rows.length)+' passed');
    set('Headline',scan?.all?fmt(scan.positions)+' failing write positions':fmt(summary.rows.length-summary.passed)+' failed cases');
    set('Explanation',block?'The fourth transfer sends the low four bits. The client ignores its return value.':
      scan?.all?'Each position is checked with and without a second error at cleanup.':'The selected result covers only the cases listed below.');
    $('Diagram').hidden=!scan?.all;
    if(scan?.all){
      $('Steps').replaceChildren(...scan.byStep.map((n,i)=>{
        const b=btn('',()=>goto(Math.max(0,Math.floor((at-1)/6))*6+i+1,end),n?'rg-hot':'');
        b.append(el('small',['Data','E ↑','E ↓'][i%3]),el('strong',fmt(n)),el('span','Slot '+(i+1)));
        b.setAttribute('aria-label','Transfer '+(i+1)+', '+fmt(n)+' failing positions');
        b.setAttribute('aria-pressed',String(dec?.step===i));
        return b;
      }));
      set('StepNote','Failing positions by transfer slot · 1,299 instructions');
    }
    const jumps=scan?.all?[0,...new Set([scan.focus,4,194,7794].filter(n=>n&&n<=7794))]:
      [...new Set(summary.rows.map(r=>r.at))];
    $('Jumps').replaceChildren(...jumps.map(n=>{
      const b=btn(n?fmt(n):'Control',()=>goto(n,find(guest,n,end)||find(scan,n,end)?end:0));
      b.setAttribute('aria-pressed',String(n===at));return b;
    }));
    set('Case',caseName(at,end));
    set('Kind',available?.kind==='guest'?'QNX 8 · '+available.job.cpu+' vCPU':available?'Host only':'No result');
    set('Scope',dec?dec.instruction+' · '+dec.part+' half · '+dec.action+' · '+dec.byte:'No transfer fault');
    $('Rows').disabled=!row;
    $('Metrics').replaceChildren();
    if(row){
      const items=[
        ['Attempts',row.row.calls,other?.row.calls],
        ['Later writes',at?Math.max(0,row.row.calls-at):0,other&&at?Math.max(0,other.row.calls-at):0],
        ['Cleanups',row.row.cleanupCount,other?.row.cleanupCount],['Exit code',row.row.exit,other?.row.exit]
      ];
      const top=el('div');
      top.append(el('span','Observation'),el('span',other?'Before':'Measured'),el('span',other?'After':'Expected'));
      $('Metrics').append(top);
      const expected=[row.expected.calls,0,row.expected.cleanupCount,row.expected.exit];
      items.forEach(([k,v,r],i)=>{
        const line=el('div');
        line.append(el('span',k),el('b',fmt(v),v!==expected[i]?'rg-bad':''),el('b',fmt(other?r:expected[i])));
        $('Metrics').append(line);
      });
      $('Metrics').append(el('p',row.why||'Matches the expected behavior.',row.why?'rg-bad':'rg-good'));
      set('Legend',available.kind==='guest'?'Guest observation, including four control clients.':'Host observation from a simulated I²C bus.');
      set('Log',[available.source,...(row.block||[row.raw]),...(other?['',after.source,...other.block]:[])].join('\n'));
    }
    $('Pair').hidden=!guest;
    if(guest){
      const diff=after?compareGuests(guest,after):null;
      $('Swap').hidden=!!example||!after;
      set('PairTitle',after?'Compare 8 QNX test cases':'8 QNX test cases');
      set('PairMeta','QNX 8.0.0 · x86_64 · '+guest.job.cpu+' vCPU');
      set('PairLead',after?'Both revisions ran with the same failure positions. Select a case to compare the counters.':
        'Select a case to inspect the measured counters.');
      $('GuestCases').replaceChildren(...guest.rows.map((r,i)=>{
        const desc=diff?diff[i].change:(r.why?'failed':'passed');
        const b=btn('',()=>{goto(r.at,r.end);$('Case').scrollIntoView({block:'center'})});
        b.append(el('span',caseName(r.at,r.end)),el('b',desc,(diff?diff[i].after.why:r.why)?'rg-bad':'rg-good'));
        b.setAttribute('aria-pressed',String(at===r.at&&end===r.end));return b;
      }));
      $('Code').hidden=!block;
      set('Old','−  if (!display_error) (void)smbus_write_byte_data(BUS, I2C_ADDR, 0, bits_low);');
      set('New','+  send_lcd(bits_low);');
      set('PairSummary',diff?diff.filter(r=>r.change==='fixed').length+' fixed · '+diff.filter(r=>r.change==='regressed').length+' regressed · '+short(guest.source)+' → '+short(after.source):
        guest.passed+'/8 passed · '+short(guest.source));
    }
  }

  function printSuite(){
    const a=rev[0],b=rev.at(-1),pair=rev.length===2,diff=changes(a,b);
    const label=pair?diff.filter(r=>r.verdict==='Fixed').length+' fixed · '+diff.filter(r=>r.verdict==='Regressed').length+' regressed':'Single checkout';
    $('Reverse').hidden=!pair;
    set('SuiteTitle',pair?a.passed+' → '+b.passed+' of 7 samples passed':b.passed+' of 7 samples passed');
    set('SuiteLead',sourceNote+' '+label+'. Select a sample to compare successful and failed closes.');
    set('SuitePlatform',(b.guest?'Recorded QNX guest':'Host · '+b.label)+' · 14 cases per revision');
    set('Coverage',b.known+'/7 match archived QNX inputs');
    set('SuiteSource',pair?short(a.source)+' → '+short(b.source):short(b.source));
    $('SuiteRows').replaceChildren(...diff.map((d,i)=>{
      const b=btn('',()=>{focus=i;printSuite();$('SuiteRows').children[i].focus({preventScroll:true})},'rg-tablerow');
      b.setAttribute('aria-pressed',String(focus===i));
      const badge=r=>el('b',r.pass?'Pass':'Fail',r.pass?'rg-good':'rg-bad');
      const ref=d.after.ref;
      b.append(el('span',d.name),pair?badge(d.before):el('b','—'),badge(d.after),el('span',pair?d.verdict:'—'),
        el('span',ref?(d.after.agreement?'Match · build '+ref.bin:'Different outcome'):'No matching build',ref&&!d.after.agreement?'rg-bad':''));
      return b;
    }));
    const d=diff[focus],detail=$('Detail');
    detail.replaceChildren(el('h3',d.name+' · '+(pair?(d.changed?'Inputs changed':'Same inputs'):'Selected input')));
    for(const [name,r] of pair?[['Before',d.before],['After',d.after]]:[['Result',d.after]]){
      const [clean,failed]=r.results;
      detail.append(el('p',name+' · Clean exit '+clean.exit+' · Failed close returned '+failed.cleanup+' · App exit '+failed.exit+
        ' · Mutex '+(failed.lock?'busy':'free')+' · Follow-up '+(failed.next?'read '+failed.next:'skipped')));
      const issues=r.results.flatMap(x=>x.issues);
      if(issues.length)detail.append(el('b',issues.join(' · '),'rg-bad'));
      const details=el('details');
      details.append(el('summary','Inspect '+name.toLowerCase()+' inputs and observations'),
        el('pre',[...modelPaths(r,focus),...r.results.map(x=>x.raw),...(r.ref?['Archived QNX build '+r.ref.bin+' · '+r.ref.binary,...r.ref.rows]:['No archived QNX build.'])].join('\n')));
      detail.append(details);
    }
    if(d.after.id===2)detail.append(Object.assign(el('a','Test earlier write failures'),{href:'#regression'}));
    if(!d.after.ref)detail.append(el('p',b.guest?'New guest input. Verify the record against your local checkout.':'Run this checkout on QNX to establish target behavior.'));
  }
  const modelPaths=(app,i)=>checkout.apps[i].deps.map((j,k)=>app.parts[k]+'  '+checkout.paths[j]);
  function saveNote(){
    const info=[ 'QNX Hub · '+(lens.example?'Controlled LCD example':'Imported LCD test'),$('Title').textContent,$('Lead').textContent,$('Case').textContent,$('Kind').textContent,
      Array.from($('Metrics').children,line=>line.children.length?Array.from(line.children,v=>v.textContent).join('  '):line.textContent).join('\n'),$('Log').textContent,lens.guest?'Guest comparison · '+$('PairSummary').textContent:'Host simulation only.'];
    save(info.join('\n\n')+'\n','LCD-review-'+position+'.txt');
  }
  $('SuiteNote').onclick=()=>save(reviewText(checkout,rev),'QNX-Hub-Review.md','text/markdown');
  $('Reverse').onclick=()=>{rev.reverse();sourceNote='Reversed order.';printSuite()};
  $('Note').onclick=$('ReviewNote').onclick=saveNote;
  $('Save').onclick=()=>save(JSON.stringify(picked.packet)+'\n','Hub-'+picked.kind+'-'+short(picked.source)+'.json','application/json');
  $('Rows').onclick=()=>{const raw=$('Raw');raw.hidden=!raw.hidden;$('Rows').setAttribute('aria-expanded',String(!raw.hidden));if(!raw.hidden)raw.scrollIntoView({block:'start'})};
  $('Close').onclick=()=>{$('Raw').hidden=true;$('Rows').setAttribute('aria-expanded','false');$('Rows').focus()};
  $('At').onchange=()=>goto(Math.round(+$('At').value)||0,+$('End').checked);
  $('At').onkeydown=e=>{if(e.key==='Enter')$('At').onchange()};
  $('End').onchange=()=>goto(position,+$('End').checked);
  $('Kit').onclick=()=>save(suite?sampleKit():lcdKit,suite?'QNX-Seven-Samples.zip':'QNX-LCD-Regression.zip','application/zip');
  $('Open').onclick=()=>$('Files').click();
  async function load(files){
    const ticket=++turn,kind=suite;
    note('Checking source hashes and test results…');
    try {
      let next;
      if(files){
        if(files.length>2)throw Error('Select one or two reports.');
        const packets=await Promise.all(files.map(f=>filePacket(f,f.name.endsWith('.gz'))));
        if(kind){
          next=await Promise.all(packets.map(p=>inspectCheckout(p,checkout,sha)));
          if(next.length===2)changes(...next);
        }else{
          const records=await Promise.all(packets.map(async packet=>({packet,...await inspectReceipt(packet,lcd,sha)})));
          const scans=records.filter(r=>r.kind==='host'),guests=records.filter(r=>r.kind==='guest');
          if(scans.length>1){if(ticket===turn){reviewIO.compare(scans);note('Comparison opened in file order. Use Swap sides to reverse it.')}return}
          if(guests.length===2)compareGuests(...guests);
          if(scans.length&&guests.length&&align(scans[0],guests[0]).length)throw Error('The guest and host observations differ.');
          next={scan:scans[0],guest:guests[0],after:guests[1]};
        }
      }else if(kind){
        next=await Promise.all(examples.map(p=>inspectCheckout(p,checkout,sha)));
      }else{
        const example=$('Example').value;
        const names=example==='miss'?['caught','repair','initial']:[example==='guard'?'alternate':example];
        const [scan,guest,after,prior]=await Promise.all([archived(example+'.json.gz'),...names.map(n=>archived(n+'.json'))]);
        if(align(scan,guest).length)throw Error('Saved evidence disagrees.');
        if(after)compareGuests(guest,after);
        next={example,scan,guest,after,prior};
      }
      if(ticket!==turn)return;
      if(kind){
        rev=next;sourceNote=files?'Imported observations.':'Compare the library fixes with and without the four caller changes.';
        focus=Math.max(0,rev.at(-1).apps.findIndex(a=>!a.pass||!a.ref));
        if(!files)focus=3;
        printSuite();
      }else{
        lens=next;
        const r=lens.scan||lens.guest;
        goto(lens.example==='miss'?4:r.all?r.focus||194:r.job?.at??r.rows[0].at);
      }
      $('Content').hidden=kind;$('Suite').hidden=!kind;
      note(files?'Imported results · Observations checked. File authorship is unverified.':
        kind?'Saved host runs · QNX matches use the inputs of each client.':'Recorded experiment · QNX 8 x86_64 guest and macOS host');
    }catch(e){if(ticket===turn)note('Could not open the reports. '+(e instanceof SyntaxError?'Select valid JSON files.':e.message)+' Existing results are unchanged.',true)}
  }
  $('Files').onchange=e=>{const list=Array.from(e.target.files);e.target.value='';if(list.length)load(list)};
  $('Example').onchange=()=>load();
  $('Swap').onclick=()=>{
    if(!lens?.after||lens.example)return;
    [lens.guest,lens.after]=[lens.after,lens.guest];
    goto(position,+$('End').checked);
    note('Comparison reversed · Imported QNX observations. Authorship unverified.');
  };
  $('Reset').onclick=()=>{$('Example').value='miss';load()};
  function routeReview(){
    const current=location.hash;
    turn++;
    if($('Content').closest('main').hidden)return;
    suite=current==='#checkouts';
    $('LCD').setAttribute('aria-current',suite?'false':'page');
    $('Seven').setAttribute('aria-current',suite?'page':'false');
    $('Content').hidden=$('Suite').hidden=true;
    $('Kit').textContent=suite?'Download sample kit':'Download LCD kit';
    if(suite&&rev.length){printSuite();$('Suite').hidden=false;note(sourceNote)}
    else if(!suite&&lens){draw();$('Content').hidden=false;note(lens.example?'Saved example · QNX and host':'Imported results · Authorship unverified.')}
    else load();
  }
  window.addEventListener('hashchange',routeReview);
  routeReview();
  return {filePacket,sha};
}

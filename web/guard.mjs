function mountGuards(record,kit,{model,capture,native},sha,openCase){
  const get=id=>document.getElementById('gd'+id);
  const text=(id,content)=>{get(id).textContent=content};
  const create=(tag,content)=>{const n=document.createElement(tag);n.textContent=content;return n};
  const num=n=>n.toLocaleString('en-US');
  const control=['','First startup write fails','Second startup write fails','','Cleanup fails'];
  function title(row){
    if(row.group==='control')return control[row.input[1]];
    if(row.group==='sequence')return row.id==='.T.HWR'?'Recovery followed by 3 failures':'6 sensor readings';
    if(row.group==='one')return row.id==='frame 1 bit 23'?'High bit of the temperature checksum':'1 flipped bit';
    return {two:'2 flipped bits',clean:'Valid reading',stale:'Repeated reading'}[row.group];
  }
  let fixture,raw,variants,masks,selected,enabled,returned,started=false,turn=0;
  const programs=new Map();
  const count=record.matrix.length-1;
  get('Open').disabled=true;
  const picked=()=>selected.filter(i=>enabled.has(i));
  const covered=()=>picked().reduce((result,i)=>result|masks[i],0);
  function showBit(){
    const i=masks.findIndex(mask=>mask&(1<<count));
    const packet=reading(fixture.rows[i].input,0);
    const correct=crc(packet[0],packet[1]),damaged=packet[2];
    for(const [key,label,value] of [['Before','Expected',correct],['After','Received',damaged]]){
      const line=get(key);
      line.replaceChildren(create('span',label));
      for(let j=7;j>=0;j--){
        const changed=(correct^damaged)&(1<<j);
        line.append(create(changed?'strong':'code',String((value>>j)&1)));
      }
      line.append(create('b',value.toString(16).toUpperCase().padStart(2,'0')));
    }
  }
  function totals(){
    const mask=covered(),missed=variants.filter((_,i)=>!(mask&(1<<i)));
    const size=picked().length;
    const training=variants.length===count,held=variants.length===count+1;
    const missingNew=held&&!(mask&(1<<count));
    const incomplete=size<selected.length;
    const good=!missed.length;
    const imported=variants.length>count+1;
    get('Programs').replaceChildren();
    for(const [name,bytes] of programs){
      const matches=picked().filter(i=>bytes.subarray(i*OUT,(i+1)*OUT).every((v,j)=>v===raw[i*OUT+j]));
      const cell=create('div',labels[names.indexOf(name)]);
      cell.append(create('strong',size?matches.length+' / '+size:'—'));
      get('Programs').append(cell);
    }
    get('Panel').dataset.state=good?'good':'miss';
    get('Bit').hidden=training||incomplete||imported;
    if(!get('Bit').hidden)showBit();
    text('Count',size+' '+(size===1?'test':'tests')+' selected');
    text('Score',(variants.length-missed.length)+' / '+variants.length);
    text('Status',good?'All detected':missed.length+' missed');
    text('Title',incomplete?'Some faulty revisions went undetected':
      training?'3 tests detected 12 faulty revisions':
      missingNew?'All 3 tests missed a checksum bug':
      imported?'Hub added your revision to the test results':'4 tests detected all 13 faulty revisions');
    text('Lead',incomplete?'Review the missed revisions below. Restore the selection to include all tests in your download.':
      training?'Hub checked 29,753 cases and found the smallest set of tests that detects all 12 bugs. Try the same tests on a new revision.':
      missingNew?'The new revision checks only 7 of 8 bits in the temperature checksum. The full scan found '+num(variants[count].count)+' readings the client should have rejected.':
      imported?'The selected tests detect the known bugs and at least one difference in your scan.':
      'The added test flips the high bit of the temperature checksum. The faulty client printed the reading. Hub discarded it in the recorded QNX run.');
    get('Bars').replaceChildren();
    get('Edits').replaceChildren();
    variants.forEach((v,i)=>{
      const hit=!!(mask&(1<<i)),bar=create('i','');
      bar.dataset.hit=String(hit);get('Bars').append(bar);
      const line=create('div',v.label);
      line.append(create('strong',hit?'Detected':'Missed'));
      line.dataset.hit=String(hit);get('Edits').append(line);
    });
    text('Update',incomplete?'Missed revisions · '+missed.map(e=>e.label).join(' · '):
      training?'The next revision ignores 1 bit of the temperature checksum. Hub didn’t use that revision to select these tests.':
      missingNew?'The first failure occurred in frame 1 at bit 23. Add this test to detect the bug in a local build.':
      imported?'Your scan differs from the reference on '+num(variants.at(-1).count)+' inputs. The downloaded tests use the reference results as expected values.':
      'Run make check to test the fix. Run make check SAMPLE=challenge.c to reproduce the checksum bug.');
    text('Next',incomplete?'Restore selection':training?'Test a new edit':missingNew?'Add the missing test':'Download C tests');
    get('Next').disabled=false;
    get('Save').disabled=!size;
    get('Save').parentElement.hidden=good&&!training&&!incomplete;
    text('Notice','');
  }
  function draw(){
    enabled=new Set(selected);
    get('List').replaceChildren();
    for(const i of selected){
      const row=fixture.rows[i],box=create('div',''),label=create('label','');
      const toggle=document.createElement('input');
      toggle.type='checkbox';toggle.checked=true;
      const name=create('span',title(row));
      name.append(create('small',row.id+'   ·   case '+num(i+1)));
      label.append(toggle,name);
      toggle.onchange=()=>{
        if(toggle.checked)enabled.add(i);else enabled.delete(i);
        totals();
      };
      const open=create('button','Inspect');
      open.setAttribute('aria-label','Inspect '+row.id);
      const difference=returned?.failures.indexOf(i)??-1;
      if(difference>=0)open.textContent='Compare';
      open.onclick=()=>openCase(row,returned,difference);
      box.append(label,open);get('List').append(box);
    }
    totals();
  }
  function reset(){
    turn++;
    returned=null;
    variants=record.matrix.slice(0,count);
    masks=coverageMasks(variants,record.cases);
    selected=smallestSuite(masks,variants.length);
    draw();
  }
  function downloadTests(){
    const tests=picked();
    const files=guardFiles(record,fixture.rows,raw,tests,variants,masks);
    download(appendFiles(kit,Object.entries(files)),'QNX-Sensor-'+tests.length+'-Tests.zip');
    text('Notice','Extract the ZIP file and run make check. The included challenge.c file contains the checksum bug.');
  }
  get('Reset').onclick=()=>{if(raw)reset()};
  get('Save').onclick=downloadTests;
  get('Next').onclick=()=>{
    turn++;
    if(enabled.size!==selected.length)return draw();
    if(variants.length===count){
      variants=record.matrix.slice();
      masks=coverageMasks(variants,record.cases);
      draw();
    }else if(covered()!==((1<<variants.length)-1)){
      selected=smallestSuite(masks,variants.length);
      draw();
    }else downloadTests();
  };
  get('Open').onclick=()=>get('File').click();
  get('File').onchange=async e=>{
    const file=e.target.files?.[0];e.target.value='';
    if(!file)return;
    const ticket=++turn;
    try{
      const scan=await inspectScan(model,await reviewIO.filePacket(file,true),fixture,sha);
      if(ticket!==turn)return;
      const next=extendCoverage(record,scan);
      if(next.message){text('Notice',next.message);return}
      ({variants,selected,masks}=next);
      returned=scan;
      draw();
      text('Notice',next.label+' added. Opening another scan replaces this one. Hub can’t verify the reported host.');
    }catch(error){if(ticket===turn)text('Notice','Scan rejected. '+error.message+' Select the original scan.json.gz or run the candidate check again.')}
  };
  return async function start(){
    if(started)return;
    started=true;
    try{
      const run=engine(model.clients);
      fixture=suite(capture);
      const ref=native.report.clients.find(v=>v.name==='bounded');
      ensure(record.serial===native.serial&&record.inputs===native.report.inputs&&
        record.source===ref.source&&record.expected===ref.digest&&await sha(fixture.bytes)===record.inputs&&
        fixture.rows.length===record.cases,'The test data doesn’t match the QNX recording.');
      for(const name of names){
        const bytes=new Uint8Array(fixture.rows.length*OUT);
        fixture.rows.forEach(({input},i)=>bytes.set(run(name,input),i*OUT));
        const client=native.report.clients.find(v=>v.name===name);
        ensure(client.source===model.clients[name].source&&await sha(bytes)===client.digest,'The client or its output differs from the QNX recording.');
        programs.set(name,bytes);
      }
      raw=programs.get('bounded');
      text('Hash','QNX serial SHA-256 · '+record.serial+' · Repaired output SHA-256 · '+record.expected);
      reset();get('Open').disabled=false;
    }catch(error){
      raw=null;
      text('Title','Hub couldn’t verify the test results');
      text('Lead',error.message+' Reopen the original review page and try again.');
    }
  };
}

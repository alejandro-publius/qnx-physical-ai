// Optional integration test for the trusted, self-contained reviewer. Requires jsdom and unzip.
// Each run uses the command shipped inside a new kit. No compiler, VM or server is needed.
const {page,network}=require('./regression-dom.cjs');
const assert=require('node:assert/strict');
const {execFileSync,spawnSync}=require('node:child_process');
const {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync}=require('node:fs');
const {tmpdir}=require('node:os');
const {join}=require('node:path');

const read=file=>readFileSync(file,'utf8');
const marker='PRIVATE_HANDOFF_SENTINEL';
const guest=JSON.parse(read('climate/verified/seven-qnx.json'));
const host=JSON.parse(read('climate/verified/seven-host.json'));
const example=JSON.parse(read('twins/bench/i2c/checkout/example-host.json'));

async function main(){
  const {diff}=await import('../twins/bench/i2c/recovery/apps.mjs');
  const {returnExamplePatch}=await import('./return-example.mjs');
  const {wrap}=await import('../twins/bench/i2c/checkout/suite.mjs');
  const html=read(process.argv[2]||'QNX-Hub-Review.html');
  const p=await page(html.replace('name="hub-home" content=""','name="hub-home" content="impact"'));
  const $=key=>p.el('ip'+key),text=key=>$(key).textContent;
  const temp=mkdtempSync(join(tmpdir(),'hub-recheck-'));
  function checkSensor(view){
    const guestView=view==='Qnx',total=guestView?7:6;
    assert.ok(!$('CompareRun').hidden);
    for(const key of ['Only','Mac','Qnx'])assert.equal($(key).getAttribute('aria-pressed'),String(key===view));
    assert.match(text('Matched'),/^6\/7 exact matches/);
    const counts=Array.from($('Totals').children).slice(1).map(item=>parseInt(item.textContent,10));
    assert.deepEqual(counts,[total,total,total]);
    assert.equal(text('Name'),'SHT3x sensor');
    assert.equal($('RunOutput').hidden,view==='Only');
    assert.equal($('Matrix').querySelectorAll('.ip-new').length,guestView?1:0);
    if(guestView){
      assert.match(text('RunVerdict'),/QNX guest.*7\/7 passed/);
      assert.ok(text('Rows').includes(guest.digest));
      assert.match(text('Steps'),/73 · recovered/);
    }else{
      assert.ok(!text('Rows').includes(guest.digest));
      assert.match(text('Steps'),/Run on QNX/);
    }
  }
  const select=mask=>$('Cases').querySelector('[data-case="'+mask+'"]').onclick();
  function upload(key,body){
    const input=$(key);
    const file=Object.assign(new Blob([body]),{name:marker});
    Object.defineProperty(input,'files',{configurable:true,value:[file]});
    return input.onchange({target:input});
  }
  const attach=packet=>upload('RunFile',JSON.stringify(packet));
  async function kit(kind,proposal=null,packet=null){
    const previous=p.blob();
    $(packet?'RunExport':'Kit').click();
    assert.ok(p.blob()&&p.blob()!==previous,'Expected a fresh download');
    const zip=Buffer.from(await p.blob().arrayBuffer());
    assert.ok(!zip.includes(marker),'Private text reached the downloaded kit');
    const cwd=mkdtempSync(join(temp,'unpacked-'));
    writeFileSync(cwd+'.zip',zip);
    execFileSync('unzip',['-q',cwd+'.zip'],{cwd});
    const path=name=>join(cwd,name),write=(name,body)=>writeFileSync(path(name),body);
    const handoff=JSON.parse(read(path('handoff.json'))),note=read(path('review.md'));
    assert.equal(handoff.schema,'hub.handoff/1');
    assert.equal(handoff.kind,kind);
    assert.equal(handoff.record,packet?.digest??null);
    assert.ok(note.includes(handoff.candidate)&&note.includes('node scripts/review-patch.mjs --recheck'));
    assert.equal(existsSync(path('proposal.patch')),!!proposal);
    assert.equal(existsSync(path('returned.json')),!!packet);
    if(proposal)assert.equal(read(path('proposal.patch')),proposal);
    if(packet){
      assert.deepEqual(JSON.parse(read(path('returned.json'))),packet);
      assert.ok(note.includes(packet.digest));
    }else assert.doesNotMatch(note,/## Returned test/);
    function recheck(code,...args){
      const run=spawnSync(process.execPath,['scripts/review-patch.mjs','--recheck',...args],
        {cwd,encoding:'utf8',timeout:15000});
      assert.equal(run.status,code,run.error?.message||run.stderr||run.stdout);
      const log=run.stdout+run.stderr;
      assert.ok(!log.includes(temp)&&!log.includes(marker));
      if(code===2)assert.equal(run.stdout,'');
      else{
        assert.match(run.stdout,/strict review/);
        assert.ok(run.stdout.includes(handoff.candidate.slice(0,12)));
        assert.match(run.stdout,code===0?/^PASS\s/m:/^BLOCK\s/m);
      }
      return log;
    }
    return {note,recheck,write,path};
  }
  try{
    await p.until(()=>!$('Kit').disabled||!$('Error').hidden);
    assert.ok($('Error').hidden,text('Error'));
    const pr=await kit('proposal',diff(1));
    assert.match(pr.recheck(1),/3\/7 report the error\s+0\/7 recover\s+0\/7 pass both/);
    await select(0);
    assert.match((await kit('original')).recheck(1),/0\/7 report the error/);
    await select(63);
    const fixed=await kit('proposal',diff(63));
    assert.match(fixed.recheck(0),/7\/7 pass both/);
    fixed.write('proposal.patch',diff(1));
    fixed.recheck(2);
    console.log('PASS original, PR #13, complete repair and changed proposal');

    await $('Other').onclick();
    assert.equal(text('Name'),'LCD 1602');
    assert.equal(text('Matched'),'6/7 exact matches');
    await $('ExampleRun').onclick();
    assert.match(text('RunVerdict'),/Saved example.*Host.*7\/7 passed/);
    const lcd=await kit('proposal',returnExamplePatch(),example);
    const blocked=lcd.recheck(1);
    assert.match(blocked,/Returned\s+Host.*7\/7 passed/);
    assert.match(blocked,/Missing QNX coverage\s+LCD 1602/);
    console.log('PASS passing host example leaves the LCD outside QNX coverage');

    assert.ok(!$('Combined').hidden);
    await $('Combined').onclick();
    checkSensor('Qnx');
    const combined=read('climate/all-seven.patch');
    const qnx=await kit('proposal',combined,guest);
    const pass=qnx.recheck(0);
    assert.match(pass,/Archive\s+6\/7 report the error\s+6\/7 recover\s+6\/7 pass both/);
    assert.match(pass,/Returned\s+QNX guest.*7\/7 passed/);
    assert.match(pass,/returned QNX run\s+SHT3x sensor/);
    assert.match(qnx.note,/Matched 6\/7/);
    // A valid same-source host run cannot replace the verified guest receipt.
    for(const packet of [host,example,{...guest,digest:'0'.repeat(64)}]){
      qnx.write('returned.json',JSON.stringify(packet));
      qnx.recheck(2);
    }
    rmSync(qnx.path('returned.json'));
    qnx.recheck(2);
    console.log('PASS exact QNX rerun covers SHT3x and rejects replaced, damaged or absent records');

    $('Only').click();
    checkSensor('Only');
    await $('Mac').onclick();
    checkSensor('Mac');
    const mac=await kit('proposal',combined,host);
    assert.match(mac.recheck(1),/Missing QNX coverage\s+SHT3x sensor/);
    await $('Qnx').onclick();
    checkSensor('Qnx');
    await attach(example);
    assert.ok(!$('RunError').hidden);
    assert.match(text('RunError'),/different source files/);
    assert.ok(text('RunRows').includes(guest.digest));
    $('RunClear').click();
    assert.ok($('Receipt').hidden&&$('RunOutput').hidden);
    checkSensor('Only');
    const cleared=await kit('proposal',combined);
    assert.match(cleared.recheck(1),/Missing QNX coverage\s+SHT3x sensor/);
    cleared.write('returned.json',JSON.stringify(guest));
    cleared.recheck(2);
    await attach({...guest,digest:'0'.repeat(64)});
    assert.ok(!$('RunError').hidden&&$('Receipt').hidden);
    // Resolve a delayed file read after switching patches, then back to the same source.
    let release;
    const hold=new Promise(resolve=>{release=resolve});
    const input=$('RunFile');
    Object.defineProperty(input,'files',{configurable:true,value:[{size:1,arrayBuffer:()=>hold}]});
    const pending=input.onchange({target:input});
    await select(1);
    await upload('File',combined);
    release(Buffer.from(JSON.stringify(guest)));
    await pending;
    assert.ok($('Receipt').hidden&&$('RunOutput').hidden&&$('RunError').hidden);
    await attach(guest);
    assert.match(text('RunVerdict'),/Imported result.*QNX guest.*7\/7 passed/);
    console.log('PASS cleared, mismatched and late browser results stay out of the review');

    const secret=diff(1).replace('return status;','return status; /* '+marker+' */');
    await upload('File',secret);
    assert.equal(text('Matched'),'0/7 exact matches');
    assert.ok($('Receipt').hidden&&$('Delta').hidden);
    assert.ok(!(await p.save('ipNote')).includes(marker));
    const privateKit=await kit('private');
    assert.match(privateKit.recheck(2),/Private source was omitted/);
    const source=join(temp,marker+'.patch');
    writeFileSync(source,diff(1));
    privateKit.recheck(2,source);
    writeFileSync(source,secret);
    assert.match(privateKit.recheck(1,source),/Missing QNX coverage/);
    // Equivalent public inputs may be reconstructed, but the imported hunk label must stay local.
    await upload('File',diff(1).replace('@@ int smbus_cleanup','@@ '+marker));
    await kit('proposal',diff(1));
    console.log('PASS private patch stays separate and only reconstructed public patches are exported');

    p.w.location.hash='combined';
    await p.until(()=>text('RunRows').includes(guest.digest));
    checkSensor('Qnx');
    // Protocol fixtures exercise display only. They never enter a kit or replace the real QA record.
    await attach(wrap({...host.data,platform:'linux x64'}));
    assert.match(text('RunVerdict'),/linux x64/);
    assert.doesNotMatch(text('Title'),/Mac/);
    const build=guest.data.build.trimEnd().split('\n');
    const [sensor]=build.splice(build.findIndex(line=>line.endsWith('  src/bin/hub-case7')),1);
    const variant=wrap({...guest.data,build:[...build,sensor].join('\n')+' \n'});
    await attach(variant);
    assert.ok($('RunError').hidden,text('RunError'));
    assert.ok(text('Rows').includes(sensor.slice(0,64))&&text('RunRows').includes(variant.digest));
    p.w.location.hash='impact';
    await p.until(()=>$('CompareRun').hidden&&!$('Kit').disabled);
    assert.ok($('RunOutput').hidden);
    assert.deepEqual(network,[]);
    console.log('PASS sensor route, archived vs host vs guest counts, imported platform labels and zero fetch requests');
  }finally{
    p.close();
    rmSync(temp,{recursive:true,force:true});
  }
}
main().catch(error=>{console.error(error);process.exitCode=1});

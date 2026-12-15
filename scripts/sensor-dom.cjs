// Exercise the shipped offline HTML. Uses the local DOM, no network or graphical rendering.
const {page,network}=require('./regression-dom.cjs');
const fs=require('node:fs'),assert=require('node:assert/strict'),{gzipSync,gunzipSync}=require('node:zlib');
const read=f=>fs.readFileSync(f,'utf8');
async function main(){
  const html=read(process.argv[2]||'QNX-Hub-Review.html').replace('name="hub-home" content=""','name="hub-home" content="sensor"');
  const p=await page(html),{w,el,until}=p;
  const get=k=>el('st'+k),txt=k=>get(k).textContent;
  const open=async buf=>{
    const target=get('File');
    Object.defineProperty(target,'files',{configurable:true,value:[Object.assign(new Blob([buf]),{name:'trial.json.gz'})]});
    await target.onchange({target});
  };
  const {sensorBundle}=await import('../lib/climate.mjs');
  const {scan}=await import('../climate/scan.mjs');
  const {host}=await import('../climate/check.mjs');
  const {suite}=await import('../climate/model.mjs');
  const {createHash}=require('node:crypto');
  const {model,capture,kit}=sensorBundle(),fixture=suite(capture);
  const hash=b=>createHash('sha256').update(b).digest('hex');
  const packed=name=>{
    const bytes=host(name,fixture.bytes);
    const platform=process.platform+' '+(process.arch==='x64'?'x86_64':process.arch);
    return gzipSync(JSON.stringify(scan(model,platform,model.clients[name].source,hash(fixture.bytes),hash(bytes),bytes.toString('base64'))));
  };
  try{
    assert(!el('sensor').hidden);assert.equal(p.d.querySelectorAll('main:not([hidden])').length,1);
    assert.equal(get('Outcomes').children.length,3);assert.match(txt('Title'),/The client exited successfully with no valid readings/);
    assert.match(txt('Reduce'),/3 readings/);
    assert.match(txt('Scope'),/also ran on QNX/);
    assert.equal(await p.save('stReceipt'),read('climate/verified/qnx.json'));
    get('Reduce').click();assert(get('Reduce').disabled);
    assert.match(txt('Notice'),/Reduced 6 readings to 3/);
    assert.match(txt('Scope'),/outside the recorded/);
    const saved=await p.save('stCase');
    assert.deepEqual(JSON.parse(saved),JSON.parse(read('climate/example.json')));
    get('Reset').click();get('Bits').children[7].click();
    assert.equal(get('Timeline').children[0].dataset.state,'ok');
    assert.equal(get('Fault').value,'.');
    get('Bytes').children[4].click();get('Bits').children[2].click();
    assert.equal(get('Timeline').children[0].dataset.state,'bad');
    assert.equal(get('Fault').value,'custom');
    p.change('stFault','W');assert.match(txt('Reading'),/bus error/);
    get('Timeline').children[1].click();assert.match(txt('Label'),/Reading 2/);
    const choose=i=>get('Scenarios').children[i].click();
    choose(1);assert.match(txt('Title'),/Hub printed 3 of 6 readings/);assert.match(txt('Reduce'),/1 reading$/);
    choose(2);assert.match(txt('Intro'),/attempt 4/);
    choose(3);assert.match(txt('Title'),/Every reading/);assert(get('Reduce').disabled);
    choose(4);assert.match(txt('Title'),/old reading/);assert.match(txt('Label'),/Reading 6/);
    const stale=await p.save('stCase');choose(0);await p.upload('stFile',stale);
    assert.match(txt('Title'),/last reading matches/);
    get('Paste').value='67 A2 E4 48 7F E9\n67adca485485';get('Load').click();
    assert.equal(txt('Count'),'2 scheduled');assert.match(txt('Title'),/Every reading/);
    get('Paste').value='FF';get('Load').click();assert.match(txt('Notice'),/six hexadecimal/);assert.equal(txt('Count'),'2 scheduled');
    await p.upload('stFile',saved);assert.equal(txt('Count'),'3 scheduled');
    const forged=JSON.parse(saved);forged.clients[1].observed='';
    await p.upload('stFile',JSON.stringify(forged));assert.equal(get('Notice').dataset.error,'true');assert.equal(await p.save('stCase'),saved);
    for(const [k,n] of [['Patch','complete'],['Add','after-pr4'],['All','all-seven']])assert.equal(await p.save('st'+k),read('climate/'+n+'.patch'));
    get('Kit').click();const zip=Buffer.from(await p.blob().arrayBuffer());
    assert(kit.equals(zip));
    if(process.argv[3])fs.writeFileSync(process.argv[3],zip,{flag:'wx',mode:0o600});
    console.log('PASS presets, manual bytes, bit edits, case reduction, verification, patch and ZIP downloads');
    get('Run').click();
    for(let i=0;i<10&&get('Run').disabled;i++)await new Promise(r=>setTimeout(r,500));
    await until(()=>!get('Run').disabled);
    assert.match(txt('Audit'),/29,753/);assert.match(txt('Summary'),/14,112/);assert.match(txt('Summary'),/12,800/);assert.match(txt('Summary'),/2,825/);
    await p.upload('stFile',read('climate/verified/qnx.json'));
    assert.match(txt('Notice'),/qnx x86_64/);
    for(const target of ['arm64','x86_64']){
      const proof=read('climate/verified/'+target+'.json');await p.upload('stFile',proof);
      assert.match(txt('Notice'),new RegExp('darwin '+target));
      const altered=JSON.parse(proof);altered.clients[0].stats.one=0;
      await p.upload('stFile',JSON.stringify(altered));assert.equal(get('Notice').dataset.error,'true');assert.equal(await p.save('stCase'),saved);
    }
    console.log('PASS full browser audit, both host records and altered receipt rejection');
    const pr=packed('pr4');await open(pr);
    assert.match(txt('Verdict'),/12,803 of 29,753/);assert.equal(get('Outcomes').children.length,4);
    assert.match(txt('Delta'),/\.\.\.TTT/);assert(get('Reduce').hidden);
    get('Next').click();assert.equal(get('At').value,'2');
    get('Back').click();assert.equal(get('At').value,'1');
    p.change('stAt',12803);assert.match(txt('Delta'),/control 4/);assert(get('Next').disabled);
    const malformed=JSON.parse(gunzipSync(pr));malformed.digest='invalid';
    await open(gzipSync(JSON.stringify(malformed)));assert.equal(get('Notice').dataset.error,'true');assert.match(txt('Delta'),/control 4/);
    await open(packed('bounded'));assert.match(txt('Verdict'),/^0 of 29,753/);assert(get('At').disabled);
    get('Bits').children[3].click();assert(get('Revision').hidden);assert.equal(get('Outcomes').children.length,3);
    w.location.hash='lcd-compare';await until(()=>!el('compare').hidden&&!el('cxResult').hidden);
    assert.match(el('cxTitle').textContent,/2,598/);
    w.location.hash='sensor';await until(()=>!el('sensor').hidden);
    w.location.hash='compare';await until(()=>!el('compare').hidden);
    assert.match(el('cxTitle').textContent,/Same score/);
    assert.deepEqual(network,[]);
    console.log('PASS full compressed host scans, first/last difference, tamper rejection, edit isolation and offline navigation');
  }finally{p.close()}
}
main().catch(err=>{console.error(err);process.exitCode=1});

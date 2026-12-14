// Exercise the downloaded kit in an empty folder. The temporary return is a self-test.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {page,network}=require('./regression-dom.cjs');
async function main(){
  const html=fs.readFileSync('QNX-Hub-Review.html','utf8').replace('name="hub-home" content=""','name="hub-home" content="sensor"');
  const p=await page(html),dir=fs.mkdtempSync(path.join(os.tmpdir(),'sensor-review-'));
  const get=k=>p.el('st'+k),read=f=>fs.readFileSync(path.join(dir,f),'utf8');
  const kit=path.join(dir,'review.zip');
  const cli=(...args)=>execFileSync(process.execPath,['review.mjs',...args],{cwd:dir,encoding:'utf8',stdio:'pipe'});
  try{
    get('Reduce').click();
    const saved=await p.save('stCase');
    assert(!get('Recover').hidden);
    get('Recover').click();
    assert.match(get('Effect').textContent,/exit 0 · 1 printed/);
    get('Recover').click();
    assert.match(get('Effect').textContent,/exit 1 · 0 printed/);
    assert.equal(await p.save('stCase'),saved);
    get('Handoff').click();
    const bytes=Buffer.from(await p.blob().arrayBuffer());
    fs.writeFileSync(kit,bytes);
    execFileSync('unzip',['-q','review.zip'],{cwd:dir});
    const request=JSON.parse(read('request.json'));
    assert.deepEqual(request.replay,JSON.parse(saved));
    assert.equal(read('change.patch'),read('complete.patch'));
    console.log(cli().trim());
    assert.match(cli('verify','return.json'),/match/);
    const data=read('return.json');
    const wrong=JSON.parse(data);wrong.report.clients[1].stats.missed=0;
    fs.writeFileSync(path.join(dir,'altered.json'),JSON.stringify(wrong));
    assert.throws(()=>cli('verify','altered.json'),/changed/);
    await p.upload('stFile',JSON.stringify(wrong));
    assert.equal(get('Notice').dataset.error,'true');
    get('Bundle').click();await p.upload('stFile',data);
    assert.match(get('Notice').textContent,/Different review ID/);
    await p.upload('stFile',read('request.json'));
    get('Reset').click();
    await p.upload('stFile',data);
    assert.match(get('Notice').textContent,/89,259/);
    assert.equal(await p.save('stCase'),saved);
    await p.upload('stFile',data);
    assert.match(get('Notice').textContent,/request.json/);
    fs.appendFileSync(path.join(dir,'change.patch'),'altered\n');
    assert.throws(()=>cli(),/patch differs/);
    get('Native').dispatchEvent(new p.w.MouseEvent('click',{bubbles:true,cancelable:true}));
    assert.equal(p.el('sName').textContent,'SHT3x sensor');
    assert.match(p.el('sCompare').textContent,/service exit/);
    assert.match(p.el('sLines').textContent,/L476/);
    assert.match(p.el('sLines').textContent,/L588/);
    assert.deepEqual(network,[]);
    if(process.argv[2])fs.writeFileSync(process.argv[2],bytes,{flag:'wx',mode:0o600});
    console.log('PASS third reading, clean patch application, 89,259 outcomes, restored request, wrong request, altered patch, altered return and duplicate rejection.');
  }finally{p.close();fs.rmSync(dir,{recursive:true,force:true})}
}
main().catch(e=>{console.error(e);process.exitCode=1});

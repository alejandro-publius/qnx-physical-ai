// Optional end-to-end checks. Requires Playwright with Chromium or WebKit.
const {chromium,webkit}=require('playwright'),assert=require('node:assert/strict');
const {mkdtempSync,rmSync,readFileSync}=require('node:fs');
const {tmpdir}=require('node:os'),{execFileSync}=require('node:child_process'),{join}=require('node:path');
const {pathToFileURL}=require('node:url');
const root=join(__dirname,'..'),dir=mkdtempSync(join(tmpdir(),'hub-browser-'));
const page=pathToFileURL(join(root,'QNX-Hub-Review.html')).href+'#patch';
const errors=[];
const watch=t=>{
 t.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,250))});
 t.on('pageerror',e=>errors.push(e.message));
 t.on('request',r=>{if(!/^(file:|blob:|about:|data:|http:\/\/127\.0\.0\.1:)/.test(r.url()))errors.push(r.url())});
 t.setDefaultTimeout(7000);
};
(async()=>{
 let b,server;try{
 const wk=process.argv.includes('--webkit');
 b=await (wk?webkit:chromium).launch({headless:true});
 for(const width of [1440,1024,768,390,320]){
  const t=await b.newPage({offline:!wk,viewport:{width,height:900},acceptDownloads:true});watch(t);
  if(wk)await t.route(/^https?:/,r=>r.abort());
  await t.goto(page); await t.waitForSelector('#swap');
  assert.equal(await t.inputValue('#target'),'guest');
  assert.match(await t.innerText('#score'),/6 of 7/); assert.match(await t.innerText('#chain'),/exit 0/);
  assert.equal(await t.locator('#results button').count(),42);
  await t.locator('#swap').focus();await t.keyboard.press('Enter');
  assert.match(await t.innerText('#score'),/7 of 7/);assert.match(await t.innerText('#chain'),/exit 1/);
  await t.selectOption('#fault','clean');assert.match(await t.innerText('#chain'),/exit 0/);
  await t.selectOption('#target','host');assert.match(await t.innerText('#platform'),/host run/);
  await t.click('#example');
  assert.deepEqual(await t.locator('#review-output strong').allTextContents(),['Fail','Pass','Fail']);
  assert(await t.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  if(width===1440&&!wk) {
    const [item]=await Promise.all([t.waitForEvent('download'),t.click('#kit')]);
    await item.saveAs(join(dir,'kit.zip'));
    const run=(bin,args)=>execFileSync(bin,args,{cwd:dir,timeout:90000});
    run('unzip',['-q','kit.zip']);
    run('shasum',['-a','256','-c','SHA256SUMS']);
    run(process.execPath,['keep.mjs','--demo']);
    const peer=await b.newPage({offline:true});watch(peer);
    await peer.goto(page);
    await peer.setInputFiles('#import',join(dir,'review.json'));
    await peer.waitForSelector('#review-output strong');
    assert.match(await peer.innerText('#review-output'),/Imported result/);
    const packet=JSON.parse(readFileSync(join(dir,'review.json'),'utf8'));
    packet.runs[1].observations[1][7]=0;
    await peer.setInputFiles('#import',{name:'different.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(packet))});
    await peer.waitForFunction(()=>document.querySelector('#review-error').textContent.includes('rejected'));
    assert.deepEqual(await peer.locator('#review-output strong').allTextContents(),['Fail','Pass','Fail']);
    await peer.close();console.log('PASS extracted kit, new C builds, fresh browser import and rejection of a changed decision');
  }
  await t.click('#viewPicker > summary');await t.locator('#tabs a[href="#pulse-patch"]').click();
  const pulse=t.frameLocator('#pulse');
  await pulse.locator('#longRun').click();
  assert.equal(await pulse.locator('#rulingTitle').innerText(),'200 of 200 trials failed');
  await pulse.locator('#reviewAction').click();
  assert.equal(await pulse.locator('#rulingTitle').innerText(),'All 200 trials passed');
  if(width===1440){
    const [d]=await Promise.all([t.waitForEvent('download'),t.click('#save-pulse')]);
    assert.equal(d.suggestedFilename(),'QNX-Hub-Replay.html');
    assert.deepEqual(readFileSync(await d.path()),readFileSync(join(root,'trace/examples/fifo/QNX-Hub-Replay.html')));
  }
  assert(await pulse.locator('body').evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await t.click('#viewPicker > summary');await t.locator('#tabs a[href="#pulses"]').click();
  await pulse.locator('#trApply').waitFor();
  assert.equal(await pulse.locator('.trVerdict h2').innerText(),'False alert');
  await pulse.locator('#trApply').click();
  assert.equal(await pulse.locator('.trVerdict h2').innerText(),'Stale pulse rejected');
  await pulse.locator('#trApply').click();
  assert.equal(await pulse.locator('.trVerdict h2').innerText(),'Real alert kept');
  await pulse.locator('.kernelBridge a[href="#evidence"]').click();
  await pulse.locator('#runPanel').waitFor();
  assert.match(await pulse.locator('main').innerText(),/449,432/);
  await t.click('#viewPicker > summary');await t.locator('#tabs a[href="#patch"]').click();await t.waitForSelector('#panel');
  assert.equal(await t.inputValue('#fault'),'clean');
  await t.click('#viewPicker > summary');await t.click('#tabs a[href="#impact"]');
  await t.waitForSelector('#ipNext:enabled');
  await t.click('#ipNext');await t.waitForSelector('#ipCases [data-case="33"][aria-pressed=true]',{state:'attached'});
  assert.equal(await t.innerText('#ipSelection'),'Both library fixes');
  assert.equal(await t.locator('#ipPicker').getAttribute('open'),null);
  await t.click('#ipNext');await t.waitForSelector('#ipCases [data-case="63"][aria-pressed=true]',{state:'attached'});
  assert.equal(await t.innerText('#ipSelection'),'Library and caller fixes');
  assert.equal(await t.locator('#ipPicker').getAttribute('open'),null);
  await t.click('#ipNext');await t.waitForSelector('#ipOnly[aria-pressed=true]');
  await t.click('#ipNext');await t.waitForSelector('#ipMac[aria-pressed=true]');
  await t.click('#ipNext');await t.waitForSelector('#ipQnx[aria-pressed=true]');
  assert.match(await t.innerText('#ipDecision'),/7\/7 passed/);
  await t.click('#ipPicker > summary');
  await t.locator('#ipPicker #ipSensorCase').waitFor();
  await t.keyboard.press('Escape');
  assert(await t.locator('#ipPicker > summary').evaluate(n=>n===document.activeElement));
  await t.click('#ipExport > summary');
  assert.equal(await t.isVisible('#ipDelta'),false);
  assert.equal(await t.isVisible('#ipNote'),true);
  if(width<=620){
    const menu=await t.locator('#ipExport .review-options').boundingBox();
    const title=await t.locator('#ipTitle').boundingBox();
    assert(menu.y+menu.height<=title.y,'The mobile export options must leave the review title visible');
  }
  await t.click('#ipTitle');
  assert.equal(await t.isVisible('#ipNote'),false);
  await t.click('#ipShowField');
  await t.waitForSelector('#ipFieldStages [data-stage="libraryOnly"][aria-pressed=true]');
  assert.equal(await t.locator('#ipFieldRows td.bad').count(),3);
  await t.click('#ipFieldNext');
  assert.equal(await t.locator('#ipFieldRows td.good').count(),3);
  assert.equal(await t.locator('#ipFieldRepo').getAttribute('rel'),'noreferrer');
  assert.deepEqual(await t.evaluate(()=>[document.documentElement,...document.querySelectorAll(
    '#tabs,#ipField,#ipField table,#ipField button,#ipCompareRun'
  )].filter(n=>n.offsetWidth&&n.scrollWidth>n.clientWidth+3).map(n=>[n.id,n.scrollWidth,n.clientWidth])),[]);
  await t.click('#ipBack');
  await t.waitForSelector('#ipQnx[aria-pressed=true]');
  assert.match(await t.innerText('#ipDecision'),/7\/7 passed/);
  await t.close();
  console.log('PASS offline',width,'px');
 }
 if(!wk) {
  const {hubServer}=await import('../lib/server.mjs');server=hubServer();
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const t=await b.newPage({viewport:{width:1360,height:875}});watch(t);
  await t.goto('http://127.0.0.1:'+server.address().port+'/');
  await t.click('.more-projects > summary');await t.click('.home-actions a[href="/select.html#restart"]');await t.waitForSelector('#r-cards');
  assert.deepEqual(await t.locator('.r-result').allTextContents(),['0 tickets','2 tickets','1 ticket']);
  await t.goto('http://127.0.0.1:'+server.address().port+'/');
  await t.click('.more-projects > summary');await t.click('.home-actions a[href="/select.html"]');await t.waitForSelector('#fedit-16');
  await t.click('#fedit-16');assert.match(await t.innerText('#fscore'),/6 of 7/);
  await t.goto('http://127.0.0.1:'+server.address().port+'/');
  await t.click('.more-projects > summary');await t.click('.home-actions a[href="/patch.html"]');
  await t.waitForSelector('#swap');assert.equal(await t.inputValue('#target'),'guest');
  await t.click('#repeat');await t.waitForFunction(()=>document.getElementById('platform').textContent.startsWith('Fresh host'),{},{timeout:90000});
  await t.setInputFiles('#import',join(dir,'review.json'));await t.waitForSelector('#review-output strong');
  await t.click('#pulse-link');await t.waitForSelector('#trApply');await t.close();
  console.log('PASS local app to guest, fresh host run, new report import and native trace');
 }
 assert.deepEqual(errors,[]);console.log('PASS no app errors or off-device requests');
 }finally{if(server)server.close();if(b)await b.close();rmSync(dir,{force:true,recursive:true})}
})().catch(e=>{console.error(e);process.exitCode=1});

// Real browser checks against a loopback-only Hub and its self-contained reviewer.
const {chromium,webkit}=require('playwright');
const assert=require('node:assert/strict');
const {join,resolve}=require('node:path');
const {pathToFileURL}=require('node:url');
const {execFileSync}=require('node:child_process');
const {mkdtempSync,mkdirSync,readFileSync,rmSync}=require('node:fs');
const {tmpdir}=require('node:os');

async function journey(browser,width,origin,root){
  const label=browser.browserType().name()+'-'+width;
  const page=await browser.newPage({viewport:{width,height:width<600?844:940},acceptDownloads:true,reducedMotion:'reduce'});
  const errors=[],layout=[];
  page.setDefaultTimeout(18000);
  const $=s=>page.locator(s),click=s=>$(s).click(),read=s=>$(s).innerText();
  page.on('pageerror',e=>errors.push(e.message.slice(0,180)));
  page.on('console',e=>{if(e.type()==='error')errors.push([page.url().slice(-45),e.location().lineNumber,e.text().slice(0,180)])});
  page.on('response',r=>{if(r.status()>=400)errors.push([r.status(),r.url().slice(0,128)])});
  await page.route(/^https?:/,route=>{
    const url=new URL(route.request().url());
    if(url.origin===origin)return route.continue();
    errors.push('Unexpected network request');return route.abort();
  });
  async function check(name,selector,screen=false){
    await $(selector).first().waitFor({state:'visible'});
    await page.evaluate(()=>document.fonts.ready);
    const issues=await page.evaluate(()=>{
      const root=document.documentElement,list=[];
      if(root.scrollWidth>innerWidth+2){
        list.push(['page',root.scrollWidth,innerWidth]);
        for(const node of document.querySelectorAll('body *')){
          const right=node.getBoundingClientRect().right;
          if(right>innerWidth+3&&node.clientWidth)list.push([node.id||node.getAttribute('class')||node.tagName,Math.round(right)]);
          if(list.length>6)break;
        }
      }
      for(const n of document.querySelectorAll('.home-actions a,#sensor button,#sensor .st-actions,#sensor .st-events span,#sensor .st-card,#sensor .st-box,#stIntro,#stTitle')){
        if(!n.clientWidth||!n.getClientRects().length)continue;
        const r=n.getBoundingClientRect();
        if(n.scrollWidth>n.clientWidth+3||r.left< -2||r.right>innerWidth+2)
          list.push([n.id||n.className||n.tagName,n.scrollWidth,n.clientWidth,Math.round(r.right)]);
      }
      return list;
    });
    if(issues.length)layout.push({name,issues:issues.slice(0,5)});
    // Playwright 1.56 inserts an inline body {} rule for WebKit screenshots.
    // Marketplace and Start-Here.html restrict styles. Check layout and CSP
    // errors in both engines, but capture these screenshots in Chromium.
    const allowCapture=browser.browserType()!==webkit||!['market','search','project','reviewer','pair'].includes(name);
    if(allowCapture&&process.env.HUB_SCREENS&&(screen||issues.length)){
      const path=join(process.env.HUB_SCREENS,label+'-'+name+'.png');
      await page.screenshot({path,caret:'initial',fullPage:true});
    }
  }
  try{
    await page.goto(origin+'/');
    await check('market','.home-actions .solid',true);
    assert.equal(await $('.home-actions .solid').getAttribute('href'),'#registry');
    if(width===1440||width===390){
      await click('.home-actions a[href="#registry"]');
      await $('#search').fill('SHT31');
      await $('#compat').selectOption('native');
      assert.match(await read('#example-projects a'),/QNX 8 · QEMU/);
      await $('#search').fill('Compare revisions');
      await $('#example-projects').waitFor({state:'hidden'});
      await $('#search').fill('SHT31');
      await $('#compat').selectOption('host');
      await check('search','#example-projects a');
      assert.equal(await $('#example-projects a').count(),1);
      await click('#example-projects a');
    }else {
      await click('.featured-list a[href="#project/raspberry-pi"]');
      await check('project','.source-revision',true);
      await click('.sample-project a[href="/select.html#sensor"]');
    }
    await check('replay','#stOutcomes .st-card',true);
    await click('.st-sections a[href="#guards"]');
    await $('#gdNext:enabled').waitFor();
    assert.equal(await read('#gdScore'),'12 / 12');
    await click('#gdNext');
    await check('missed','#gdBit',true);
    assert.equal(await read('#gdScore'),'12 / 13');
    await click('#gdNext');
    await check('covered','#gdPrograms',true);
    assert.equal(await read('#gdScore'),'13 / 13');
    await click('.st-sections a[href="#sensor"]');
    await $('#stOutcomes').waitFor();
    assert.equal(await $('#stOutcomes .st-card').count(),3);
    assert.match(await read('#stTitle'),/The client exited successfully with no valid readings/);
    assert.match(await read('#stScope'),/also ran on QNX/);
    await $('#stReduce').focus();await page.keyboard.press('Enter');
    await check('minimal','#stRecover',true);
    assert.match(await read('#stScope'),/outside the recorded QNX suite/);
    assert.match(await read('#stEffect'),/exit 1 · 0 printed/);
    assert.equal(await $('#stTimeline button').count(),3);
    await click('#stRecover');assert.match(await read('#stEffect'),/exit 0 · 1 printed/);
    await check('recovery','#stRecover',true);
    await click('#stRecover');
    if(width===1440||width===390){
      const dir=join(root,label);mkdirSync(dir);
      const [file]=await Promise.all([page.waitForEvent('download'),click('#stHandoff')]);
      await file.saveAs(join(dir,'kit.zip'));
      execFileSync('unzip',['-q','kit.zip'],{cwd:dir});
      const load=name=>JSON.parse(readFileSync(join(dir,name),'utf8'));
      assert.deepEqual(load('request.json').replay,JSON.parse(readFileSync('climate/example.json','utf8')));
      const log=execFileSync(process.execPath,['review.mjs'],{cwd:dir,encoding:'utf8',timeout:60000});
      assert.match(log,/29753 cases per client matched/);
      const altered=load('return.json');altered.report.clients[1].stats.missed=0;
      await $('#stFile').setInputFiles({name:'edited.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(altered))});
      await $('#stNotice[data-error="true"]').waitFor();assert.match(await read('#stNotice'),/changed/);
      await $('#stFile').setInputFiles(join(dir,'return.json'));
      await $('#stNotice').filter({hasText:'89,259'}).waitFor();
      await check('return','#stSummary',true);
      assert.match(await read('#stSummary'),/12,800/);
      assert.match(await read('#stAudit'),/match the QNX 8 guest/);
      await page.reload();
      await $('#stContent').waitFor();
      await $('#stFile').setInputFiles(join(dir,'request.json'));
      await $('#stNotice').filter({hasText:'restored'}).waitFor();
      await $('#stFile').setInputFiles(join(dir,'return.json'));
      await $('#stNotice').filter({hasText:'89,259'}).waitFor();
      console.log('PASS',label,'catalog, clean patch, returned measurement, tampering, reload');
      await page.goto(pathToFileURL(join(dir,'Start-Here.html')).href);
      await check('reviewer','#fault3');
      assert.equal(await $('#save').isVisible(),false);
      await $('#fault3').selectOption('W');
      await check('pair','#cases .track',true);
      assert.match(await read('#agreement'),/6 of 6/);
      assert.equal(await $('#cases .cell').count(),12);
      const [reply]=await Promise.all([page.waitForEvent('download'),click('#save')]);
      await reply.saveAs(join(dir,'comparison.json'));
      await page.goto(origin+'/select.html#sensor');
      await $('#stContent').waitFor();
      await $('#stFile').setInputFiles(join(dir,'request.json'));
      await $('#stNotice').filter({hasText:'restored'}).waitFor();
      await $('#stFile').setInputFiles(join(dir,'comparison.json'));
      await check('returned-pair','#stPair',true);
      assert.match(await read('#stPairText'),/third consecutive failure/);
      await click('#stGood');
      assert.match(await read('#stPairText'),/reset the count/);
      const [kept]=await Promise.all([page.waitForEvent('download'),click('#stKeep')]);
      const output=join(dir,'kept');mkdirSync(output);
      await kept.saveAs(join(output,'retained.zip'));
      execFileSync('unzip',['-q','retained.zip'],{cwd:output});
      const recheck=execFileSync(process.execPath,['review.mjs','test','comparison.json','bounded.c'],{cwd:output,encoding:'utf8',timeout:60000});
      assert.match(recheck,/PASS recovery/);
      console.log('PASS',label,'offline browser return, paired tests and clean C rebuild');
    }
    await page.goto(pathToFileURL(resolve('QNX-Hub-Review.html')).href);
    await check('patch-review','#ipNext:enabled',true);
    assert.equal(await read('#ipSelection'),'Pull request #13');
    await click('#viewPicker > summary');
    await click('#tabs a[href="#samples"]');
    await check('samples','#sRows button');
    await click('#samples a[href="#sensor"]');await check('offline','#stReduce');
    await click('#stReduce');await click('#stRecover');assert.match(await read('#stEffect'),/exit 0/);
    await click('#stNative');await check('native','#sRows button');
    assert.equal(await read('#sName'),'SHT3x sensor');
    assert.match(await read('#sLines'),/L476/);
    assert.match(await read('#sLines'),/L588/);
    for(const [hash,selector] of [['compare','#cxResult'],['lcd-compare','#cxResult'],['play','#pgBody'],['regression','#rgContent'],
      ['checkouts','#rgSuiteRows'],['writes','#wOutcomes'],['restart','#r-cards'],['queue','#q-outcome'],['select','#fedit-16'],['patch','#swap'],['pulses','#pulse']]){
      await page.evaluate(h=>new Promise(done=>{addEventListener('hashchange',()=>done(),{once:true});location.hash=h}),hash);
      await check(hash,selector);
    }
    assert.deepEqual(errors,[]);assert.deepEqual(layout,[]);
    console.log('PASS',label,'sensor controls, offline navigation, layout and browser errors');
  }catch(e){
    console.error(label,page.url().slice(-120),JSON.stringify({errors,layout}).slice(0,2500));
    if(process.env.HUB_SCREENS)await page.screenshot({path:join(process.env.HUB_SCREENS,label+'-failed.png')}).catch(()=>{});
    throw e;
  }finally{await page.close()}
}
async function main(){
  const {hubServer}=await import('../lib/server.mjs');
  const root=mkdtempSync(join(tmpdir(),'hub-browser-'));
  const server=hubServer({registry:resolve('registry'),data:root});
  const failures=[];
  try{
    await new Promise((done,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',done)});
    const origin='http://127.0.0.1:'+server.address().port;
    for(const engine of [chromium,webkit]){
      const browser=await engine.launch();
      try{
        for(const width of [1440,768,390,320]){
          try{await journey(browser,width,origin,root)}
          catch(e){console.error(e);failures.push(engine.name()+'-'+width)}
        }
      }finally{await browser.close()}
    }
    assert.deepEqual(failures,[]);
  }finally{server.close();rmSync(root,{recursive:true,force:true})}
}
main().catch(e=>{console.error(e);process.exitCode=1});

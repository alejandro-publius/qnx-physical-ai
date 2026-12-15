// Optional Playwright acceptance check. Uses a clean browser profile and loopback only.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {join,resolve}=require('node:path');
const {pathToFileURL}=require('node:url');
const root=resolve(__dirname,'..');
const file=pathToFileURL(join(root,'QNX-Hub-Trace.html')).href;
const read=p=>fs.readFileSync(join(root,p));
const errors=[];
function watch(page) {
  page.setDefaultTimeout(4800);
  page.on('pageerror',err=>errors.push(page.url()+' '+err.stack.slice(0,550)));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,140))});
  page.on('request',r=>{if(!/^(file:|blob:|about:|data:|http:\/\/127\.0\.0\.1:)/.test(r.url()))errors.push(r.url())});
}
async function save(t,selector) {
  const [item]=await Promise.all([t.waitForEvent('download'),t.click(selector)]);
  return fs.readFileSync(await item.path());
}
async function verdict(t,name){
  assert.equal(await t.locator('.trVerdict h2').innerText(),name);
  assert(await t.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
}
(async()=>{
  const b=await chromium.launch({headless:true});
  let server;
  try{
    let result;
    for(const [width,height] of [[1440,900],[1280,720],[768,1024],[390,844],[320,700]]){
      const t=await b.newPage({viewport:{width,height},offline:true,acceptDownloads:true});watch(t);
      await t.goto(file);await verdict(t,'False alert');
      assert.equal(await t.selectOption('#trSource','0').then(s=>s[0]),'0');
      await t.click('.pathItem[data-stop="13"]');await verdict(t,'Receive R1');
      await t.click('#trNext');await verdict(t,'Send R5');
      await t.keyboard.press('ArrowRight');await verdict(t,'False alert');
      await t.selectOption('#trPolicy','1');await verdict(t,'False alert');
      await t.click('#trApply');await verdict(t,'Stale pulse rejected');
      assert.deepEqual(await t.locator('.tag b').allTextContents(),['Tag 0','Tag 1']);
      await t.click('#trRaw');
      await verdict(t,'Stale pulse rejected');
      const rows=await t.innerText('#trRows');
      assert(rows.includes('SND_PULSE')&&rows.includes('REC_PULSE')&&rows.includes('E 2 2 15 K 1 0 -1 5 1 1 0 0'));
      await t.click('#trApply');await verdict(t,'Real alert kept');
      await t.click('#trStart');
      const sources=['qnx-trace-1.json','qnx-trace-2.json','linux-queue.json'];
      for(let i=0;i<3;i++){
        await t.selectOption('#trSource',String(i));await verdict(t,'False alert');
        assert((await save(t,'#traceSave')).equals(read('evidence/'+sources[i])),sources[i]);
        if(width===1440){
          const count=await t.evaluate(()=>{
            let n=0;
            for(let i=0;i<4;i++)for(let j=0;j<3;j++)for(let k=1;k<=20;k++){
              state={case:i,policy:j,step:k}; transport();
              const rec=transportRun.rows[(i*3+j)*20+k-1],body=document.getElementById('trRows').textContent;
              if(!body.includes(rec.line)||rec.comm&&!body.includes(rec.comm))throw Error('Missing record '+rec.serial);
              n++;
            }
            return n;
          });assert.equal(count,240);await t.click('#trStart');
        }
      }
      await t.setInputFiles('#trFile',join(root,'evidence/qnx-trace-1.json'));
      await t.waitForFunction(()=>document.querySelector('#traceMsg').textContent.includes('Imported rows match'));
      const tampered=JSON.parse(read('evidence/qnx-trace-1.json'));
      tampered.events=tampered.events.replace('SND_PULSE','REC_PULSE');
      await t.setInputFiles('#trFile',{name:'changed.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(tampered))});
      await t.waitForFunction(()=>document.querySelector('#traceMsg').textContent.includes('Rejected'));
      await verdict(t,'False alert');
      await t.goto(file+'#evidence');await t.waitForSelector('#runPanel');
      assert(await t.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      if(width===1440){
        for(let i=0;i<2;i++){
          assert.deepEqual(await save(t,'[data-save-guest="'+i+'"]'),read('evidence/guest-'+(i+1)+'/qnx-all.txt'));
          assert.deepEqual(await save(t,'[data-receipt="'+i+'"]'),read('evidence/guest-'+(i+1)+'/receipt.json'));
        }
      }
      await t.click('#bootB');await t.waitForSelector('#trSource');assert.equal(await t.inputValue('#trSource'),'1');
      await t.click('#trApply');await t.click('#reviewLink');await t.click('#guest');await t.click('#accept');
      result=await save(t,'#export');
      assert.deepEqual(JSON.parse(result).focus,{sample:1,policy:2,step:15});
      assert.equal(JSON.parse(result).report,read('evidence/guest-1/qnx-all.txt').toString());
      console.log('PASS '+width+'×'+height+' offline, policy, kernel lines, three captures, export, import, rejection and guest regression.');
      await t.close();
    }
    const u=await b.newPage({offline:true});watch(u);await u.goto(file+'#review');
    await u.setInputFiles('#return',{name:'regression.json',mimeType:'application/json',buffer:result});
    await u.click('#accept');await u.click('#openSaved');await u.waitForSelector('#apply');
    assert.equal(await u.innerText('.verdict h2'),'Stale pulse rejected');
    await u.click('a[href="#transport"]');await u.waitForSelector('#trApply');await verdict(u,'Stale pulse rejected');
    await u.click('#trApply');await verdict(u,'Real alert kept');await u.close();
    console.log('PASS 720 event displays, two exact guest report and receipt downloads, fresh browser regression handoff.');
    if(fs.existsSync(join(root,'../lib/trace.mjs'))){
      const {hubServer}=await import(pathToFileURL(join(root,'../lib/server.mjs')));
      server=hubServer();
      await new Promise((res,rej)=>{server.on('error',rej);server.listen(0,'127.0.0.1',res)});
      const home='http://127.0.0.1:'+server.address().port;
      const t=await b.newPage();watch(t);
      await t.goto(home+'/priority.html');
      await t.waitForFunction(()=>document.getElementById('decision').textContent.trim().length>0);
      const before=await t.innerText('#decision');
      await t.click('#apply');assert.notEqual(await t.innerText('#decision'),before);
      assert((await save(t,'#receipt')).equals(read('../runtime/priority/host-all.txt')));
      await t.click('a[href="/trace.html"]');
      await t.waitForSelector('#trApply');await verdict(t,'False alert');
      await t.click('#trApply');await verdict(t,'Stale pulse rejected');
      await t.goto(home+'/trace.html#fifo');
      const review=t.frameLocator('#frame');
      await review.getByRole('heading',{name:'Would you merge this patch?'}).waitFor();
      await review.getByRole('button',{name:'Test past R553'}).click();
      await review.getByText('200 of 200 trials failed',{exact:true}).waitFor();
      await review.getByRole('button',{name:'Try reserved tickets'}).click();
      await review.getByText('All 200 trials passed',{exact:true}).waitFor();
      await t.close();
      console.log('PASS Hub server, trace link, script policy, interactive repair and embedded FIFO.');
    }
    assert.deepEqual(errors,[]);
    console.log('PASS no page exceptions, browser errors or off-device requests.');
  }finally{if(server)server.close();await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});

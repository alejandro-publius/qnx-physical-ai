// Optional UI checks using installed Playwright Chromium and WebKit builds.
const {chromium,webkit}=require('playwright'),assert=require('node:assert/strict');
const {join}=require('node:path'),{pathToFileURL}=require('node:url');
const {mkdtempSync,readFileSync,rmSync}=require('node:fs'),{tmpdir}=require('node:os');
const dir=mkdtempSync(join(tmpdir(),'lcd-view-')),root=join(__dirname,'..');
const url=file=>pathToFileURL(file).href,src=url(join(root,'QNX-Hub-Review.html'));
const saved=join(root,'lcd/examples/write194.json');
const example=readFileSync(saved,'utf8');
// Start from a reopened file, where the original recording is already in the HTML.
async function checkReplayIsolation(p,prefix){
 const field=name=>p.locator('meta[name="'+name+'"]').getAttribute('content');
 const reopen=async(selector,label)=>{
   const [download]=await Promise.all([p.waitForEvent('download'),p.click(selector)]);
   const file=join(dir,prefix+'-'+label+'.html');
   await download.saveAs(file);
   await p.goto(url(file));
 };
 assert.equal(await field('lcd-replay'),'194/write');
 assert.deepEqual(JSON.parse(Buffer.from(await field('lcd-native'),'base64')),JSON.parse(example));
 await p.click('#viewPicker > summary');await p.click('#tabs a[href="#restart"]');
 await p.selectOption('#r-boot','1');
 await p.selectOption('#r-path','QC');
 await reopen('#r-share','recovery');
 await p.waitForSelector('#restart');
 assert.equal(await p.inputValue('#r-boot'),'1');
 assert.equal(await p.inputValue('#r-path'),'QC');
 assert.equal(await field('lcd-replay'),'','Recovery export retained an LCD selection');
 assert.ok(!(await field('lcd-native')),'Recovery export retained an LCD result');
 await p.click('#viewPicker > summary');await p.click('#tabs a[href="#samples"]');
 await p.click('#wJump');
 await p.waitForSelector('#wOutcomes b');
 assert.equal(await p.inputValue('#wAt'),'44');
 await p.setInputFiles('#wFile',saved);
 await p.waitForFunction(()=>document.querySelector('#wReturn').textContent.includes('12 / 12'));
 await reopen('#wSave','lcd');
 await p.waitForFunction(()=>document.querySelector('#wReturn').textContent.includes('12 / 12'));
 assert.ok(!(await field('r-session')),'LCD export retained a recovery session');
 assert.equal(await p.inputValue('#wAt'),'194');
}
async function test(browser,name,width){
 const p=await browser.newPage({viewport:{width,height:900},acceptDownloads:true});
 const errors=[];p.setDefaultTimeout(6500);
 p.on('pageerror',e=>errors.push(e.message.slice(0,170)));
 p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,170))});
 await p.route(/^https?:/i,r=>{errors.push('unexpected network request');return r.abort()});
 const label=id=>p.innerText('#w'+id),click=id=>p.click('#w'+id);
 const fits=async()=>assert.deepEqual(await p.evaluate(()=>[document.documentElement,...document.querySelectorAll('#writes button,#writes .w-card,#writes .w-columns,#writes pre,#tabs')]
  .filter(n=>n.clientWidth && n.scrollWidth>n.clientWidth+3).map(n=>[n.id,n.scrollWidth,n.clientWidth])),[]);
 await p.goto(src+'#samples');await click('Jump');await p.waitForSelector('#wOutcomes b');
 assert.match(await label('Title'),/7,750/);assert.match(await label('Origin'),/2 AND 4/);
 await fits();await click('View');assert.match(await label('Raw'),/L35   stop 44 0 LCD 44/);await fits();await click('Hide');
 for(const [scenario,returns] of [['clean',['0','0','0']],['close',['1','1','1']],['dual',['1','1','1']]]){
   await p.selectOption('#wScenario',scenario);
   assert.deepEqual(await p.locator('#wOutcomes>div b:first-of-type').allTextContents(),returns);await fits();
 }
 await p.click('[data-write="7794"]');assert.match(await label('Title'),/final write/);
 await p.fill('#wAt','194');await p.press('#wAt','Enter');assert.match(await label('Origin'),/APPLICATION/);
 assert.match(await label('Instruction'),/0x21/);
 await p.setInputFiles('#wFile',{name:'wrong.json',mimeType:'application/json',buffer:Buffer.from(example.replace('stop 194 0 LCD 194','stop 194 0 LCD 195'))});
 await p.waitForFunction(()=>document.querySelector('#wReturn').textContent.includes('Row 6'));
 await p.setInputFiles('#wFile',saved);
 await p.waitForFunction(()=>document.querySelector('#wReturn').textContent.includes('12 / 12'));
 assert.match(await label('Origin'),/RETURNED/);await fits();
 const [d]=await Promise.all([p.waitForEvent('download'),click('Save')]);
 const file=join(dir,name+width+'.html');await d.saveAs(file);await p.goto(url(file));
 await p.waitForFunction(()=>document.querySelector('#wReturn').textContent.includes('12 / 12'));
 assert.match(await label('Title'),/7,600/);await click('View');assert.match(await label('Raw'),/returned test block/);
 await fits();await click('Hide');await click('Next');assert.match(await label('Origin'),/APPLICATION/);
 if(width===1440||width===390)await checkReplayIsolation(p,name+width);
 await p.click('#writes a[href="#samples"]');await p.waitForSelector('#sRows');
 assert.deepEqual(errors,[]);await p.close();console.log('PASS',name,width);
}
(async()=>{try{
  for(const engine of [chromium,webkit]){
    const b=await engine.launch();try{for(const w of [1440,1024,768,390,320])await test(b,engine.name(),w)}finally{await b.close()}
  }
}finally{rmSync(dir,{recursive:true,force:true})}})().catch(e=>{console.error(e);process.exitCode=1});

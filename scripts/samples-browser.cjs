// Run with Playwright and its Chromium and WebKit binaries installed. No network is used.
const {chromium,webkit}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path');
const {mkdtempSync,readFileSync,rmSync}=require('node:fs'),{pathToFileURL}=require('node:url');
const {execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),dir=mkdtempSync(path.join(require('node:os').tmpdir(),'sample-browser-'));
const src=pathToFileURL(path.join(root,'QNX-Hub-Review.html')).href;
const here=path.join(root,'twins/bench/i2c/recovery');
async function run(engine,width){
 const b=await engine.launch(),errors=[];
 try{
   const page=await b.newPage({viewport:{width,height:930},acceptDownloads:true});
   page.setDefaultTimeout(7000);
   await page.route(/^https?:/i,route=>route.abort());
   page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('network')});
   page.on('pageerror',e=>errors.push(e.message));page.on('console',e=>{if(e.type()==='error')errors.push(e.text().slice(0,150))});
   const text=s=>page.textContent(s),click=s=>page.click(s);
   const fits=async()=>assert.deepEqual(await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('#tabs,#tabs a,#samples button,#samples .s-card,#samples .s-column')].filter(n=>n.clientWidth && n.scrollWidth>n.clientWidth+3).map(n=>[n.id,n.scrollWidth,n.clientWidth])),[]);
   await page.goto(src+'#samples');await page.waitForSelector('#sRows button');
   assert.equal(await text('#sCount'),'3 of 7 report');await fits();
   if(process.env.HUB_SCREEN && width===1440 && engine===chromium)await page.screenshot({path:process.env.HUB_SCREEN,clip:{x:0,y:0,width:1440,height:760}});
   for(const [rev,n] of [[0,0],[32,0],[63,7],[33,3]]){
     await click('[data-s-base="'+rev+'"]');
     assert.equal(await text('#sCount'),n+' of 7 report');
   }
   const raw=readFileSync(path.join(here,'apps.txt'),'utf8').split('\n');
   for(const [i,id] of [1,5,6,2,4,7,8].entries()){
     const target='[data-app="'+id+'"]';
     await click(target);
     assert.equal(await text('#sMask'),'Mask '+[33,33,33,35,37,41,49][i]);
     assert.equal(await text('#sLines code:first-of-type'),raw[465+i*2]);
     for(const bit of await page.locator('#sEdits button').evaluateAll(xs=>xs.map(x=>x.dataset.bit))){
       const btn='#sEdits [data-bit="'+bit+'"]';await click(btn);
       assert(await page.isDisabled('#sDownload'));
       assert.match(await text('#sVerdict'),bit==='32'?/Lock busy/:/exit 0/);
       await click(btn);
     }
     assert(await page.isEnabled('#sDownload'));await fits();
   }
   await click('[data-app="2"]');
   const download=async()=>{
     const [d]=await Promise.all([page.waitForEvent('download'),click('#sDownload')]);
     const file=path.join(dir,d.suggestedFilename());await d.saveAs(file);
     const unpack=key=>execFileSync('unzip',['-p',file,key],{encoding:'utf8'});
     assert.match(unpack('change.patch'),/if \(smbus_cleanup\(BUS\)\) return 1/);
     return JSON.parse(unpack('request.json'));
   };
   const a=await download();assert.equal(a.cpus,2);
   await click('#sFour');await page.waitForFunction(()=>document.querySelector('#sReplay').textContent.includes('FIFO'));
   assert.match(await text('#sReplay'),/88\/88 rows/);assert.match(await text('#sToken'),new RegExp(a.token.slice(0,12)));
   await click('#sTwo');await page.waitForFunction(()=>document.querySelector('#sReplay').textContent.includes('2 vCPU'));
   await page.setInputFiles('#sRecord',path.join(here,'evidence/four.json'));await page.waitForFunction(()=>document.querySelector('#sReplay').textContent.includes('FIFO'));
   await fits();
   await page.setInputFiles('#sRecord',{name:'wrong.json',mimeType:'application/json',buffer:Buffer.from(readFileSync(path.join(here,'evidence/two.json'),'utf8').replace('35 37 1 APP 2 7794 9 -4 1','35 37 1 APP 2 7794 9 -4 0'))});
   await page.waitForFunction(()=>document.querySelector('#sReplay').textContent.includes('app return'));
   await page.selectOption('#sCPU','4');const second=await download();assert.equal(second.cpus,4);assert.notEqual(a.token,second.token);
   const record=JSON.parse(readFileSync(path.join(here,'evidence/two.json'),'utf8'));
   await page.setInputFiles('#sBuild',{name:'build.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(record.build))});
   await page.waitForFunction(()=>document.querySelector('#sFeedback').textContent.includes('different request'));
   await page.goto(src+'#restart');await page.waitForSelector('#r-cards');await page.goto(src+'#samples');await page.waitForSelector('#sRows');
   assert.deepEqual(errors,[]);console.log('PASS samples',engine.name(),width);
 }finally{await b.close()}
}
(async()=>{try{
 for(const engine of [chromium,webkit])for(const width of [1440,980,390,320])await run(engine,width);
}finally{rmSync(dir,{recursive:true,force:true})}})().catch(e=>{console.error(e);process.exitCode=1});

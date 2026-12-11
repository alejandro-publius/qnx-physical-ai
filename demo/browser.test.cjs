/* Optional local test. Set PLAYWRIGHT_MODULE and CHROME_PATH if not installed in this project. */
'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 const b=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}),args:['--disable-background-networking']});
 try{
  const ctx=await b.newContext({offline:true,viewport:{width:1160,height:870}});
  const page=await ctx.newPage(); const errors=[],remote=[];
  page.on('pageerror',x=>errors.push(String(x)));page.on('request',x=>{if(/^https?:/.test(x.url()))remote.push(x.url());});
  await page.goto(pathToFileURL(path.resolve(__dirname,'index.html')).href);
  const verdict=async lane=>(await page.locator('[data-testid=lane-'+lane+'] b').innerText());
  const step=()=>page.getByRole('button',{name:'Step',exact:true}).click();
  assert.equal(await verdict('A'),'CONTINUE');assert.equal(await verdict('B'),'CONTINUE');
  await page.getByRole('button',{name:'Stall feed'}).click();
  assert.equal(await verdict('A'),'HOLD');assert.equal(await verdict('B'),'HOLD');
  await step();assert.equal(await verdict('A'),'CONTINUE');assert.equal(await verdict('B'),'HOLD');
  if(process.env.SNAPSHOT_DIR){await page.screenshot({path:path.join(process.env.SNAPSHOT_DIR,'parcel-stall-desktop.png'),fullPage:true});}
  await step();assert.equal(await verdict('B'),'HOLD');
  await page.getByRole('button',{name:'Restart sensor'}).focus();await page.keyboard.press('Enter');
  assert.equal(await verdict('B'),'HOLD');await step();assert.equal(await verdict('B'),'HOLD');await step();assert.equal(await verdict('B'),'CONTINUE');
  await page.locator('summary').click();assert.equal(await page.locator('#trace tr').count(),8);
  const download=page.waitForEvent('download');await page.locator('#download').click();assert.equal((await download).suggestedFilename(),'parcel-sentinel-observations.csv');
  await page.getByRole('button',{name:'Reset replay'}).click();await page.locator('summary').click();
  for(let i=0;i<10;i++)await step();assert.equal(await page.locator('#step').isDisabled(),true);
  assert.match(await page.locator('#stepTitle').innerText(),/Both lanes finish/);
  await page.locator('#play').click();assert.match(await page.locator('#stepTitle').innerText(),/One fresh/);
  await page.getByRole('button',{name:'Pause'}).click();
  for (const width of [320,390,768,1440]){
   await page.setViewportSize({width,height:844});
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'Viewport overflow at '+width);
  }
  await page.setViewportSize({width:390,height:844});await page.emulateMedia({reducedMotion:'reduce'});await page.locator('#reset').click();
  await page.locator('#stall').click();await step();assert.equal(await page.locator('.parcel').first().evaluate(e=>getComputedStyle(e).transitionDuration),'0s');
  if(process.env.SNAPSHOT_DIR){await page.screenshot({path:path.join(process.env.SNAPSHOT_DIR,'parcel-stall-mobile.png'),fullPage:true});}
  await page.locator('summary').click();
  const fs=require('node:fs');
  const receipt=fs.readFileSync(path.join(__dirname,'host-verdicts.csv'),'utf8');
  await page.locator('#receipt-file').setInputFiles(path.join(__dirname,'host-verdicts.csv'));
  await page.locator('#load-receipt').click();await page.waitForFunction(()=>!document.querySelector('#receipt-note').hidden);
  assert.match(await page.locator('#receipt-note').innerText(),/12\/12 verdicts agree/);
  assert.equal(await verdict('B'),'HOLD');await step();assert.equal(await verdict('B'),'CONTINUE');
  const modified=receipt.replace('1,1,1,HOLD,recovering','1,1,1,CONTINUE,alternative');
  await page.locator('#receipt-file').setInputFiles({name:'disagreement.csv',mimeType:'text/csv',buffer:Buffer.from(modified)});
  await page.locator('#load-receipt').click();
  await page.waitForFunction(()=>document.querySelector('#receipt-note').textContent.includes('disagreement.csv'));
  assert.equal(await verdict('B'),'CONTINUE');assert.match(await page.locator('#stepCopy').innerText(),/disagree/);
  assert.equal(await page.locator('#stall').isDisabled(),true);
  const wrongIds=receipt.replace('1,1,1,HOLD','250,1,1,HOLD');
  await page.locator('#receipt-file').setInputFiles({name:'unrelated.csv',mimeType:'text/csv',buffer:Buffer.from(wrongIds)});
  await page.locator('#load-receipt').click();await page.waitForFunction(()=>document.querySelector('#receipt-feedback').textContent.includes('No ordered ID match'));
  await page.locator('#reset').click();assert.equal(await page.locator('#receipt-note').isHidden(),true);
  assert.deepEqual(errors,[]);assert.deepEqual(remote,[]);
  console.log('PASS: direct file:// with network offline; both hold on gap and diverge on stale packet; explicit restart + 2 fresh samples; keyboard; replay; export; four viewport widths; reduced motion; actual host receipt, discrepant receipt, rejected mismatched ID, and zero page errors/HTTP requests.');
 } finally {await b.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});

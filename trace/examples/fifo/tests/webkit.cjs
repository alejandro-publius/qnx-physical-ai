const {chromium,webkit}=require('playwright-core'), assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
(async()=>{
 for(const engine of [webkit,chromium]){
  const b=await engine.launch({headless:true});
  try{
   for(const width of [1440,390]){
    const page=await b.newPage({offline:true,viewport:{width,height:850}});
    let errors=[];page.on('pageerror',x=>errors.push(x.message));
    page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('network')});
    page.setDefaultTimeout(4000);
    await page.goto(pathToFileURL(process.cwd()+'/QNX-Hub-Replay.html').href);
    const press=id=>page.locator('#'+id).click();
    const check=async(id,text)=>assert((await page.locator('#'+id).textContent()).includes(text));
    await check('outcome','False alert');
    await press('boundary');await check('outcome','Correct decision');
    await press('boundary');await press('repair');await check('aggregate','64/64');
    await page.locator('[data-ms="3"]').click();await check('timeLine','Late');
    await press('handoff');await check('gateResult','0 of 64');
    await press('withLimit');await check('gateResult','16 of 96');
    await press('close');await press('fifoMode');await press('go');await check('decision','False alert');
    await press('go');await check('decision','Pulse ignored');await press('go');await check('decision','Valid alert');
    assert(await page.evaluate(()=>innerWidth>=document.documentElement.scrollWidth));assert.deepEqual(errors,[]);
    console.log('PASS',engine.name(),b.version(),width);await page.close();
   }
  }finally{await b.close()}
 }
})().catch(e=>{console.error(e.message);process.exitCode=1});

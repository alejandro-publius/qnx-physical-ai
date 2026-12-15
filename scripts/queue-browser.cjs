// Developer test. Install Playwright and its two browsers separately.
const {chromium,webkit}=require('playwright');
const {strict:assert}=require('node:assert');
const {pathToFileURL}=require('node:url');
const {join}=require('node:path');
const {tmpdir}=require('node:os');
const {mkdtempSync,rmSync,readFileSync,writeFileSync,mkdirSync}=require('node:fs');
const {spawnSync}=require('node:child_process');
const src=pathToFileURL(join(__dirname,'..','QNX-Hub-Review.html')).href;
const dir=mkdtempSync(join(tmpdir(),'hub-ui-'));
const errors=[];
(async()=>{
 for(const engine of [chromium,webkit]){
  const b=await engine.launch();
  try{
   for(const width of [1440,1024,820,390,320]){
    const t=await b.newPage({viewport:{width,height:910},acceptDownloads:true});
    t.on('pageerror',e=>errors.push(e.message));t.setDefaultTimeout(6000);
    await t.route(/^https?:/i,r=>{errors.push(r.request().url());return r.abort()});
    await t.goto(src+'#queue');
    await t.waitForSelector('#q-title');
    const fits=async()=>assert(await t.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),engine.name()+' '+width);
    const counts=()=>t.locator('.q-scene .q-count').allTextContents();
    assert.equal(await t.locator('#q-tables button').count(),75);
    assert.deepEqual(await counts(),['1 ticket queued','2 tickets queued']);await fits();
    await t.click('[data-policy="0"]');
    assert.deepEqual(await counts(),['0 tickets queued','1 ticket queued']);
    await t.focus('[data-policy="3"]');await t.keyboard.press('Enter');
    assert.deepEqual(await counts(),['1 ticket queued','1 ticket queued']);
    for(const p of [2,4]){
      await t.click('[data-policy="'+p+'"]');
      assert.deepEqual(await counts(),['1 ticket queued','2 tickets queued']); await fits();
    }
    await t.selectOption('#q-boot','1');
    assert.match(await t.innerText('#q-tag'),/137/);
    await t.click('#q-explore');await t.click('[data-mode="3"][data-path="AAA"]');
    assert.match(await t.innerText('#q-tally'),/1 job · no reply/);
    await t.click('#q-serial summary');
    assert.match(await t.innerText('#q-line'),/JOB 3 AAA 137/);await fits();
    await t.click('#q-smallest');assert.match(await t.innerText('#q-line'),/JOB 1 ACC 137/);
    await t.click('#q-try summary');await fits();
    if(width===1440){
      const dest=join(dir,engine.name());mkdirSync(dest);
      async function save(button,path){
        const [file]=await Promise.all([t.waitForEvent('download'),t.click(button)]);
        await file.saveAs(join(dest,path));
      }
      await save('#q-save','run.txt');await save('#q-download','kit.zip');
      const proc=(bin,args,expected=0)=>{
        const r=spawnSync(bin,args,{cwd:dest,encoding:'utf8',timeout:30000});
        assert.equal(r.status,expected,r.stderr+r.stdout);
      };
      proc('unzip',['-q','kit.zip']);proc(process.execPath,['check.mjs','--id','137']);
      const header=readFileSync(join(dest,'policy.h'),'utf8');
      writeFileSync(join(dest,'candidate.h'),header.replace('policy == REKEY ?', '(policy == REKEY || policy == KEEP) ?'));
      proc(process.execPath,['gate.mjs','candidate.h'],1);
      const data=readFileSync(join(dest,'run.txt'),'utf8');
      writeFileSync(join(dest,'wrong.txt'),data.replace('3,-3,-4','3,0,-4'));
      await t.reload();
      for(const [file,expected] of [['run.txt',/75 QNX cases match/],['wrong.txt',/Could not verify/],
        ['review.json',/Host results match/],['review-gate.json',/1,920 of 3,600 host cases failed/]]){
        await t.setInputFiles('#q-file',join(dest,file));
        await t.waitForFunction(s=>new RegExp(s).test(document.querySelector('#q-feedback').textContent),expected.source);
      }
      await t.click('#q-feedback button');assert.match(await t.innerText('#q-focus'),/Keep the ID/);
    }
    await t.click('#viewPicker > summary');await t.click('#tabs a[href="#select"]');await t.waitForSelector('#fedit-16');await t.click('#viewPicker > summary');await t.click('#tabs a[href="#queue"]');
    await t.waitForSelector('#q-title');await fits();await t.close();
    console.log('OK',engine.name(),width);
   }
  }finally{await b.close()}
 }
 assert.deepEqual(errors,[]);
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>rmSync(dir,{recursive:true,force:true}));

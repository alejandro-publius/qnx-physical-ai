const {chromium,webkit}=require('playwright');
const {pathToFileURL}=require('node:url'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'hub-recovery-browser-')),abs=s=>path.resolve(s),url=s=>pathToFileURL(abs(s)).href,base=url(path.join(__dirname,'../QNX-Hub-Review.html'));
const {spawnSync}=require('node:child_process');
const code=path.join(__dirname,'../continuity');
function start(){
 for(const [key,args,want] of [['good',[],0],['bad',['--candidate',path.join(code,'late.h')],1],['short',['--candidate',path.join(code,'late.h'),'--case','QC'],1]]){
   const cwd=path.join(dir,key);fs.mkdirSync(cwd);
   const proc=spawnSync(process.execPath,[path.join(code,'check.mjs'),...args],{cwd,encoding:'utf8',timeout:90000});
   assert.equal(proc.status,want,proc.stderr)
 }
}
async function audit(engine,type){
 const browser=await engine.launch();
 try{
 for(const w of [1440,390,320,820,1024]){
  const page=await browser.newPage({viewport:{width:w,height:w>900?960:840},offline:type==='chromium',reducedMotion:'reduce',acceptDownloads:true});
  await page.route(/^https?:/,r=>r.abort());
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message.slice(0,230)));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,580))});
  page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('network')});
  page.setDefaultTimeout(4000);
  const open=async file=>{await page.goto(file);await page.locator('#r-cards .r-slot').first().waitFor()};
  const click=s=>page.locator(s).first().click(), read=s=>page.locator(s).first().textContent();
  const expectCounts=async n=>assert.deepEqual((await page.locator('.r-result').allTextContents()).map(s=>+s.split(' ')[0]),n);
  const upload=async name=>{await page.locator('#r-file').setInputFiles(name);await page.waitForFunction(()=>!!document.querySelector('#r-verified').dataset.state)};
  const check=async label=>{const issues=await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('#tabs,#restart,#restart button,#restart .r-slot,#restart pre,.r-export')].filter(x=>x.offsetWidth&&x.scrollWidth>x.clientWidth+3).map(x=>[x.id,x.className,x.scrollWidth-x.clientWidth]));assert.deepEqual(issues,[],label+' layout at '+w);assert.deepEqual(errors,[])};
  const save=async(s,n)=>{const [d]=await Promise.all([page.waitForEvent('download'),click(s)]);const file=path.join(dir,type+w+'-'+n);await d.saveAs(file);return file};
  await open(base+'#restart');
  await expectCounts([0,2,1]);await check('opening');
  assert.equal(await page.locator('.r-cell').count(),255);
  await click('[data-case="IC"]');await expectCounts([0,1,1]);await click('[data-case="QC"]');await expectCounts([1,2,1]);await click('[data-case="C"]');await expectCounts([1,1,1]);
  await page.selectOption('#r-path','QQQC');await expectCounts([1,4,1]);await check('quad');
  await page.selectOption('#r-path','TQC');
  await click('[data-step="0"]');await expectCounts([0,0,0]);await click('[data-step="1"]');await expectCounts([0,1,1]);
  await page.selectOption('#r-boot','1');await expectCounts([0,2,1]);assert.match(await read('#r-coords'),/137/);
  await click('#r-source summary');await check('source');assert.match(await read('#r-rowdata'),/CASE 2 TQC 137/);
  if([1440,390].includes(w)){
    const f=await save('#r-share','native.html');
    await open(url(f));assert.match(await read('#r-coords'),/137/);await expectCounts([0,2,1]);
    await save('#r-kit','download.zip');await save('#r-learn','lesson.html');
    await upload(path.join(dir,'bad/recovery.json'));await page.waitForFunction(()=>document.querySelector('#r-coords').textContent.includes('QC')&&document.querySelector('#r-badge').textContent.includes('Host'));
    await expectCounts([1,2,2]);await check('bad');
    assert.match(await read('#r-context'),/35 of 85 failed/);
    const ret=await save('#r-share','saved.html');
    await open(url(ret));await expectCounts([1,2,2]);
    assert.match(await read('#r-context'),/35 of 85 failed/);
    await click('#r-source summary');const note=await save('#r-note','review.txt');assert.match(fs.readFileSync(note,'utf8'),/Duplicate job/);
    await upload(path.join(dir,'good/recovery.json'));await page.waitForFunction(()=>document.querySelector('#r-context').textContent.includes('0 of 85 failed'));await expectCounts([1,2,1]);
    await upload(path.join(dir,'short/recovery.json'));await page.waitForFunction(()=>document.querySelectorAll('.r-cell').length===3);await check('short');
    await upload(path.join(__dirname,'../continuity/native.txt'));await page.waitForFunction(()=>document.querySelector('#r-context').textContent.startsWith('Imported QNX'));
    await page.locator('#r-file').setInputFiles({name:'invalid.json',mimeType:'application/json',buffer:Buffer.from('{"a":123}')});
    await page.waitForFunction(()=>document.querySelector('#r-verified').dataset.state==='error');await expectCounts([1,2,1]);
    await page.selectOption('#r-boot','0');await click('[data-case="TQC"]');
  
  }
  for(const [tab,selector] of Object.entries({queue:'#queue',select:'#finder',patch:'#legacy',pulses:'#pulse',restart:'#restart'})){
    await page.click('#viewPicker > summary');await click('#tabs a[href="#'+tab+'"]');await page.locator(selector).waitFor({state:'visible'});await page.waitForTimeout(60);
  }
  await check('tabs');
  console.log('PASS',type,w);await page.close()
 }
 }finally{await browser.close()}
}
(async()=>{try{start();for(const [e,t] of [[chromium,'chromium'],[webkit,'webkit']])await audit(e,t)}finally{fs.rmSync(dir,{recursive:true,force:true})}})().catch(e=>{console.error(e.stack);process.exit(1)});

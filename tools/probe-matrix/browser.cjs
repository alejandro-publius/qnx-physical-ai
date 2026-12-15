// Exercise the complete offline file as well as the live Hub without network access.
const {chromium,webkit}=require('playwright');
const assert=require('node:assert/strict');
const {join,resolve}=require('node:path');
const {pathToFileURL}=require('node:url');
const {mkdtempSync,readFileSync,rmSync}=require('node:fs');
const {tmpdir}=require('node:os');

async function exercise(browser, width, origin) {
  const tag = browser.browserType().name() + '-' + width + (origin?'-web':'-offline');
  const page = await browser.newPage({
    viewport:{width, height:width<500?844:900}, acceptDownloads:true, reducedMotion:'reduce'
  });
  const issues = [];
  page.setDefaultTimeout(18000);
  page.on('pageerror',e=>issues.push(e.message.slice(0,180)));
  page.on('console',m=>{if(m.type()==='error')issues.push(m.text().slice(0,150));});
  await page.route(/^https?:/,route=>{
    const r=route.request();
    if (origin && new URL(r.url()).origin===origin &&
        !/local-name|private_value/.test(r.url()+' '+r.postData())) return route.continue();
    issues.push('Unexpected external request or local data in request');
    return route.abort();
  });
  const $ = s=>page.locator(s), click = s=>$(s).click();
  async function check(label) {
    const overflow = await page.evaluate(()=>[
      document.documentElement, ...document.querySelectorAll('dialog[open],.tm-bar,.tm-actions button,.tm-col,.probe-timing,.tm-settings')
    ].filter(n=>n.clientWidth && n.scrollWidth>n.clientWidth+2).map(n=>[n.className,n.clientWidth,n.scrollWidth]));
    assert.deepEqual(overflow,[],tag+' '+label+' '+JSON.stringify(overflow));
    // Playwright 1.56 injects an inline rule to capture WebKit screenshots.
    // Keep the layout and console checks in both engines with the site's CSP.
    if (process.env.HUB_SCREENS && browser.browserType()===chromium)
      await page.screenshot({caret:'initial',path:join(process.env.HUB_SCREENS, 'timing-'+tag+'-'+label+'.png')});
  }
  const upload = async (selector,file) => {
    const [picker]=await Promise.all([page.waitForEvent('filechooser'), click(selector)]);
    await picker.setFiles(file);
  };
  const counts = () => $('.tm-col span').allTextContents();
  const open = () => click('.home-match');
  const start=origin || pathToFileURL(resolve('QNX-Hub-Guided-Tour.html')).href+'?tool=workspace#home';
  await page.goto(start);
  await open();
  await check('pick');
  await click('#drop [data-act="example"]');
  await $('#tm-limit').waitFor();
  assert.equal(await $('.tm-bar').count(),10);
  assert.deepEqual(await counts(),['5/5 met','3/5 met']);
  assert.equal(await $('#tm-probe').inputValue(),'ipc');
  await check('example');
  await click('[data-timing="7"]');
  assert.match(await $('.tm-detail').textContent(),/2 vCPUs · Run 4 .*192\.436/s);
  await $('#tm-limit').fill('192.436');
  assert.deepEqual(await counts(),['5/5 met','5/5 met']);
  await $('#tm-limit').fill('192.435');
  assert.deepEqual(await counts(),['5/5 met','4/5 met']);
  await $('#tm-limit').fill('0.0001');
  assert(await $('#tm-save').isDisabled() && await $('#tm-use').isDisabled());
  await check('error');
  await $('#tm-probe').selectOption('pulse');
  assert.equal(await $('#tm-limit').inputValue(),'10');
  await click('#tm-reset');
  await upload('#drop [data-act="select-code"]',{
    name:'local-name.c', mimeType:'text/plain', buffer:Buffer.from('void f(){ MsgSend(0,private_value,0,0,0); MsgSendPulse(1,2,3,4); }')
  });
  await $('.code-hit').first().waitFor();
  await page.waitForFunction(()=>document.querySelector('.code-hit').textContent.includes('local-name.c'));
  await $('#tm-limit').fill('70.009');
  const [download]=await Promise.all([page.waitForEvent('download'), click('#tm-save')]);
  const saved=readFileSync(await download.path(),'utf8');
  assert.doesNotMatch(saved,/local-name|private_value|MsgSend/);
  assert.equal(JSON.parse(saved).budgetNs,70009);
  await page.reload();
  await open();
  const load = data => upload('[data-act="open-timing"]',{
    name:'probe.json',mimeType:'application/json',buffer:Buffer.from(data)
  });
  await load(saved.replace('192436','192437'));
  await $('#dialog .alert:visible').waitFor();
  assert.match(await $('#dialog .alert').innerText(), /differs from the two QNX recordings/);
  assert.equal(await $('#tm-use').count(),0);
  await load(saved);
  await $('#tm-limit').waitFor();
  assert.equal(await $('#tm-limit').inputValue(),'70.009');
  await check('return');
  await click('#tm-use');
  await $('[data-limit="ipc"]').waitFor();
  assert.equal(await $('[data-limit="ipc"]').inputValue(),'70009');
  assert.equal(await $('[data-limit="pulse"]').inputValue(),'');
  assert.equal(await $('[data-limit]').count(),2);
  await check('workflow');
  assert.deepEqual(issues,[]);
  await page.close();
  console.log('PASS',tag,'· scan, both limits, check a saved comparison and carry one budget into a draft');
}

(async()=>{
  const {hubServer} = await import('../../lib/server.mjs');
  const dir = mkdtempSync(join(tmpdir(),'hub-timings-'));
  const server = hubServer({registry:resolve('registry'),data:dir});
  try {
    await new Promise((yes,no)=>server.once('error',no).listen(0,'127.0.0.1',yes));
    const local='http://127.0.0.1:'+server.address().port;
    for(const engine of [chromium,webkit]){
      const browser = await engine.launch();
      try {
        for(const [width,origin] of [[1320,local],[390,local],[1320,null],[320,null]])
          await exercise(browser,width,origin);
      } finally {await browser.close();}
    }
  } finally {server.close();rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});

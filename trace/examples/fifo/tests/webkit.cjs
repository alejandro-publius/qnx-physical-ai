// Run with Chromium and WebKit from Playwright. Abort all external requests.
// WebKit's simulated offline flag can also block file: navigation on Linux.
const {chromium,webkit} = require('playwright-core');
const assert = require('node:assert/strict');
const {pathToFileURL} = require('node:url');
const {join} = require('node:path');
const {mkdtempSync, readFileSync, writeFileSync, rmSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {spawnSync} = require('node:child_process');
const file = pathToFileURL(join(__dirname,'../QNX-Hub-Replay.html')).href;

async function checkPage(browser, width, dir, boots) {
  const errors = [];
  const page = await browser.newPage({viewport:{width,height:850}, acceptDownloads:true,
    reducedMotion:width < 1000?'reduce':'no-preference'});
  page.on('pageerror',x=>errors.push(x.message));
  await page.route(/^https?:/i, route=>{errors.push(route.request().url()); return route.abort()});
  page.setDefaultTimeout(6500);
  await page.goto(file);
  const press = id=>page.locator('#'+id).click();
  const check = async(id,text)=>{
    const actual = await page.locator('#'+id).textContent();
    assert(actual.includes(text),id+' expected '+text+' in '+actual);
  };
  const fits = async()=>assert(await page.evaluate(()=>innerWidth>=document.documentElement.scrollWidth));
  const download = async id=>{
    const [d] = await Promise.all([page.waitForEvent('download'),press(id)]);
    return readFileSync(await d.path(),'utf8');
  };
  const fixture = async code=>{
    writeFileSync(join(dir,'pair.c'),code);
    const built = spawnSync(process.env.CC || 'cc',['-Wall','-Wextra','-Werror','-std=c11','pair.c','-o','pair'],{cwd:dir});
    assert.equal(built.status,0,built.stderr.toString());
    return spawnSync(join(dir,'pair'),[],{cwd:dir,encoding:'utf8',timeout:3000});
  };
  await fits(); await check('rulingTitle','All 64 checks passed');
  await page.click('[data-guard="8"]'); await check('rulingTitle','4 of 64');
  await press('reviewAction'); await check('decisionLine','R41 rejected');
  await press('reviewAction');
  await page.getByText('200 of 200 trials failed',{exact:true}).waitFor();
  await check('decisionLine','R41 accepted'); await check('decisionLine','R1065 kept');
  await fits(); assert.equal(await page.locator('[data-trial]').count(),200);
  await press('stepBack'); await check('decisionLine','R41 rejected');
  await page.focus('#scrub'); await page.keyboard.press('ArrowRight');
  await check('decisionLine','R41 accepted');
  await press('inspectPulse'); await check('content','line 1049');
  assert.equal(await download('getTranscript'),boots[0].raw);
  await press('close');
  await page.click('[data-lane="2"][data-trial="50"]');
  await page.keyboard.press('End'); await check('trialInfo','Trial 100');
  await press('openTrial'); await check('content','line '+boots[1].trials[99].errors[1].line);
  await press('close'); await press('reviewFiles');
  const saved = await download('savePulseJSON');
  const report = JSON.parse(saved);
  assert.deepEqual(report.selection,{rule:'9',cpu:2,trial:100,gap:1024});
  assert.deepEqual(PulseSweep.restore(boots,saved),report);
  assert.equal(await download('savePulseXML'),PulseSweep.junit(boots,'9'));
  const bad = await fixture(await download('savePulseC'));
  assert.equal(bad.status,1); assert.match(bad.stdout,/R41 stale 1 .*R1065 current 1/);
  await press('allPairs');
  const source = await download('saveGuard');
  assert.equal(source,PulseGuard.program(boots,'9'));
  const candidate = await fixture(source);
  assert.equal(candidate.status,1);
  // The codelab redirects each new run to the same file. A new in-memory
  // upload would miss browsers suppressing change when the path is reused.
  const send = body=>{
    const path = join(dir,'pulse.txt');
    writeFileSync(path,body);
    return page.setInputFiles('#hostInput',path);
  };
  await send(candidate.stdout);
  await page.waitForSelector('#hostRows:visible');
  await check('hostName','pulse.txt');
  assert.equal(await page.inputValue('#hostInput'),'');
  await check('hostScore','2,051 of 2,052'); await check('hostPair','R1065');
  await check('hostDecisions','R41 accepted');
  await page.focus('#hostSeek'); await page.keyboard.press('ArrowLeft'); await check('hostPair','R1064');
  await press('nextBad'); await check('hostPair','R1065');
  await send(candidate.stdout.replace('1024 0 513','1024 0 514'));
  await page.waitForSelector('#hostScore.bad'); assert(await page.locator('#hostRows').isHidden());
  const fixed = await fixture(PulseGuard.program(boots,'lease'));
  assert.equal(fixed.status,0);
  await send(fixed.stdout);
  await page.waitForSelector('#hostRows:visible'); await check('hostScore','2,052 of 2,052');
  await check('hostDecisions','R41 rejected'); await check('hostDecisions','R1065 kept');
  await fits();
  await press('close'); await press('reviewAction');
  await check('rulingTitle','All 200 trials passed'); await check('decisionLine','R41 rejected');
  await check('decisionLine','R1065 kept'); await fits();
  await press('reviewAction');
  const good = await fixture(await download('savePulseC'));
  assert.equal(good.status,0); assert.match(good.stdout,/R41 stale 0 .*R1065 current 1/);
  await press('close'); await page.reload(); await press('reviewFiles');
  const upload = body=>{
    const path = join(dir,'review.json');
    writeFileSync(path,body);
    return page.setInputFiles('#reviewInput',path);
  };
  await upload(saved.replace('R1065.stale','R1066.stale'));
  await page.waitForSelector('#reviewStatus.bad'); assert(await page.locator('#reopen').isHidden());
  await upload(saved);
  await press('reopen'); await check('trialInfo','Trial 100'); await check('rulingTitle','200 of 200');
  await press('stepBack'); await check('trialInfo','Trial 1 ·'); await check('decisionLine','R1064 kept');
  await press('startOver'); await press('inspectShort'); await check('aggregate','64/64');
  await page.selectOption('#rule','8');
  await check('outcome','False alert'); await press('boundary'); await check('outcome','Correct decision');
  await press('boundary'); await press('repair'); await check('aggregate','64/64');
  await page.locator('[data-ms="3"]').click(); await check('timeLine','Late');
  await press('handoff'); await check('gateResult','0 of 64');
  await press('withLimit'); await check('gateResult','16 of 96');
  await press('close'); await press('fifoMode'); await press('go'); await check('decision','False alert');
  await press('go'); await check('decision','Pulse ignored'); await press('go'); await check('decision','Valid alert');
  await fits(); assert.deepEqual(errors,[]);
  console.log('PASS',browser.browserType().name(),browser.version(),width,'· review, C, JUnit, JSON, timing, slot reuse');
  await page.close();
}
(async()=>{
  const {archive} = await import('../../../../tools/pulse-guard/target/verify.mjs');
  await import('../../../../tools/pulse-guard/portable.js');
  const boots = archive();
  const dir = mkdtempSync(join(tmpdir(),'pulse-review-'));
  try {
    for (const engine of [webkit,chromium]){
      const b = await engine.launch({headless:true});
      try { for(const width of [1440,390,320]) await checkPage(b,width,dir,boots); }
      finally { await b.close(); }
    }
  } finally { rmSync(dir,{recursive:true,force:true}); }
})().catch(e=>{console.error(e);process.exitCode=1});

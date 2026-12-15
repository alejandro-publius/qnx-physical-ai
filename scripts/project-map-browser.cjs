// Run with Playwright from the repository root after npm run build:offline.
// All downloads and editor connections use disposable local folders.
const {chromium,webkit,firefox}=require('playwright');
const {join,resolve}=require('node:path');
const {tmpdir}=require('node:os');
const {pathToFileURL}=require('node:url');
const {execFileSync,spawnSync}=require('node:child_process');
const {createHash}=require('node:crypto');
const {mkdtempSync,cpSync,readFileSync,writeFileSync,rmSync}=require('node:fs');
const assert=require('node:assert/strict');
const temp=mkdtempSync(join(tmpdir(),'hub-map-'));
const root=join(temp,'hub');
const registry=join(root,'registry');
const saved=pathToFileURL(resolve('QNX-Hub-Guided-Tour.html')).href+'?tool=workspace';
const errors=[];
const reports={};
const sha=v=>createHash('sha256').update(v).digest('hex');
const read=path=>readFileSync(path,'utf8');

function unpack(path) {
  const folder=mkdtempSync(join(temp,'unpacked-'));
  execFileSync('unzip',['-tq',path]);
  execFileSync('unzip',['-q',path,'-d',folder]);
  return folder;
}
function rerun(id,archive) {
  const cwd=unpack(archive);
  assert.match(read(join(cwd,'START-HERE.md')),/node/);
  const run=(args,status=0)=>{
    const result=spawnSync(process.execPath,args,{cwd,encoding:'utf8',timeout:60000});
    assert.equal(result.status,status,args.join(' ')+'\n'+result.stderr+'\n'+result.stdout.slice(-450));
    return result.stdout;
  };
  if(id==='phila'){
    const text=run(['phila.mjs']);
    assert.match(text,/disconnect 2000 -1 0 1 0 technical clear/);
    assert.match(text,/disconnect 2000 -1 1 1 0 technical/);
  }else{
    for(const side of ['before','after'])run(['checkout/check.mjs','test',side,side+'.json'],side==='before'?1:0);
    run(['checkout/check.mjs','compare','before.json','after.json']);
    assert.match(run(['scripts/review-patch.mjs','library-only.patch','--brief']),/7\/7 recover.*3\/7 pass both/);
  }
}
async function exercise(browser,url,width,full=false) {
  const engine=browser.browserType().name();
  const offline=url===saved;
  const label=engine+' '+width+' '+(offline?'offline':'server');
  const page=await browser.newPage({acceptDownloads:true,viewport:{width,height:width<500?844:850},reducedMotion:'reduce'});
  page.setDefaultTimeout(14000);
  // The offline build boots all of its embedded tools from one file. Allow
  // a cold engine its normal navigation budget. Controls still have 14 s.
  page.setDefaultNavigationTimeout(30000);
  const inspect=p=>{
    p.on('pageerror',e=>errors.push(label+' '+e.message.slice(0,170)));
    p.on('console',m=>{if(m.type()==='error')errors.push(label+' '+m.text().slice(0,160));});
  };
  inspect(page);
  await page.context().route(/^https?:/,route=>{
    if(!offline && new URL(route.request().url()).origin===new URL(url).origin)return route.continue();
    errors.push('Unexpected request '+route.request().url().slice(0,90));
    return route.abort();
  });
  const $=s=>page.locator(s),btn=id=>'[data-map="'+id+'"]';
  const click=id=>$(btn(id)).first().click();
  const close=()=>$('#dialog [data-act="close"]').click();
  const text=(selector,re)=>$(selector).filter({hasText:re}).first().waitFor();
  const see=re=>text('.pm-footer',re);
  const download=async selector=>{
    const event=page.waitForEvent('download');
    await $(selector).first().click();
    const file=await event, path=join(mkdtempSync(join(temp,'export-')),file.suggestedFilename());
    await file.saveAs(path);
    return path;
  };
  const openFolder=async (path,id='folder')=>{
    const event=page.waitForEvent('filechooser');
    await click(id);
    await (await event).setFiles(path);
  };
  const layout=async name=>{
    const bad=await page.evaluate(()=>{
      const rows=[];
      if(document.documentElement.scrollWidth>innerWidth+2)rows.push(['page',document.documentElement.scrollWidth]);
      for(const b of document.querySelectorAll('.pm-panel button,.pm-bar-actions button,.pm-toolbar button,.pkg button,.pm-slot,.pm-bar,.pkg-layout')){
        if(!b.clientWidth)continue;
        const r=b.getBoundingClientRect();
        if(r.left< -2 || r.right>innerWidth+2 || b.scrollWidth>b.clientWidth+3)rows.push([b.outerHTML.slice(0,56),b.clientWidth,b.scrollWidth]);
      }
      return rows;
    });
    assert.deepEqual(bad,[],label+' '+name+' '+JSON.stringify(bad.slice(0,3)));
    assert.deepEqual(errors,[]);
    if(process.env.HUB_SCREENS && engine==='chromium' && full)
      await page.screenshot({path:join(process.env.HUB_SCREENS,'map-'+width+'-'+name+'.png')});
  };
  const checkHost=async id=>{
    if(!offline){
      await click('run');
      await text('#dialog',/Both versions reproduced/);
      reports[id]=await download('#pm-save-host');
      assert.equal(JSON.parse(read(reports[id])).target,'host');
      await close();
    }else{
      await click('run');
      await text('#dialog',/offline page/);
      const input=page.waitForEvent('filechooser');
      await click('receipt');
      await (await input).setFiles(reports[id]);
      await text('.pm-status',/match both versions/);
    }
  };
  try {
    await page.goto(url+'#home');
    await $('.pm-home').click();
    await see(/False success.*66/);
    await text('.pm-related',/Line 66 ignores the cleanup result/);
    assert.match(await $('.pm-related a').getAttribute('href'),/Raspberry-Pi-Hardware-Component-Samples\/pull\/13$/);
    assert.equal(await $('.pm-node[aria-pressed=true] strong').innerText(),'LCD display');
    await layout('lcd');
    await click('step-0');await see(/Normal close/);
    await click('step-1');
    await click('side-1');await see(/Error reported/);
    await text('.pm-related',/Line 66 checks cleanup/);
    await text('.pm-pair',/Read 73/);
    await click('undo');await see(/False success/);
    await $('.pm-node.n1').click();await see(/BH1750.c:93/);
    await click('follow');
    await $('.pm-tabs button').nth(2).click();
    assert.equal(await $('.pm-diagram').getAttribute('data-active'),'1');
    await click('follow');
    assert.equal(await $('.pm-diagram').getAttribute('data-active'),'2');
    await click('impact');
    assert.equal(await $('.pm-callers button.uses').count(),7);
    await text('.pm-callers',/4 programs still report success/);
    assert.deepEqual(await $('.pm-callers button').nth(3).locator('b').allTextContents(),['0','0','1']);
    await layout('callers');
    await click('step-0');
    assert.equal(await $('.pm-callers b.bad').count(),0);
    await click('step-1');
    await $('.pm-callers button').nth(5).click();
    await text('.pm-node.n0',/SHT3x/);
    await text('.pm-filepath',/142/);
    await click('impact');assert.equal(await $('.pm-callers button.uses').count(),1);
    await $('.pm-callers button').nth(3).click();await see(/lcd-1602.c:66/);
    await click('min');assert.equal(await $('.pm-panel-body').isVisible(),false);
    await click('min');
    if(full){
      await click('show-sources');
      assert.equal(await $(btn('run-fetch')).count(),Number(!offline));
      await close();
      await checkHost('display');
      await click('pair');
      const archive=await download(btn('extension'));
      const vsix=unpack(archive);
      assert.equal(read(join(vsix,'extension/extension.cjs')),read('tools/companion/extension.cjs'));
      if(!offline){
        const key=(await $('.pm-pair-code code').textContent()).split('-')[1];
        const {lcd}=await import('../web/project-model.mjs');
        const {comparisons}=await import('../lib/reproduce.mjs');
        const {display}=await comparisons();
        const send=dirty=>fetch(url+'api/editor/focus',{method:'POST',headers:{'content-type':'application/json','x-hub-pair':key},
          body:JSON.stringify({focus:{path:sha(lcd),source:sha(display.cases[0].files[lcd]),line:66,dirty}})});
        await close();
        assert.equal((await send(false)).status,200);
        await text('.pm-editor-focus',/lcd-1602.c.*66/);
        await send(true);await text('.pm-editor-focus',/File changed.*Retest LCD display/);
        assert.equal(await $('.pm-related').isVisible(),false);
        await send(false);await text('.pm-editor-focus',/VS Code.*66/);
        await click('pair');await click('stop-pair');
        await text('.pm-status',/disconnected/);
      } else await close();
      await page.locator('.pm-grip').press('ArrowLeft');
      await $('.pm-floating').waitFor();
      await page.keyboard.press('Escape');
      await $('.pm-floating').waitFor({state:'detached'});
      await click('pop');
      await $('.pm-away').waitFor();
      const pop=page.context().pages().find(p=>p!==page);
      // Chromium exposes document PiP in the parent. Popup fallbacks have a Page.
      if(pop){
        inspect(pop);
        await pop.locator('.pm-panel [data-map="side-1"]').click();
        await text('.pm-result',/Error reported/);
        // Docking closes the window in its click handler. The browser may
        // deliver that event before Playwright finishes the click command.
        await Promise.all([pop.waitForEvent('close',{timeout:14000}),
          pop.locator(btn('pop')).click().catch(err=>{
            if(!pop.isClosed() || !/has been closed/.test(err.message))throw err;
          })]);
      }else{
        await page.evaluate(()=>{
          const d=window.documentPictureInPicture.window.document;
          d.querySelector('[data-map=side-1]').click();
          d.querySelector('[data-map=pop]').click();
        });
      }
      await see(/Error reported/);
      assert.equal(await $('.pm-away').count(),0);
      const sample=unpack(await download(btn('copy')));
      await click('undo');
      await openFolder(sample);
      await text('.pm-status',/11 test inputs match After/);
      await see(/Error reported/);
      await click('side-0');await click('undo');await see(/Error reported/);
      if(offline)rerun('display',await download(btn('share')));
    }
    await $('.pm-selector a[href="#reproduce/phila"]').click();
    await see(/Alarm cleared/);
    await text('.pm-related',/Compare revisions/);
    await layout('monitor');
    await click('step-1');await see(/Alarm on/);
    await click('step-2');await see(/Alarm cleared/);
    await click('side-1');await see(/Alarm held/);
    await layout('held');
    await click('step-4');await see(/Alarm off/);
    await $('[data-map-input=mode]').selectOption('1');
    await see(/Alarm held.*4\.0 s/);
    await click('step-2');await see(/Alarm on.*3\.999 s/);
    await click('step-3');await click('undo');await see(/Alarm cleared/);
    if(full) {
      await checkHost('phila');
      if(offline)rerun('phila',await download('.pm-toolbar [data-map=share]'));
      const a=mkdtempSync(join(temp,'source-a-')),b=mkdtempSync(join(temp,'source-b-'));
      writeFileSync(join(a,'sender.c'),'// A\nvoid f(){ MsgSendPulse(0,0,0,0); }');
      writeFileSync(join(b,'sender.c'),'// B\nvoid f(){ MsgSend(c,m,0,r,0); }');
      await openFolder(a);
      await text('.pm-local',/MsgSendPulse/);
      await openFolder(b,'compare');
      await text('.pm-local',/MsgSend · 2/);
      await click('undo');await text('.pm-local',/MsgSendPulse/);
      await text('.pm-proof summary',/1 changed/);
      await layout('folder');
      await page.goto(url+'#reference/praxis');
      await $('.pm-open-source').click();
      await text('.pm-title',/Praxis/);
      assert.match(await $('.pm-proof a').first().getAttribute('href'),/n1mk1\/ht6\/archive\/[0-9a-f]{40}\.zip/);
      writeFileSync(join(a,'sender.c'),'#include "panel.h"\n#include <zlib.h>\nint f(){ return devctl(fd,x,b,n,0); }');
      writeFileSync(join(a,'panel.h'),'#define LEVEL 42');
      cpSync(join(a,'sender.c'),join(b,'sender.c'));
      writeFileSync(join(b,'panel.h'),'#define LEVEL 43');
      const picker=page.waitForEvent('filechooser');
      await $('.pm-proof [data-map=folder]').click();await (await picker).setFiles(a);
      await text('.pm-local',/devctl/);
      await text('.pm-proof a',/zlib/);
      await click('navigate');await text('.pm-local',/Included by/);
      await click('navigate');await text('.pm-filepath',/sender\.c\s*Line 1/);
      await openFolder(b,'compare');
      await text('.pm-proof summary',/1 changed file · 1 possible dependent/);
      await $('.pm-proof [data-map="changed"][data-path="panel.h"]').click();
      await text('.pm-source',/LEVEL 43/);
      await click('save-map');
      const map=await download(btn('export-map'));
      const note=JSON.parse(read(map));
      assert.deepEqual(Object.keys(note).sort(),['files','line','path','schema']);
      assert.equal(note.path,'panel.h');
      assert.ok(!read(map).includes('LEVEL'));
      await click('undo');await text('.pm-source',/LEVEL 42/);
      const openNote=async()=>{
        const chooser=page.waitForEvent('filechooser');
        await click('read-map');
        await (await chooser).setFiles(map);
        await text('#dialog',/Open a shared location/);
      };
      await openNote();await click('check-map');
      await text('#dialog',/Different contents.*panel.h/s);await close();
      await click('list');await $('#listing-form').waitFor();await close();
      await layout('dependencies');
      await page.goto(url+'#reproduce/display');
      await click('show-sources');await openNote();await openFolder(b,'map-folder');
      await text('.pm-status',/All 2 file fingerprints match.*panel.h/);
      await text('.pm-source',/LEVEL 43/);
      const dashboard=mkdtempSync(join(temp,'cockpit-'));
      writeFileSync(join(dashboard,'cluster.cpp'),'#include "../common/dash.hh"\nvoid show(){name_open("traffic",0);}');
      writeFileSync(join(dashboard,'service.c'),'void setup(){name_attach(NULL,"traffic",0);}');
      writeFileSync(join(dashboard,'dash.hh'),'/* A possible match only. */');
      await openFolder(dashboard);
      await text('.pm-path-warning',/Possible file/);
      await text('.pm-local',/Same name in/);
      await $('.pm-local button[data-path="service.c"]').click();
      await text('.pm-filepath',/service\.c\s*Line 1/);
      await text('.pm-local',/Service · provider/);
      await $('.pm-local button[data-path="cluster.cpp"]').click();
      await text('.pm-filepath',/cluster\.cpp\s*Line 2/);
      await page.goto(url+'#industry/automotive');
      await $('.field-focus [href="#reproduce/local?project=cockpit"]').click();
      await text('.pm-upstream',/Check the cockpit folder layout/);
      assert.equal(await $(btn('fetch-source')).count(),offline?0:1);
      await page.goto(url+'#mutations');
      await text('.pl-scene',/R2089/);
      await $('[data-case="prefix"]').click();
      await text('.pl-scene',/right decision here/);
      for(let i=0;i<11;i++){
        await $('[data-fault="'+i+'"]').click();
        await $('.pl-miss').waitFor();
      }
      const returned=unpack(await download('.pl-return [data-export]'));
      execFileSync(process.execPath,['tools/pulse-guard/mutations/verify.mjs','verify',returned]);
    }
    await page.goto(url+'#packages');
    await text('.pkg-details',/8.23.0-r0/);
    await layout('packages');
    await $('#pkg-search').fill('libpng');
    await text('.pkg-details article',/1.6.50-r1/);
    await $('.pkg-filters [data-cpu=aarch64]').click();
    await text('.pkg-details article',/1.6.50-r2/);
    await text('.pkg-details article',/No listing/);
    await layout('libpng');
    if(full){
      const note=read(await download('[data-note]'));
      assert.match(note,/libpng on Arm64/);
      assert.equal(note.match(/SHA-256/g).length,4);
    }
    await $('#pkg-search').fill('NO-SUCH-PACKAGE');
    await text('.pkg-details',/No matches/);
    assert.deepEqual(errors,[]);
    console.log('PASS',label);
  }catch(e){
    console.error(label,errors.slice(0,4),await $('main').innerText().then(s=>s.slice(-580)).catch(()=>''));
    throw e;
  }finally{await page.context().close();}
}
async function main(){
  cpSync('registry',registry,{recursive:true});
  const {hubServer}=await import('../lib/server.mjs');
  const server=hubServer({registry,data:join(root,'data')});
  await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
  const url='http://127.0.0.1:'+server.address().port+'/';
  try {
    for(const engine of [chromium,webkit,...(process.env.HUB_FIREFOX?[firefox]:[])]) {
      const browser=await engine.launch();
      try {
        await exercise(browser,url,1320,engine===chromium);
        await exercise(browser,saved,1280,engine===chromium);
        for(const width of [390,320])await exercise(browser,width===390?url:saved,width);
      }finally{await browser.close();}
    }
  }finally{server.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>rmSync(temp,{recursive:true,force:true}));

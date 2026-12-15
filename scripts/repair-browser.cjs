// Follow the displayed controls in two independent browser contexts. The
// serving checkouts are temporary. No real Hub checkout receives a release.
const {chromium,webkit,firefox}=require('playwright');
const assert=require('node:assert/strict');
const {join,resolve}=require('node:path');
const {mkdtempSync,cpSync,readFileSync,readdirSync,rmSync,existsSync}=require('node:fs');
const {pathToFileURL}=require('node:url');
const {tmpdir}=require('node:os');

const temp=mkdtempSync(join(tmpdir(),'hub-repair-browser-'));
const errors=[];
const servers=[];
const portable=pathToFileURL(resolve('QNX-Hub-Guided-Tour.html')).href+'?tool=workspace';
async function start(name){
  const {hubServer}=await import('../lib/server.mjs');
  const root=join(temp,name),registry=join(root,'registry');
  cpSync('registry',registry,{recursive:true});
  const server=hubServer({registry,data:join(root,'data')});
  await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
  servers.push(server);
  return {url:'http://127.0.0.1:'+server.address().port+'/',root};
}

async function open(browser,url,width,height=880) {
  const page=await browser.newPage({viewport:{width,height},reducedMotion:'reduce',acceptDownloads:true});
  page.setDefaultTimeout(11000);
  const errorsHere=[];
  const seen=msg=>{errors.push(msg);errorsHere.push(msg);};
  page.on('pageerror',e=>seen(e.message.slice(0,130)));
  page.on('console',m=>{if(m.type()==='error')seen(m.text().slice(0,160))});
  page.on('response',r=>{if(r.status()>=400)seen(r.url().slice(-78)+' '+r.status())});
  await page.route(/^https?:/,route=>{
    if(new URL(route.request().url()).origin===new URL(url).origin)return route.continue();
    seen('Unexpected external connection');return route.abort();
  });
  const $=q=>page.locator(q);
  const ready=async()=>$('#repair[aria-busy="false"] .rp-grid').waitFor();
  async function verifyLayout(label) {
    const bad=await page.evaluate(()=>{
      const list=[];
      if(document.documentElement.scrollWidth>innerWidth+2)list.push('page width '+document.documentElement.scrollWidth);
      for(const n of document.querySelectorAll('#repair button, .rp-trace>div, .rp-source div, .fields nav a, .field-filters label, .market-item, .rp-return, .rp-grid,.rp-controls,.rp-side,.listing-form,.listing-review,dialog[open],.source-page')){
        if(!n.clientWidth)continue;
        if(n.scrollWidth>n.clientWidth+2 || n.getBoundingClientRect().right>innerWidth+2)
          list.push([n.className,n.textContent.slice(0,24),n.scrollWidth,n.clientWidth]);
      }
      return list;
    });
    assert.deepEqual(bad,[],browser.browserType().name()+' '+width+' '+label+' '+JSON.stringify(bad));
    assert.deepEqual(errorsHere,[]);
  }
  const shot=async name=>{
    await verifyLayout(name);
    if(process.env.HUB_SCREENS && browser.browserType()===chromium)
      await page.screenshot({path:join(process.env.HUB_SCREENS,'repair-'+width+'-'+name+'.png')});
  };
  const control=id=>'[data-repair="'+id+'"]';
  const click=async id=>{await $(control(id)).click();await ready()};
  const input=async item=>{
    const event=page.waitForEvent('filechooser');
    await $(control('open')).click();
    await (await event).setFiles(item);
  };
  const kit=async()=>{
    const event=page.waitForEvent('download');
    await click('kit');
    const file=await event,buffer=readFileSync(await file.path());
    assert.ok(buffer.length>500000 && buffer.subarray(0,2).toString()==='PK');
    return {buffer,name:file.suggestedFilename(),mimeType:'application/zip'};
  };
  const select=async n=>{await $('[data-rp-select]').selectOption(String(n));await ready()};
  const go=async hash=>{await page.goto(url+'#'+hash);};
  const status=async re=>{await $('#rp-note').filter({hasText:re}).waitFor()};
  return {page,$,ready,click,control,input,kit,shot,select,go,status,verifyLayout};
}

async function listingExchange(author,reviewer) {
  // This public project links the library. Its listing has no Hub run.
  const source={
    id:'scuttle-sensors',name:'Scuttle sensor node',
    repository:'2025F-COMP3106/project-group-151',
    revision:'340a75cc7dc6fa04b60199e3363f6059cd91921c',
    label:'Community project · QNX',
    description:'Look at the I²C library used to read the temperature sensor in the robot.',
    keywords:'mobile robot telemetry',
  };
  await author.go('industry/robotics?problem=loss');
  await author.$('[data-act="contribute"]').click();
  await author.$('[data-act="list-project"]').click();
  await author.shot('propose-listing');
  const input=key=>author.$('#listing-form [name="'+key+'"]');
  assert.ok(await author.$('[name="industries"][value="robotics"]').isChecked());
  assert.ok(await author.$('[name="problems"][value="loss"]').isChecked());
  for(const [key,value] of Object.entries(source))await input(key).fill(value);
  await input('revision').fill('HEAD');
  await author.$('#listing-form button').click();
  await author.$('#listing-error:not([hidden])').waitFor();
  await input('revision').fill(source.revision);
  await author.$('#listing-form button').click();
  await author.$('#listing-download').waitFor();
  await author.shot('listing-preview');
  const event=author.page.waitForEvent('download');
  await author.$('#listing-download').click();
  const file=await event;
  const buffer=readFileSync(await file.path());
  assert.equal(file.suggestedFilename(),source.id+'.json');
  assert.deepEqual(JSON.parse(buffer),{...source,industries:['robotics'],problems:['loss']});
  await author.$('#dialog [data-act="close"]').click();
  await reviewer.go('registry');
  await reviewer.$('[data-act="contribute"]').click();
  async function load(buffer) {
    const event=reviewer.page.waitForEvent('filechooser');
    await reviewer.$('[data-act="open-listing"]').click();
    await (await event).setFiles({name:'listing.json',buffer,mimeType:'application/json'});
  }
  await load(Buffer.from(JSON.stringify({...JSON.parse(buffer),qemu:true})));
  await reviewer.$('#dialog .alert:not([hidden])').filter({hasText:/unexpected field/}).waitFor();
  assert.equal(await reviewer.$('#listing-add').count(),0);
  await load(buffer);
  await reviewer.$('#listing-add').click();
  await reviewer.$('.source-page').waitFor();
  assert.equal(await reviewer.$('.source-page h1').textContent(),source.name);
  assert.equal(await reviewer.$('.source-action').getAttribute('href'),'https://github.com/'+source.repository+'/tree/'+source.revision);
  assert.equal(await reviewer.$('.related-test').count(),0);
  await reviewer.shot('project-listing');
  const result='a[href="#reference/'+source.id+'"]';
  await reviewer.go('industry/robotics?type=Projects&problem=loss');
  await reviewer.$(result).waitFor();
  await reviewer.$('#compat').selectOption('qemu');
  assert.equal(await reviewer.$(result).count(),0);
  await reviewer.$('#compat').selectOption('all');
  await reviewer.$(result).waitFor();
  await reviewer.page.reload();
  await reviewer.$('#compat').waitFor();
  assert.equal(await reviewer.$(result).count(),0);
}

async function checkSourceExample(view) {
  const {$,page,shot}=view;
  await view.go('reference/ros-graph');
  await $('.file-checks').waitFor();
  assert.equal(await $('.file-case').count(),2);
  assert.equal(await $('a[href$="ros2graphd.cpp#L207"]').count(),1);
  assert.equal(await $('a[href$="ros2graphd.cpp#L416"]').count(),1);
  await $('[data-source-runs="0"]').click();
  await $('#tm-limit').waitFor();
  assert.deepEqual(await $('#tm-probe option').evaluateAll(opts=>opts.map(o=>o.value)),['shm','ipc']);
  assert.equal(await $('.tm-bar').count(),10);
  await $('#dialog [data-act="close"]').click();
  const file=page.waitForEvent('filechooser');
  await $('[data-source-file="0"]').click();
  await (await file).setFiles({name:'example.cpp',buffer:Buffer.from('ClockCycles(); MsgReply();'),mimeType:'text/plain'});
  await $('#tm-limit').waitFor();
  assert.deepEqual(await $('#tm-probe option').evaluateAll(opts=>opts.map(o=>o.value)),['clock','ipc']);
  assert.match(await $('.file-report').innerText(),/Different source file.*Newly detected.*Clock.*No longer detected.*Shared memory/s);
  await shot('compared-file');
  await $('#tm-use').click();
  await $('[data-limit="ipc"]').waitFor();
  assert.equal(await $('[data-limit="clock"]').count(),1);
  assert.equal(await $('[data-limit="shm"]').count(),0);
}

async function exercise(browser,authorURL,receivingURL,width) {
  const author=await open(browser,authorURL,width);
  const receiver=await open(browser,receivingURL,width);
  try{
    const {$,page,click,control,shot,ready,select}=author;
    await listingExchange(author,receiver);
    await checkSourceExample(author);
    await author.go('home');
    await $('.fields nav').waitFor();
    assert.equal(await $('.fields nav a').count(),8);
    await shot('home');
    const jump=async(id,destination)=>{
      await $('main').focus();
      await page.keyboard.press('Tab');
      await $(id+':focus').waitFor();
      await page.keyboard.press('Enter');
      await $(destination+':focus').waitFor();
    };
    await jump('#jump-industries','.fields nav a');
    await $('.fields a[href="#industry/industrial-automation"]').click();
    await $('.field-focus').waitFor();
    await shot('industry');
    await jump('#jump-results','.field-focus a');
    const open=$('.field-source a[href$="report=open"]');
    const n=Number.parseInt(await open.textContent(),10);
    await open.click();
    await $('#report').waitFor();
    assert.equal(await $('#industry').inputValue(),'industrial-automation');
    assert.equal(await $('#report').inputValue(),'open');
    assert.equal(await $('#example-projects a').count(),n);
    await $('#search').press('Enter');
    await $('#example-projects a:focus').waitFor();
    await page.goBack();
    await $('.field-focus').waitFor();
    await $('.field-source a').first().click();
    await $('.directory-note a[href="#reference/cleanup"]').waitFor();
    await jump('#jump-results','.directory-note a');
    await page.keyboard.press('Enter');
    await $('.related-test').click();
    await ready();
    await shot('initial');
    assert.match(await $('.rp-total').innerText(),/3 of 7/);
    assert.match(await $('.rp-trace').innerText(),/False success/);
    assert.match(await $('.rp-read').innerText(),/73/);
    assert.match(await $('.rp-source').innerText(),/66.*smbus_cleanup.*67.*return 0;/s);
    await click('case-0');
    assert.match(await $('.rp-trace').innerText(),/Closed/);
    assert.equal(await $('.rp-programs button .good').count(),7);
    await click('case-1');
    await click('one');
    await shot('lcd');
    assert.match(await $('.rp-total').innerText(),/4 of 7/);
    assert.match(await $('.rp-source').innerText(),/return 1/);
    await click('equal');await click('swap');
    assert.equal(await $(control('app-2')+' small').textContent(),'Lost pass');
    assert.equal(await $(control('app-4')+' small').textContent(),'Regained');
    await click('case-0');
    assert.equal(await $(control('app-2')+' small').textContent(),'Pass');
    assert.equal(await $(control('app-4')+' small').textContent(),'Pass');
    await click('case-1');
    assert.equal(await $(control('kit')).count(),0);
    await shot('equal');
    await click('all');
    assert.match(await $('.rp-total').innerText(),/7 of 7/);
    await shot('ready');
    await $('.rp-proof summary').first().click();
    assert.match(await $('.rp-observations').innerText(),/APP 2 7794 9 -4 1 0 0 73/);
    await $('.rp-proof summary').first().click();
    const first=await author.kit();
    assert.match(first.name,/v1\.zip$/);
    await select(1);
    assert.match(await $('.rp-read').innerText(),/skipped/);
    await select(32);
    assert.match(await $('.rp-total').innerText(),/0 of 7/);
    const prior=await $('.rp-trace').innerText();
    assert.match(prior,/False success/);
    await click('first');
    assert.equal(await $('[data-rp-select]').inputValue(),'34');
    assert.equal(await $('.rp-trace').innerText(),prior);
    assert.match(await $('.rp-source').innerText(),/return 1/);
    assert.equal(await $(control('kit')).count(),0);
    await click('report');
    assert.equal(await $('[data-rp-select]').inputValue(),'35');
    assert.match(await $('.rp-trace').innerText(),/Failure reported/);
    assert.match(await $('.rp-total').innerText(),/4 of 7/);
    await select('sensor');
    await shot('new-sensor');
    await click('host');
    await shot('host');
    assert.equal(await $(control('kit')).count(),0);
    assert.equal(await $('.rp-programs .missing').count(),1);
    await click('guest');
    await shot('returned');
    assert.match(await $('#rp-sensor').innerText(),/Four LCD controls/);
    const stale=await author.kit();
    await receiver.go('project/raspberry-pi');await receiver.ready();
    const changed={...first,buffer:Buffer.from(first.buffer)};
    changed.buffer[900]^=1;
    await receiver.input(changed);
    await receiver.status(/kit differs/);
    assert.equal(await receiver.$(control('accept')).count(),0);
    await receiver.input(first);
    await receiver.status(/Verified against/);
    await receiver.shot('incoming');
    assert.equal(await receiver.$('.rp-history').count(),0);
    await receiver.click('cancel');
    await receiver.status(/No local version/);
    await receiver.input(first);
    await receiver.status(/Verified against/);
    await receiver.click('accept');
    await receiver.status(/Accepted v1/);
    await receiver.shot('accepted');
    if(!receivingURL.startsWith('file:')){
      await receiver.page.reload();
      await receiver.ready();
      assert.match(await receiver.$('.rp-history').innerText(),/v1/);
    }
    await receiver.go('registry');
    await receiver.$('.rp-result').first().waitFor();
    assert.match(await receiver.$('.rp-result').first().innerText(),/Local v1/);
    await receiver.$('#example-projects a[href="#project/raspberry-pi"]').click();
    await receiver.ready();
    await receiver.input(stale);await receiver.status(/kit differs/);
    await receiver.click('sensor');await receiver.click('host');await receiver.click('guest');
    const second=await receiver.kit();
    assert.match(second.name,/v2\.zip$/);
    await author.input(first);await author.status(/Verified against/);
    await author.click('accept');await author.status(/Accepted v1/);
    await author.input(second);await author.status(/Verified against/);
    await author.click('accept');await author.status(/Accepted v2/);
    await author.shot('accepted-2');
    await author.click('version-1');
    assert.match(await $('.rp-return h3').innerText(),/version 1/);
    assert.ok((await author.kit()).buffer.equals(first.buffer));
    await author.click('version-2');
    assert.ok((await author.kit()).buffer.equals(second.buffer));
    assert.deepEqual(errors,[]);
    console.log('PASS',browser.browserType().name(),width,'project listing exchanged, two developers, two versions, corrupted and stale kits blocked');
    return {first,second};
  }finally{
    await author.page.close();await receiver.page.close();
  }
}

(async()=>{
  for(const [kind,width] of [[chromium,1320],[webkit,390],...(process.argv.includes('--firefox')?[[firefox,360]]:[])]){
    const server=await start(kind.name());
    const browser=await kind.launch();
    try {
      const {first,second}=await exercise(browser,portable,server.url,width);
      const extra=await open(browser,server.url,320,720);
      try{
        await extra.go('project/raspberry-pi');await extra.ready();
        await extra.input(second);await extra.status(/Verified against/);
        await extra.shot('small');await extra.click('accept');await extra.status(/Accepted v2/);
        await extra.verifyLayout('small saved');
        assert.equal(readdirSync(join(server.root,'sample-releases')).length,2);
        assert.ok(first.buffer.length<second.buffer.length);
        await extra.page.reload();await extra.ready();await extra.click('version-1');
        await extra.click('version-2');
        assert.match(await extra.$('.rp-return h3').innerText(),/version 2/);
        assert.ok(existsSync(join(server.root,'sample-releases/raspberry-pi-0001.json')));
      }finally{await extra.page.close()}
    }finally{await browser.close()}
  }
  assert.deepEqual(errors,[]);
})().catch(e=>{console.error(e,errors);process.exitCode=1}).finally(()=>{
  for(const s of servers){s.closeAllConnections();s.close()}
  rmSync(temp,{recursive:true,force:true});
});

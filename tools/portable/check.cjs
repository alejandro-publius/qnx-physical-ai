const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {webcrypto,createHash}=require('node:crypto');
const {JSDOM,VirtualConsole}=require('jsdom');
const {pathToFileURL}=require('node:url');
const bundled=process.argv.includes('--single'),prefix=bundled?'?tool=review':'QNX-Hub-Review.html';
const file=path.join(__dirname,bundled?'QNX-Hub-Offline.html':'QNX-Hub.html'), html=fs.readFileSync(file,'utf8');
const errors=[];
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function open(suffix=''){
  const captured=[],files=new Map(), vc=new VirtualConsole();
  vc.on('jsdomError',err=>{console.error(err.stack?.slice(0,600));errors.push(err)}).on('error',e=>console.error(e));
  const dom=new JSDOM(html,{url:pathToFileURL(file).href+suffix,runScripts:'dangerously',pretendToBeVisual:true,virtualConsole:vc,
    beforeParse(w){
      Object.assign(w,{TextDecoder,TextEncoder,DecompressionStream,structuredClone,Response,Blob,scrollTo(){},fetch:()=>{throw Error('Tried to fetch online')}});
      Object.defineProperty(w,'crypto',{value:webcrypto});
      w.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','')};
      w.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open')};
      w.HTMLElement.prototype.scrollIntoView=()=>{};
      // Exercise the built-in no-WebGL fallback and navigation, not 3D rendering.
      w.ResizeObserver=class {observe(){} disconnect(){}};
      w.HTMLCanvasElement.prototype.getContext=()=>null;
      w.matchMedia=()=>({matches:false,addEventListener(){}});
      w.URL.createObjectURL=blob=>{const k='blob:offline-'+files.size;files.set(k,blob);return k};
      w.URL.revokeObjectURL=()=>{};
      const click=w.HTMLAnchorElement.prototype.click;
      w.HTMLAnchorElement.prototype.click=function(){if(this.download)captured.push({name:this.download,blob:files.get(this.href)});else click.call(this)};
    }
  });
  const w=dom.window, doc=w.document, $=s=>doc.querySelector(s), all=s=>Array.from(doc.querySelectorAll(s));
  const go=async hash=>{w.location.hash=hash;await wait(30)};
  const change=(s,value,event='input')=>{const el=$(s);assert(el,s);el.value=value;el.dispatchEvent(new w.Event(event,{bubbles:true}))};
  const tap=async s=>{const el=$(s);assert(el,s);el.click();await wait(20)};
  for(let tries=0;doc.body.hasAttribute('data-hub-boot');tries++){
    if(tries>=400 || doc.body.firstChild?.nodeType===3)throw Error('Offline document failed to load');
    await wait(20);
  }
  await wait(60);
  const text=s=>$(s)?.textContent.trim();
  console.log(suffix||'home',text('h1'),text('[data-act="env"]')||text('#status')||'',text('#feedback')||'',all('a[href^="/"]').length,'unmapped links');
  return {w,doc,$,all,go,change,tap,text,captured};
}
process.on('unhandledRejection',e=>{errors.push(e);console.error(e.stack?.slice(0,800))});
async function main(){
  const {w,doc,$,all,go,change,tap,text,captured}=await open();
  const canonical=pathToFileURL(file).href;
  const {compileBundle}=await import(pathToFileURL(path.resolve('lib/engine.mjs')));
  const {zip}=await import(pathToFileURL(path.resolve('lib/archive.mjs')));
  const {createHub}=await import(pathToFileURL(path.resolve('lib/hub.mjs')));
  const {campaign}=await import(pathToFileURL(path.resolve('lib/campaign.mjs')));
  const hub=createHub({data:path.join(__dirname,'empty')});
  const hash=createHash('sha256').update($('script').textContent).digest('base64');
  assert($('[http-equiv]').content.includes(hash),'hash');
  assert.equal(w.document.body.dataset.screen,'home');
  assert.equal(text('main h1').trim(),'Find and test QNX projects');
  assert.equal($('.home-lead .review-link').getAttribute('href'),'#project/raspberry-pi');
  assert.equal($('.home-tools a').getAttribute('href'),prefix+'#pulse-patch');
  assert.equal(all('.fields nav a').length,8);
  assert.equal(all('main .home-actions .solid').length,1);
  assert.equal(text('main .home-actions .solid').trim(),'Explore projects');
  assert.equal($('main .home-actions .solid').hash,'#registry');
  assert.equal($('.lcd-link').getAttribute('href'),prefix+'#play');
  assert.equal($('.featured-list a[href*="#sensor"]').getAttribute('href'),prefix+'#sensor');
  assert.equal(all('.featured-list .run-proof').length,2);
  await go('project/raspberry-pi');
  assert.equal(text('h1'),'Raspberry Pi hardware samples');
  assert.equal($('.sample-review a').getAttribute('href'),prefix+'#impact');
  assert.equal($('.sample-project a[href*="#play"]').getAttribute('href'),prefix+'#play');
  await go('home');
  assert.match(text('[data-act="env"]'),/Offline preview/);
  assert(!/\/Users\/|__SESSION_KEY__|localhost:\d+|127\.0\.0\.1:\d+/.test(html),'machine details');
  assert(!all('a[href^="/"],img[src^="/"],script[src],link[href^="/"]').length,'external resource');
  await tap('[data-act="env"]');assert.match(text('#dialog'),/node hub.mjs serve/);w.document.querySelector('#dialog').close();
  doc.dispatchEvent(new w.KeyboardEvent('keydown',{key:'k',ctrlKey:true,bubbles:true}));
  await wait(15);
  for(const [query,expected] of [['I2C review',prefix+'#impact'],['sensor restart',prefix+'#combined'],['release replay','?tool=release'],['mailbox','#workflow/mailbox-pair/1.0.0'],['Raspberry Pi','#project/raspberry-pi'],['playground',prefix+'#play']]){
    change('.hub-search input',query);await wait(5);
    const href=$('.hub-search .highlight')?.getAttribute('href');assert.equal(href,expected,query);
  }
  $('.hub-search').close();

  const {portKit}=await import(pathToFileURL(path.resolve('lib/port-kits.mjs')));
  await go('libraries');
  assert.equal(text('main h1'),'Open source libraries');
  await tap('#port-batch-open');
  assert.equal($('#batch-target').value,'qnx-x86_64');
  assert.match(text('#batch-status'),/Recorded QNX 8[.]0[.]0.*QEMU.*4 of 4 libraries matched.*12 cases/);
  assert.equal(all('#batch-rows tr[data-state="matched"]').length,5);
  await tap('#batch-download');
  assert.equal(captured.at(-1).name,'Hub-qnx-x86_64-review.md');
  const md=Buffer.from(await captured.at(-1).blob.arrayBuffer()).toString();
  assert.match(md,/QEMU/);assert.match(md,/3[.]50[.]4/);assert.match(md,/1[.]2[.]13/);
  change('#batch-target','qnx-aarch64','change');
  assert.equal(all('#batch-rows tr[data-state="matched"]').length,0);
  assert($('#batch-download').disabled);
  await tap('#batch-qnx');
  assert.equal(all('#batch-rows tr[data-state="matched"]').length,5);
  await tap('#batch-example');
  assert.match(text('#batch-status'),/4 of 4 libraries matched/);
  assert.equal(all('#batch-rows tr[data-state="matched"]').length,5);
  await tap('#batch-download');
  assert.equal(captured.at(-1).name,'Hub-host-review.md');
  change('#batch-target','qnx-x86_64','change');
  assert.equal(all('#batch-rows tr[data-state="matched"]').length,0);
  assert($('#batch-download').disabled);
  $('#dialog').close();
  await tap('#port-example');assert.match(text('#port-status'),/2 libraries found in OpenCV/);
  assert.match(text('#port-rows'),/Not listed/);
  await tap('#port-clear');assert(!text('#port-status'));
  for(const id of ['sqlite','zlib','libpng','curl']){
    await go('project/'+id);
    assert($('#port-kit'),id+' missing kit '+text('#port-body')?.slice(0,110));
    assert.match(text('.port-facts'),/macOS/);
    assert.match(text('.port-facts'),/QNX 8[.]0[.]0.*x86_64 QEMU/);
    assert.equal($('#port-guest-output').textContent,portKit(id).qnx);
    assert(all('.port-upstream a[href^="https://github.com/qnx-ports/"]').length);
    await tap('#port-kit');
    const download=captured.at(-1);
    assert.equal(download.name,'Hub-'+id+'-test.zip');
    assert.equal(Buffer.from(await download.blob.arrayBuffer()).toString('base64'),portKit(id).archive);
    change('#port-arch','aarch64','change');
    assert.match(text('#port-verify'),/qnx-aarch64/);
    if(id==='zlib'){
      for(const [sample,expected] of [['corrupt_tail','0 bytes released'],['valid','18 bytes released']]){
        await tap('[data-case="'+sample+'"]');
        // DecompressionStream completes asynchronously. Wait for its result
        // even when other browser suites are running on the same host.
        for(let n=0;n<150 && text('.stream-verdict')==='Checking batch…';n++)await wait(10);
        assert.equal(text('.stream-verdict'),expected);
      }
    }
  }
  console.log('PASS 4 exact C kits, dependency discovery, target controls and damaged/complete deflate');
  await go('registry');
  console.log('registry',text('h1'),all('.card').length,all('#example-projects a').length);
  assert.equal(all('#cards .card').length,9);
  const destinations=all('#example-projects a').map(a=>a.getAttribute('href'));
  assert(destinations.includes(prefix+'#impact'));
  assert(destinations.includes(prefix+'#combined'));
  assert(destinations.includes('?tool=release'));
  assert.equal(all('a[href^="/"]').length,0);
  assert.equal(Number(text('#count')),9+destinations.length);
  await tap('#market-view');assert($('.market-items.as-grid'));await tap('#market-view');
  await go('workflow/posix-baseline/1.0.0');await tap('main [data-act="save"]');await go('registry');await tap('#categories [data-act="only-saved"]');assert.equal(all('#cards .card').length,1);
  await tap('#categories [data-act="only-saved"]');
  change('#compat','qemu','change');assert.equal(all('.card').length,9);
  change('#search','sht31');await wait(5);assert.equal($('#example-projects a').getAttribute('href'),prefix+'#sensor');
  change('#compat','host','change');change('#search','VActTechnologies');await wait(5);assert.equal($('#example-projects a').getAttribute('href'),prefix+'#field');
  await go('workflow/posix-baseline/1.0.0');console.log('workflow',text('h1'),all('.e-record').length);
  assert.equal(all('.e-record').length,2);
  assert.match(text('main [data-act="run"]'),/Get host kit/);
  await tap('main [data-act="run"]');
  assert.equal($('#target')?.value,'host');assert.match(text('#dialog'),/Propose changes/);
  assert.match(text('#dialog'),/report.json/);$('#dialog').close();
  await tap('main [data-act="community-report"]');
  const entry=(await campaign(hub)).entries.find(x=>x.report.recipeId==='posix-baseline');
  assert.deepEqual(JSON.parse(await captured.at(-1).blob.text()),entry.report);
  await tap('main [data-act="install"]');
  console.log('install',text('#modal-title'));
  const recipe=hub.recipe('posix-baseline');
  for(const target of ['host','x86_64','aarch64le']){
    if($('#target').value!==target){change('#target',target,'change');await wait(30)}
    const bundle=await compileBundle(recipe,target);
    assert(text('#dialog').includes(bundle.digest),'digest '+target);
    await tap('#dialog [data-act="zip"]');
    assert.deepEqual(Buffer.from(await captured.at(-1).blob.arrayBuffer()),zip(bundle.files));
  }
  $('#dialog').close();
  await tap('main [data-act="fork"]');
  assert.equal(w.location.hash,'#builder');
  assert.equal(all('main [data-act="json"]').length,1);
  assert.equal(text('main [data-act="json"]').trim(),'Export workflow');
  assert.equal(text('main [data-act="run"]').trim(),'Get host kit');
  assert(!text('main').includes('Publish locally'));
  await tap('[data-act="propose"]');await tap('[data-act="community-run"]');
  assert.match(text('#dialog .alert'),/Change the probes, sample count or timing limits/);
  assert(!$('#target'));$('#dialog').close();
  change('[data-field="samples"]','558');
  await tap('main [data-act="run"]');
  assert.match(text('#dialog'),/This kit tests your fork/);
  assert.match(text('#dialog'),/get a separate kit from Propose changes/);
  $('#dialog').close();
  await tap('main [data-act="json"]');
  assert.equal(JSON.parse(await captured.at(-1).blob.text()).samples,558);
  assert(!$('main [data-act="publish"]'));
  await tap('[data-act="propose"]');await tap('[data-act="community-run"]');
  assert.equal($('#target')?.value,'host');assert.match(text('#dialog'),/posix-baseline@1.0.1/);
  assert.match(text('#dialog'),/reopen Propose changes in this tab and select Attach report for posix-baseline@1\.0\.1/);
  const changed=await compileBundle({...recipe,samples:558,version:'1.0.1'},'host');
  await tap('[data-act="zip"]');assert.deepEqual(Buffer.from(await captured.at(-1).blob.arrayBuffer()),zip(changed.files));
  $('#dialog').close();
  await go('changes');
  console.log('changes',text('h1'));assert($('main [data-act="community-example"]'));
  assert.equal(text('h1').trim(),'Proposed changes');
  await tap('main [data-act="community-compare"]');
  assert.match(text('#e-compare-runs'),/Clock check/);
  assert.match(text('#e-verdict'),/0\/2/);
  assert(!$('#dialog [data-act="community-accept"]'));
  assert.equal(text('#e-replay-command'),'node hub.mjs replay-limit clock-check@1.1.0 clock 250');
  await tap('[data-trial="251"]');
  assert.equal(text('#e-replay-command'),'node hub.mjs replay-limit clock-check@1.1.0 clock 251');
  assert.match(text('#e-verdict'),/2\/2/);
  await tap('[data-trial="250"]');
  assert.match(text('#e-verdict'),/0\/2/);
  await tap('[data-act="community-fork-limit"]');
  assert.equal(w.location.hash,'#builder');
  assert.equal($('.fork-source a').hash,'#workflow/clock-check/1.1.0');
  assert.equal($('[data-limit="clock"]').value,'250');
  assert(!/1 ms/.test($('[data-field="description"]').value));
  await tap('main [data-act="propose"]');
  assert.match(text('#dialog'),/1\.1\.0 → v1\.1\.1/);
  await tap('[data-act="community-run"]');
  assert.match(text('#dialog'),/clock-check@1\.1\.1/);
  await tap('[data-act="zip"]');
  const clock=hub.recipe('clock-check@1.1.0');
  const clockCandidate={...clock,description:$('[data-field="description"]').value,version:'1.1.1',budgetNs:{clock:250}};
  const clockKit=await compileBundle(clockCandidate,'host');
  assert.deepEqual(Buffer.from(await captured.at(-1).blob.arrayBuffer()),zip(clockKit.files));
  $('#dialog').close();
  await go('workflow/clock-check/1.0.0');
  assert(!$('main [data-act="community-compare"]'));
  await go('workflow/clock-check/1.1.0');
  await tap('main [data-act="community-compare"]');
  assert.equal($('#e-limit').value,'250');
  $('#dialog').close();
  console.log('PASS Compared QNX runs, exercised both limits and checked the unmeasured fork kit byte for byte.');
  await go('changes');
  await tap('[data-act="community-example"]');
  assert.equal(text('#dialog [data-act="community-run"]').trim(),'Get host kit');
  assert.match(text('#dialog'),/Select Get host kit to download the workflow/);
  await tap('[data-act="community-run"]');assert.equal($('#target')?.value,'host');
  assert.match(text('#dialog'),/reopen Try an example in this tab and select Attach report/);
  $('#dialog').close();
  await tap('[data-act="community-example"]');
  change('#e-note','Example checks');
  $('#dialog').close();await tap('[data-act="community-example"]');
  assert.equal($('#e-note').value,'Example checks');
  $('#dialog').close();
  await go('runs');
  const inject=async(record)=>{
    const raw=JSON.stringify(record);
    w.HTMLInputElement.prototype.click=function(){
      Object.defineProperty(this,'files',{value:[{text:()=>Promise.resolve(raw),size:raw.length}]});this.onchange();
    };
    await tap('main [data-act="import-run"]');
  };
  await inject(entry.report);assert.match(text('#dialog'),/Checks passed/);
  $('#dialog').close();
  assert.equal(all('.run-list .result').length,1);
  await inject({...entry.report,digest:'0'.repeat(64)});assert.match(text('#feedback'),/digest mismatch/);
  assert.equal(all('.run-list .result').length,1);
  await go('address');assert.equal(all('#e-input option').length,408);
  await go('codelab');await tap('[data-act="example"]');assert.match(text('#dialog'),/mailbox/i);
  await go('genome');assert($('#g-map'));
  await tap('main [data-act="g-export"]');await tap('[data-act="g-zip"]');
  const {genomeBundle}=await import(pathToFileURL(path.resolve('genome/bundle.mjs')));
  assert.deepEqual(Buffer.from(await captured.at(-1).blob.arrayBuffer()),zip((await genomeBundle()).files));
  w.close();
  for(const suffix of ['?tool=release','?tool=patch','?tool=receiver','?tool=priority','?tool=trace','?tool=pulse','?tool=twins']){
    const d=await open(suffix);
    if(suffix==='?tool=release'){
      assert.equal(d.all('[data-step]').length,8);await d.tap('#reduce');assert.equal(d.all('[data-step]').length,3);await d.go('ipc');assert.match(d.text('h1'),/./);
      await d.tap('#kit');assert.equal(d.captured.at(-1)?.name,'QNX-Release-Replay.zip');
    }
    if(suffix==='?tool=patch'){
      assert(!d.$('#panel').hidden);await d.tap('#repeat');assert.equal(d.captured.at(-1)?.name,'QNX-Patch-Check.zip');
      await d.tap('#kit');assert.equal(d.captured.at(-1)?.name,'QNX-Patch-Check.zip');
    }
    assert.equal(d.all('a[href^="/"]').length,0);assert.equal(d.$('header a[aria-label="QNX Hub home"]')?.getAttribute('href'),'?tool=workspace#home',suffix+' return');d.w.close();
  }
  assert.equal(errors.length,0);
  console.log('PASS Offline discovery, evidence, downloads, read-only host controls, change review, replay and navigation.');
}
main().catch(e=>{console.error(e.stack?.slice(0,1000));process.exit(1)});

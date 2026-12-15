'use strict';
// Rehearse the actual generated document. This is a DOM check, not a browser screenshot.
const {readFileSync} = require('node:fs');
const {createHash,webcrypto} = require('node:crypto');
const {pathToFileURL} = require('node:url');
const assert = require('node:assert/strict');
const {JSDOM,VirtualConsole} = require('jsdom');
const original = readFileSync(process.argv[2],'utf8');
const html = readFileSync(process.argv[3],'utf8');
const url = pathToFileURL(process.argv[3]).href;
const sha = s => "'sha256-" + createHash('sha256').update(s).digest('base64') + "'";
const policy = s => s.match(/Content-Security-Policy" content="([^"]+)"/)[1];
const [boot, tour] = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
assert.equal(policy(html).replace(sha(tour)+' ',''), policy(original));
assert.equal(html.replace(policy(html),policy(original)).replace('<script>'+tour+'</script>','').trim(),original.trim());
assert(policy(html).includes(sha(boot)));
assert(!/https?:|fetch\(|XMLHttpRequest|localStorage|sessionStorage|indexedDB|\.files\b|\.download\s*=|\beval\(/.test(tour));
const wait = ms => new Promise(r=>setTimeout(r,ms));
const errors=[],downloads=[],network=[],screens=[],actions=[];
async function until(fn,label) {
  for(let i=0;i<300;i++) {
    if(errors.length)throw errors[0];
    if(fn())return;
    await wait(15);
  }
  throw Error('Timed out '+label);
}
async function open(suffix='', reduced=false, fast=false) {
  const vc = new VirtualConsole();
  vc.on('jsdomError',e=>errors.push(e)).on('error',e=>errors.push(e));
  let mounted;
  const dom = new JSDOM(html,{url:url+suffix, runScripts:'dangerously', pretendToBeVisual:true, virtualConsole:vc, beforeParse(w) {
    Object.assign(w,{Response,DecompressionStream,Blob,TextDecoder,TextEncoder,structuredClone,scrollTo(){},scrollBy(){},fetch(u){network.push(u);throw Error('Network')}});
    Object.defineProperty(w,'crypto',{value:webcrypto});
    // The embedded challenge replaces the entire workspace body, removing
    // the script that launched it. Record its bytes as the loader inserts it.
    const swap=w.Comment.prototype.replaceWith;
    w.Comment.prototype.replaceWith=function(...nodes) {
      if(this.data==='entry' && nodes[0]?.tagName==='SCRIPT') mounted=nodes[0].textContent;
      return swap.apply(this,nodes);
    };
    w.HTMLElement.prototype.scrollIntoView=()=>{};
    w.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','')};
    w.HTMLDialogElement.prototype.close=function(){if(this.open){this.removeAttribute('open');this.dispatchEvent(new w.Event('close'))}};
    w.HTMLCanvasElement.prototype.getContext=()=>suffix.includes('tool=review') ? {clearRect(){},fillRect(){},strokeRect(){}} : null;
    w.ResizeObserver=class{observe(){} disconnect(){}};
    w.matchMedia=q=>({matches:reduced&&q.includes('reduced-motion'),addEventListener(){}});
    w.URL.createObjectURL=()=>{downloads.push('object URL');return 'blob:offline'};
    w.URL.revokeObjectURL=()=>{};
    const timer=w.setTimeout.bind(w);
    w.setTimeout=(fn,ms,...args)=>timer(fn,fast && fn?.name==='advance' ? 110 : ms,...args);
    w.document.addEventListener('click',e=>{
      const target=e.target;
      if(target.id==='hub-tour')return;
      if(target.matches('input[type=file],a[download],#ipKit,#ipRunExport,#batch-download,[data-repair="accept"],[data-repair="kit"],[data-repair="open"]'))downloads.push(target.id);
      if(target.matches('button,summary,a'))actions.push(target.id||target.getAttribute('href')||target.dataset.case||target.textContent);
      const a=target.closest('a[href]');
      if(!a)return;
      const href=a.getAttribute('href');
      if(href.startsWith('#'))return;
      e.preventDefault();
      network.push(href);
    },true);
  }});
  const w=dom.window,d=w.document,$=s=>d.querySelector(s),ui=id=>$('#hub-tour')?.shadowRoot?.getElementById(id);
  await until(()=>$('main'), 'app launch');
  const replaced=suffix.includes('tool=challenge');
  assert.equal(d.scripts.length,replaced?0:1);
  const app=replaced?mounted:d.scripts[0].textContent;
  assert(app && app===mounted);
  assert(policy(html).includes(sha(app)));
  assert($('meta[http-equiv="Content-Security-Policy"]').content.includes(sha(app)));
  if(suffix.includes('tool=review')) {
    // jsdom does not automatically execute ES modules. Run the exact source
    // after checking its hash, as in the app's existing offline regression test.
    await w.eval('(async()=>{'+app+'\n})();');
  }
  const state=()=>ui('number')?.textContent.trim();
  async function screen(n) {
    await until(()=>{
      if(ui('heading')?.textContent.includes('unavailable'))throw Error('Tour could not reach '+n+' from '+state()+', '+actions.slice(-3));
      return state()?.includes(String(n).padStart(2,'0')+' / ');
    }, 'step '+n+', previous '+state());
    const mark=$('[data-hub-tour-mark]');
    assert(mark && !mark.closest('[hidden],[inert],details:not([open]),dialog:not([open])'),'Visible marker '+n);
    assert.equal(d.querySelectorAll('[data-hub-tour-mark]').length,1);
    screens.push(n);
    console.log(n, ui('heading').textContent);
    switch(n) {
      case 1:assert.equal(d.body.dataset.screen,'home');break;
      case 2:assert.match(mark.textContent,/LCD display.*Exit 0.*False success/s);break;
      case 3:assert.equal(mark.dataset.active,'2');assert.match(mark.textContent,/Returns 0/);break;
      case 4:
        assert.equal(mark.querySelectorAll('button.uses').length,7);
        assert.match(mark.textContent,/4 programs still report success/);
        break;
      case 5:assert.match(mark.textContent,/Exit 1.*Returns −4.*Error reported/s);break;
      case 6:assert.equal(mark.hash,'#industry/industrial-automation');break;
      case 7:assert.equal($('#industry').value,'industrial-automation');assert.match(mark.textContent,/reports/);break;
      case 8:assert.equal(mark.hash,'#reference/cleanup');assert.match(mark.textContent,/PR #13/);break;
      case 9:assert.match($('main h1').textContent,/Raspberry Pi/);assert.match(mark.textContent,/QNX 8.*QEMU.*Simulated/);break;
      case 10:assert.match(mark.textContent,/Closed.*Success/s);break;
      case 11:assert.match(mark.textContent,/EBADF.*−4.*False success/s);assert.match($('.rp-total').textContent,/3 of 7/);break;
      case 12:assert.match(mark.textContent,/66.*return 1/s);assert.match($('.rp-total').textContent,/4 of 7/);break;
      case 13:assert.match(mark.textContent,/6 of 7.*Light sensor.*Missed error/s);break;
      case 14:assert.match(mark.textContent,/6 of 7.*LCD display.*Lost pass.*Regained/s);break;
      case 15:assert.match(mark.textContent,/7 of 7/);break;
      case 16:assert.match(mark.textContent,/6\/7.*7\/7.*macOS.*Needed/s);assert(!$('[data-repair="kit"]'));break;
      case 17:assert.match(mark.textContent,/7\/7.*Four LCD controls/s);break;
      case 18:
        assert.match(mark.textContent,/Download repair kit/);
        assert($('[data-repair="accept"]') && !$('.rp-history'));
        assert.equal(ui('next').textContent,'Replay');
        assert(ui('toggle').hidden);
    }
  }
  return {w,d,$,ui,screen,close:()=>w.close()};
}
async function journey(auto) {
  const start=screens.length;
  let p=await open('',false,true);
  try {
    for(let n=1;n<=18;n++) {
      await p.screen(n);
      if(n===1&&!auto) {
        assert.equal(p.ui('toggle').textContent,'Pause');
        for(const state of ['Play','Pause','Play']) {
          p.ui('toggle').click();
          assert.equal(p.ui('toggle').textContent,state);
        }
      }
      if(!auto && n!==18) {
        assert.equal(p.ui('toggle').textContent,'Play');
        if(n===1){
          await wait(170);
          assert.equal(p.d.body.dataset.screen,'home','pause must cancel the automatic next step');
        } else {
          assert.equal(p.ui('next').getRootNode().activeElement?.id,'next','manual navigation retains Next focus at step '+n);
        }
      }
      if(n===18)break;
      if(!auto){ p.ui('next').focus(); p.ui('next').click(); }
      assert.equal(p.w.location.search,'');
    }
    p.ui('exit').click();
    assert(!p.$('#hub-tour')&&!p.$('[data-hub-tour-mark]'));
    assert.equal(p.d.activeElement.dataset.repair,'kit');
    p.$('[data-repair="cancel"]').click();
    await until(()=>p.$('[data-repair="review"]'),'review restored after exit');
    assert(!p.$('.rp-history'));
    assert.equal(screens.length-start,18);
  } finally{p.close()}
}
async function main() {
  await journey(false);
  await journey(true);
  const p=await open('',true,true);
  await p.screen(1);
  assert.equal(p.ui('toggle').textContent,'Play');
  await wait(230);
  assert.equal(p.d.body.dataset.screen,'home');
  p.ui('toggle').click();
  assert.equal(p.ui('toggle').textContent,'Pause');
  Object.defineProperty(p.d, 'hidden',{value:true,configurable:true});
  p.d.dispatchEvent(new p.w.Event('visibilitychange'));
  assert.equal(p.ui('toggle').textContent,'Play');
  delete p.d.hidden;
  p.ui('toggle').dispatchEvent(new p.w.KeyboardEvent('keydown',{key:'Escape',bubbles:true,composed:true,cancelable:true}));
  assert(!p.$('#hub-tour')&&!p.$('[data-hub-tour-mark]'));
  p.$('.home-actions a[href="#registry"]').click();
  await until(()=>p.$('#search'),'usable marketplace after exit');
  p.close();
  const deep=await open('?tool=workspace#home');
  await until(()=>deep.d.body.dataset.screen==='home','unguided home');
  assert(!deep.$('#hub-tour'));
  assert(deep.$('.home-tools a[href="#port-review/libarchive"]'));
  assert.equal(deep.$('.featured-sample .sample-action').getAttribute('href'),'?tool=challenge#35-61');
  deep.w.location.hash='libraries';
  await until(()=>deep.$('#port-rows button') || deep.$('#port-batch-open'),'library workspace');
  assert.equal(deep.$('#port-rows').children.length,4);
  deep.$('#port-batch-open').click();
  await until(()=>deep.d.querySelectorAll('#batch-rows tr[data-state="matched"]').length===5,'four library check');
  assert.match(deep.$('#batch-status').textContent,/Recorded QNX 8\.0\.0.*QEMU.*4 of 4 libraries matched.*12 cases/);
  deep.$('#batch-example').click();
  assert.match(deep.$('#batch-status').textContent,/Bundled Mac results/);
  deep.$('#dialog').close();
  deep.w.location.hash='port-review/libarchive';
  await until(()=>deep.$('#pv-trace tr'), 'published utility runs');
  assert.equal(deep.d.querySelectorAll('#pv-trace tr').length,2);
  assert.match(deep.$('#pv-trace').textContent,/bsdcpio_test_owner_parse.*Pass restored/);
  deep.w.location.hash='port-review';
  await until(()=>deep.$('#pv-rows button'), 'published library results');
  assert.equal(deep.d.querySelectorAll('#pv-rows button').length,11);
  deep.$('[data-mode=guest]').click();
  assert.match(deep.$('#pv-notice').textContent,/4\/7.*6\/7/);
  assert.match(deep.$('#pv-result tbody tr').textContent,/LCD 1602.*Lost pass/);
  await until(()=>deep.$('#pv-go a')?.getAttribute('href')==='?tool=challenge#35-61','linked review');
  deep.close();
  const challenge=await open('?tool=challenge#35-61');
  assert(!challenge.$('#hub-tour'));
  assert.equal(challenge.$('header a[aria-label="QNX Hub home"]').getAttribute('href'),'?tool=workspace#home');
  assert.equal(challenge.$('#pair').value,'35-61');
  assert(challenge.$('#findings').hidden);
  challenge.$('#submit').click();
  assert.match(challenge.$('#repair').textContent,/Set 63 .*7\/7/);
  assert(!challenge.$('#verify').open);
  challenge.close();
  assert.deepEqual(network,[]);
  assert.deepEqual(downloads,[]);
  assert.deepEqual(errors,[]);
  console.log('PASS 18 manual and 18 automatic steps, keyboard focus, pause, reduced motion, background pause, Escape, direct links, one display repair and separate library checks, unchanged original app and CSP hashes. Zero downloads or external requests.');
}
main().catch(e=>{console.error(e.stack?.slice(0,1200));console.error(actions);process.exit(1)});

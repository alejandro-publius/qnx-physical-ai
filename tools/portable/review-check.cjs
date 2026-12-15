const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const {createHash,webcrypto}=require('node:crypto');
const {JSDOM,VirtualConsole}=require('jsdom');
const {page,network}=require(path.resolve('scripts/regression-dom.cjs'));
const file=path.join(__dirname,'QNX-Hub-Offline.html'),html=fs.readFileSync(file,'utf8');
const source=fs.readFileSync('QNX-Hub-Review.html','utf8');
const canonical=pathToFileURL(file).href;
const original=new JSDOM(source).window.document;
const code=original.querySelector('script').textContent;
const policy=d=>d.querySelector('meta[http-equiv=Content-Security-Policy]').content;
const csp=html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
const hash=script=>"'sha256-"+createHash('sha256').update(script).digest('base64')+"'";
const loader=html.match(/<script>([\s\S]*)<\/script>/)[1];
assert(csp.includes(hash(loader)));
for(const slot of ['review','workspace']){
  const encoded=html.split('id="packed-'+slot+'">')[1].split('</div>')[0];
  const compressed=Buffer.from(encoded,'base64');
  assert(loader.includes(createHash('sha256').update(compressed).digest('base64')));
  const originalBytes=require('node:zlib').gunzipSync(compressed).toString();
  if(slot==='review')assert(originalBytes===source.replaceAll('\r\n','\n'),'altered review');
  const selected=originalBytes.match(/<script(?: type="module")?>([\s\S]*?)<\/script>/)[1];
  assert(csp.includes(hash(selected)),'missing script digest for '+slot);
}
assert(!csp.includes("'unsafe-eval'"));
assert(!csp.match(/script-src[^;]*'unsafe-inline'/));
for(const h of policy(original).match(/'sha256-[^']+'/g))assert(csp.includes(h));
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const until=async test=>{for(let n=0;n<400;n++){if(test())return;await wait(12)}throw Error('Timed out '+test.toString())};
const errors=[];
const open=async(suffix)=>{
  let blob;
  const vc=new VirtualConsole();vc.on('jsdomError',e=>{errors.push(e);console.error(e.message.slice(0,200))});
  const dom=new JSDOM(html,{url:canonical+suffix,runScripts:'dangerously',pretendToBeVisual:true,virtualConsole:vc,beforeParse(w){
    Object.assign(w,{Response,DecompressionStream,Blob,TextDecoder,TextEncoder,structuredClone,scrollTo(){},fetch(url){network.push(url);throw Error('Network')}});
    Object.defineProperty(w,'crypto',{value:webcrypto});
    w.HTMLElement.prototype.scrollIntoView=()=>{};
    w.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','')};
    w.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open')};
    w.HTMLCanvasElement.prototype.getContext=()=>({clearRect(){},fillRect(){},strokeRect(){}});
    w.matchMedia=()=>({matches:false,addEventListener(){}});
    w.URL.createObjectURL=b=>{blob=b;return 'blob:offline'};
    w.URL.revokeObjectURL=()=>{};
    w.HTMLAnchorElement.prototype.click=()=>{};
  }});
  const w=dom.window,d=w.document,$=s=>d.querySelector(s),get=id=>d.getElementById(id);
  await until(()=>!!d.querySelector('main'));
  assert.equal(d.scripts.length,1);
  assert(csp.includes(hash(d.scripts[0].textContent)));
  if(suffix.includes('tool=review')){
    assert.equal(policy(d),policy(original));
    assert(d.scripts[0].textContent===code,'review script changed');
    assert.equal($('header .brand').getAttribute('href'),'#impact','brand changed before snapshot');
    // jsdom does not run ES modules. Execute the unchanged reviewed module
    // in its own document exactly as scripts/regression-dom.cjs does.
    await w.eval('(async()=>{'+code+'\n})();');
    await until(()=>$('header .brand').getAttribute('aria-label')==='QNX Hub · Home');
    await until(()=>!get('ipFieldBody').hidden && get('wOutcomes').children.length===3);await wait(100);
    assert.equal($('header .brand').href,canonical+'?tool=workspace#home');
  }else await until(()=>d.body.dataset.screen);
  return {w,d,$,get,save:async id=>{blob=null;get(id).click();assert(blob,id);return blob.text()},close:()=>w.close()};
};
async function main(){
  const home=await open('');
  assert.equal(home.d.body.dataset.screen,'home');
  home.w.location.hash='registry';await until(()=>home.get('cards'));
  const paths=Array.from(home.d.querySelectorAll('#example-projects a'),a=>a.getAttribute('href'));
  for(const k of ['play','sensor','impact','combined','field','select'])assert(paths.includes('?tool=review#'+k),k);
  assert(!home.d.querySelector('a[href*="QNX-Hub-Review.html"]'));
  home.close();
  for(const key of ['play','sensor','impact','combined','field','select']){
    const v=await open('?tool=review'+(key==='select'?'':'#'+key));
    const {w,d,$,get}=v;
    assert.equal(w.location.hash,'#'+key);
    if(key==='play'){
      await until(()=>!get('playground').hidden&&!get('pgBody').hidden);
      assert.match(get('pgProof').textContent,/Both clients match recorded QNX service/);
      get('pgSteps').children[4].click();
      assert.equal(get('pgAt').value,'47');
      get('pgNext').click();
      assert.equal(get('pgAt').value,'48');
    }
    if(key==='sensor'){
      await until(()=>!get('sensor').hidden&&get('stOutcomes').children.length===3);
      get('stReduce').click();
      assert.deepEqual(JSON.parse(await v.save('stCase')),JSON.parse(fs.readFileSync('climate/example.json','utf8')));
    }
    if(key==='impact'){
      await until(()=>!get('impact').hidden&&get('ipMatrix').children.length===7);
      assert.match(get('ipMatched').textContent,/7\/7 exact matches/);
      w.location.hash='writes';await until(()=>!get('writes').hidden&&get('wOutcomes').children.length===3);
      const output=await v.save('wSave');
      const standalone=new JSDOM(output).window.document;
      assert.equal(standalone.scripts.length,1);
      assert(standalone.scripts[0].textContent===code,'standalone script changed');
      assert.equal(policy(standalone),policy(original));
      assert.equal(standalone.querySelector('header .brand').getAttribute('href'),'#impact');
      assert(!output.includes('?tool=workspace')&&!output.includes('offlineRuntime'));
      const reopened=await page(output);assert(!reopened.el('writes').hidden);reopened.close();
      w.history.back();await until(()=>w.location.hash==='#impact'&&!get('impact').hidden);
      console.log('PASS standalone replay reopens with original CSP, original brand, no Hub bootstrap. Browser back restores patch review.');
    }
    if(key==='combined'){
      await until(()=>!get('ipRunOutput').hidden);
      assert.match(get('ipDecision').textContent,/7\/7 passed · 4 controls matched/);
      assert(get('ipRunRows').textContent.includes(JSON.parse(fs.readFileSync('climate/verified/seven-qnx.json')).digest));
    }
    if(key==='field'){
      await until(()=>!get('ipFieldBody').hidden);
      assert.match(get('ipFieldControls').textContent,/9 \/ 9/);
      assert.deepEqual(JSON.parse(await v.save('ipFieldSave')),JSON.parse(fs.readFileSync('twins/bench/field/host.json')));
    }
    if(key==='select')assert(!get('finder').hidden);
    console.log('PASS direct route',key,'with home link');
    v.close();
  }
  const back=await open('?tool=workspace#home');assert.equal(back.d.body.dataset.screen,'home');back.close();
  assert.equal(network.length,0);assert.equal(errors.length,0);
  console.log('PASS original script hashes, return home, no network calls.');
}
main().catch(e=>{console.error(e.stack?.slice(0,1200));process.exit(1)});

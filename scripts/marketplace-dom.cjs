// Local application-level integration test. No listener or network traffic.
// Run from QNX-Hub with jsdom and Node's --experimental-vm-modules flag.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const {Readable}=require('node:stream'),{webcrypto}=require('node:crypto');
const {JSDOM}=require('jsdom'),{page}=require('./regression-dom.cjs');
async function main(){
  const {hubServer}=await import('../lib/server.mjs');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hub-market-'));
  const server=hubServer({registry:path.resolve('registry'),data:dir});
  const handler=server.listeners('request')[0];
  const origin='http://127.0.0.1:4173';
  const api=async(route,options={})=>{
    const url=new URL(route,origin);
    assert.equal(url.origin,origin);
    assert.equal(options.method||'GET','GET');
    const req=Object.assign(Readable.from([]),{url:url.pathname,method:'GET',headers:{host:url.host,...options.headers},socket:{localPort:4173}});
    const headers=new Headers();
    let status=0,body;
    await handler(req,{
      setHeader(k,v){headers.set(k,v)},
      writeHead(n,h){status=n;for(const [k,v] of Object.entries(h))headers.set(k,v)},
      end(value){body=value}
    });
    assert.equal(status,200,route+' · '+String(body).slice(0,114));
    return new Response(body,{status,headers});
  };
  let dom,view;
  try{
    const home=await (await api('/')).text();
    dom=new JSDOM(home,{url:origin+'/',runScripts:'outside-only',pretendToBeVisual:true});
    const w=dom.window,doc=w.document,context=dom.getInternalVMContext(),source=new Map();
    Object.assign(w,{TextDecoder,TextEncoder,structuredClone,fetch:api,Response,Blob,scrollTo(){}});
    Object.defineProperty(w,'crypto',{value:webcrypto});
    w.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open')};
    w.HTMLElement.prototype.scrollIntoView=()=>{};
    w.matchMedia=()=>({matches:false,addEventListener(){}});
    const link=async(id,parent)=>{
      const url=new URL(id,parent?.identifier||origin);
      if(!source.has(url.href)){
        const response=await api(url);
        assert.match(response.headers.get('content-type'),/javascript/);
        source.set(url.href,new vm.SourceTextModule(await response.text(),{identifier:url.href,context}));
      }
      return source.get(url.href);
    };
    const app=await link('/app.mjs');await app.link(link);await app.evaluate();
    const $=s=>doc.querySelector(s),all=s=>Array.from(doc.querySelectorAll(s));
    assert.equal(all('.platform-section a.portal').length,6,$('main').textContent.slice(0,168));
    const first=$('.platform-section a.portal');
    assert.equal(first.hash,'#sensor');
    w.location.hash='registry';
    await new Promise(done=>w.addEventListener('hashchange',done,{once:true}));
    const change=(id,value,type='input')=>{$('#'+id).value=value;$('#'+id).dispatchEvent(new w.Event(type,{bubbles:true}))};
    for(const q of ['sht31','CRC','Humidity','sigrok','sht3x']){
      change('search',q);
      assert.equal(all('#example-projects a').length,1);
      assert.equal($('#example-projects a').hash,'#sensor');
      assert.equal($('#count').textContent,'1');
    }
    change('compat','native','change');assert.equal($('#example-projects a').hash,'#sensor');
    assert.match($('#example-projects a').textContent,/QNX 8 · QEMU/);
    change('search','compare revisions');assert($('#example-projects').hidden);
    change('search','SHT31');
    change('compat','host','change');assert(!$('#example-projects').hidden);
    change('search','compare revisions');assert.equal($('#example-projects a').hash,'#compare');
    change('search','SHT31');const route=$('#example-projects a');
    const response=await api(route.href);const html=await response.text();
    assert(html===fs.readFileSync('QNX-Hub-Review.html','utf8'));
    assert.match(response.headers.get('content-security-policy'),/wasm-unsafe-eval/);
    view=await page(html);
    view.w.location.hash=route.hash;
    await view.until(()=>!view.el('sensor').hidden&&view.el('stOutcomes').children.length===3);
    view.el('stReduce').click();
    assert.deepEqual(JSON.parse(await view.save('stCase')),JSON.parse(fs.readFileSync('climate/example.json','utf8')));
    assert(!server.listening);
    console.log('PASS home → searchable project → host/QNX filters → review route → three-client replay → verified case. In-memory GET handlers only.');
  }finally{
    view?.close();dom?.window.close();fs.rmSync(dir,{force:true,recursive:true});
  }
}
main().catch(e=>{console.error(e);process.exitCode=1});

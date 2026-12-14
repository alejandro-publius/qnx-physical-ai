// Optional DOM smoke test. Run from this trusted source tree with jsdom installed.
// Only evaluate the bundled reviewer. Network access, rendering and downloads are stubbed here.
const {JSDOM}=require('jsdom'), fs=require('node:fs'), assert=require('node:assert/strict');
const {createHash,webcrypto}=require('node:crypto');
const read=file=>fs.readFileSync(file,'utf8');
const src='QNX-Hub-Review.html';
const example=JSON.parse(read('lcd/examples/write194.json'));
const network=[];
const delay=()=>new Promise(done=>setTimeout(done,15));
async function page(html) {
  const dom=new JSDOM(html,{runScripts:'outside-only',url:'file:///review.html',pretendToBeVisual:true});
  const w=dom.window, d=w.document, el=id=>d.getElementById(id);
  const js=d.querySelector('script[type=module]').textContent;
  const policy=d.querySelector('meta[http-equiv="Content-Security-Policy"]').content;
  assert(policy.includes("'sha256-"+createHash('sha256').update(js).digest('base64')+"'"));
  let download;
  Object.assign(w,{Blob,Response,DecompressionStream,TextEncoder,TextDecoder,structuredClone,scrollTo:()=>{},fetch:(url)=>{network.push(url);throw Error('Network access')}});
  Object.defineProperty(w,'crypto',{value:webcrypto});
  w.HTMLCanvasElement.prototype.getContext=()=>({clearRect(){},fillRect(){},strokeRect(){}});
  w.HTMLElement.prototype.scrollIntoView=()=>{};
  w.URL.createObjectURL=b=>{download=b;return 'blob:offline'};
  w.URL.revokeObjectURL=()=>{};
  w.HTMLAnchorElement.prototype.click=()=>{};
  await w.eval('(async()=>{'+js+'\n})();');
  const until=async check=>{for(let n=0;n<240;n++){if(check())return;await delay()}throw Error('Timeout '+check.toString()+' '+el('rgNotice')?.textContent)};
  await until(()=>el('wOutcomes')?.children.length===3);
  const readField=name=>d.querySelector('meta[name="'+name+'"]').content;
  if(readField('lcd-native'))await until(()=>el('wReturn').textContent.includes('12 / 12'));
  return {el,d,w,blob:()=>download,readField,until,close:()=>dom.window.close(),change(id,val){el(id).value=val;el(id).dispatchEvent(new w.Event('change'))},
    async save(id){download=null;el(id).click();assert.ok(download,'missing download');return download.text()},
    async upload(id,txt){const f=el(id);Object.defineProperty(f,'files',{configurable:true,value:[{size:txt.length,text:async()=>txt}]});await f.onchange({target:f})}
  };
}
async function main(){
 const source=read(src).replace('name="hub-home" content=""','name="hub-home" content="review"');
 const {contributionKit}=await import('../lib/contribution.mjs');
 const {selectionData}=await import('../lib/selection.mjs');
 const {checkoutModel,wrap}=await import('../twins/bench/i2c/checkout/suite.mjs');
 const {inspectCheckout}=await import('../twins/bench/i2c/checkout/judge.mjs');
 const {reviewText}=await import('../twins/bench/i2c/checkout/report.mjs');
 const {sha}=await import('../twins/bench/i2c/matrix.mjs');
 const kits={LCD:contributionKit().kit,Seven:selectionData().kit};
 const model=checkoutModel();
 const raw=name=>read('twins/bench/i2c/checkout/'+name+'.json');
 const pair=await Promise.all(['library','fixed'].map(n=>inspectCheckout(JSON.parse(raw(n)),model,sha)));
 // Deliberately different source fingerprint to exercise an unmatched recording. In memory only.
 const alt=JSON.parse(raw('fixed')).data;
 alt.files[model.paths.findIndex(p=>p.endsWith('/lcd-1602.c'))]=sha('test-only');
 const alternate=JSON.stringify(wrap(alt));
 const p=await page(source);
 const {w,d,el,until}=p;
 const s=k=>el('rg'+k),txt=k=>s(k).textContent;
 const upload=async files=>{
   const f=s('Files');
   Object.defineProperty(f,'files',{configurable:true,value:files.map(([name,data])=>Object.assign(new Blob([data]),{name}))});
   f.onchange({target:f});await until(()=>!txt('Notice').includes('Checking'));
 };
 const report=n=>[n,fs.readFileSync('contribute/records/'+n)];
 const kit=async name=>{s('Kit').click();assert(kits[name].equals(Buffer.from(await p.blob().arrayBuffer())))};
 await until(()=>!s('Content').hidden);

 assert.match(txt('Headline'),/1,299/);
 assert.match(txt('Metrics'),/7,790/);assert.match(txt('PairSummary'),/3 fixed/);
 await kit('LCD');
 s('Jumps').firstElementChild.click();assert.equal(s('At').value,'0');
 s('Steps').children[3].click();assert.equal(s('At').value,'4');
 assert.match(await p.save('rgNote'),/7,790/);
 s('Story').firstElementChild.click();assert.match(txt('Case'),/194/);assert.match(txt('Kind'),/QNX/);
 s('Story').children[1].click();s('Steps').children[0].click();assert.equal(s('At').value,'1');
 s('Rows').click();assert(!s('Raw').hidden);
 for(const [k,n] of [['guard',0],['changed',7680],['cleanup',7794],['miss',1299]]){
   p.change('rgExample',k);await until(()=>!txt('Notice').includes('Checking'));assert.match(txt('Headline'),new RegExp(n.toLocaleString('en-US')));
 }
 console.log('PASS all four examples, slot buttons, ZIP and saved QNX pair');
 await upload([report('caught.json'),report('repair.json')]);
 assert.match(txt('Notice'),/Imported/);assert.match(txt('PairSummary'),/3 fixed/);
 await upload([report('repair.json'),report('caught.json')]);assert.match(txt('PairSummary'),/3 regressed/);
 assert(!s('Swap').hidden);s('Swap').click();assert.match(txt('PairSummary'),/3 fixed/);
 await upload([report('miss.json.gz'),report('caught.json')]);assert.match(txt('Notice'),/Imported/);
 const old=txt('Metrics');
 await upload([report('miss.json.gz'),report('repair.json')]);assert.match(txt('Notice'),/same source/);assert.equal(old,txt('Metrics'));
 await upload([['bad.json',JSON.stringify({...JSON.parse(report('caught.json')[1]),digest:'f'.repeat(64)})]]);assert.match(txt('Notice'),/checksum/);assert.equal(old,txt('Metrics'));
 console.log('PASS forward, reversed, aligned, unrelated and malformed reports');
 w.location.hash='checkouts';await until(()=>!s('Suite').hidden);
 assert.match(txt('SuiteTitle'),/3 → 7/);assert.equal(s('SuiteRows').children.length,7);
 await kit('Seven');
 assert.equal(await p.save('rgSuiteNote'),reviewText(model,pair));
 s('Reverse').click();assert.match(txt('SuiteLead'),/4 regressed/);
 await upload([['a.json',raw('fixed')],['b.json',alternate]]);
 assert.match(await p.save('rgSuiteNote'),/New inputs/);assert.match(txt('Coverage'),/6\/7/);assert.match(txt('Detail'),/Run this checkout/);
 s('SuiteRows').lastElementChild.click();assert.match(txt('Detail'),/PCA9685/);
 await upload([['a.json',raw('library')]]);assert.match(txt('SuiteTitle'),/3 of 7/);
 assert(s('Reverse').hidden);
 console.log('PASS two checkout reports, one unknown build, reverse, single and second ZIP');
 w.location.hash='writes';await until(()=>!el('writes').hidden);await p.upload('wFile',JSON.stringify(example));
 await until(()=>el('wReturn').textContent.includes('12 / 12'));
 const q=await page(await p.save('wSave'));
 assert(!q.el('writes').hidden);
 const saved=await q.save('r-share');
 const a=await page(saved);assert.equal(a.readField('lcd-native'),'');assert.equal(a.readField('lcd-replay'),'');assert(!a.el('restart').hidden);
 assert(!saved.includes(q.readField('lcd-native')));
 console.log('PASS previous replay privacy and routing');
 for(const x of [a,p,q])x.close();
 assert.deepEqual(network,[]);
}
module.exports={page,network};
if(require.main===module)main().catch(e=>{console.error((e.stack||e.message).slice(0,950));process.exit(1)});

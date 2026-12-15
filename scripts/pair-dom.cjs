// Offline DOM rehearsal. No identity, browser engine or independent use is inferred.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {JSDOM}=require('jsdom');
const {createHash}=require('node:crypto');
const {page,network}=require('./regression-dom.cjs');

function reviewer(source){
  const {window:w}=new JSDOM(source,{runScripts:'outside-only',url:'file:///Start-Here.html'});
  const d=w.document,el=id=>d.getElementById(id);
  let saved;
  Object.assign(w,{Blob,fetch:()=>{throw Error('Unexpected network access')}});
  w.URL.createObjectURL=blob=>{saved=blob;return 'blob:test'};
  w.URL.revokeObjectURL=()=>{};
  w.HTMLAnchorElement.prototype.click=function(){assert.equal(this.download,'comparison.json')};
  const js=d.querySelector('script').textContent;
  const policy=d.querySelector('[http-equiv="Content-Security-Policy"]').content;
  assert.ok(policy.includes("'sha256-"+createHash('sha256').update(js).digest('base64')+"'"));
  w.eval(js);
  const change=(key,value)=>{el(key).value=value;el(key).dispatchEvent(new w.Event('change'))};
  const save=async()=>{saved=null;el('save').click();return saved?.text()};
  return {w,el,change,save,close:()=>w.close()};
}
async function main(){
  const {prepare}=await import('./private-review.mjs');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hub-dom-'));
  const folder=process.argv[2]?path.resolve(process.argv[2]):path.join(dir,'fresh');
  const read=f=>fs.readFileSync(path.join(folder,f),'utf8');
  const pages=[];
  const keep=p=>{pages.push(p);return p};
  try{
    if(!process.argv[2])await prepare(folder);
    const owner=keep(await page(read('QNX-Review-Desk.html'))),get=k=>owner.el('st'+k);
    const request=JSON.parse(read('request.json'));
    assert.equal(get('Pending').hidden,false);assert.equal(get('Count').textContent,'3 scheduled');
    assert.deepEqual(JSON.parse(await owner.save('stRequestFile')),request);
    assert.equal(await owner.save('stPage'),read('Start-Here.html'));
    const bad=keep(reviewer(read('Start-Here.html').replace(/name="hub-request" content="[^"]+"/,'name="hub-request" content="wrong"')));
    assert.equal(bad.el('error').hidden,false);assert.equal(await bad.save(),undefined);
    const u=keep(reviewer(read('Start-Here.html')));
    assert.equal(u.el('error').hidden,true,u.el('error').textContent);
    assert.equal(u.el('finish').hidden,true);assert.equal(await u.save(),undefined);
    for(const a of 'THWR')for(const b of 'THWR')for(const c of 'THWR'){
      u.change('fault1',a);u.change('fault2',b);u.change('fault3',c);
      assert.equal(u.el('error').hidden,true,u.el('error').textContent);
      assert.equal(u.el('finish').hidden,false);
      assert.equal(u.el('cases').querySelectorAll('.cell').length,12);
      assert.equal(u.el('cases').querySelectorAll('.skip').length,3);
      assert.match(u.el('agreement').textContent,/6 of 6/);
      const report=JSON.parse(await u.save());
      assert.equal(report.faults,a+b+c);
      assert.deepEqual(report.request,request);
    }
    u.change('assessment','Needs changes');u.change('fault3','');
    assert.equal(u.el('finish').hidden,true);assert.equal(await u.save(),undefined);
    u.change('fault3','H');assert.equal(u.el('assessment').value,'No assessment');
    u.change('assessment','Keep this test');
    const reply=await u.save(),value=JSON.parse(reply);
    assert.equal(value.assessment,'Keep this test');
    const original=await owner.save('stCase');
    for(const edit of [v=>v.request.id='0'.repeat(32),v=>v.recovery=v.failure,v=>v.serial='bad',v=>v.assessment='invalid']){
      const wrong=JSON.parse(reply);edit(wrong);await owner.upload('stFile',JSON.stringify(wrong));
      assert.equal(get('Notice').dataset.error,'true');
      assert.equal(await owner.save('stCase'),original);assert(get('Pair').hidden);
    }
    await owner.upload('stFile',reply);
    assert.equal(get('Pair').hidden,false,get('Notice').textContent);
    assert.match(get('PairText').textContent,/Keep this test/);
    assert.deepEqual(JSON.parse(await owner.save('stCase')),value.failure);
    get('Good').click();
    assert.deepEqual(JSON.parse(await owner.save('stCase')),value.recovery);
    get('Fail').click();
    assert.deepEqual(JSON.parse(await owner.save('stCase')),value.failure);
    get('Keep').click();
    fs.writeFileSync(path.join(dir,'retained.zip'),new Uint8Array(await owner.blob().arrayBuffer()));
    execFileSync('unzip',['-q','retained.zip'],{cwd:dir});
    assert.equal(fs.readFileSync(path.join(dir,'comparison.json'),'utf8'),reply);
    const output=execFileSync(process.execPath,['review.mjs','test','comparison.json','bounded.c'],{cwd:dir,encoding:'utf8'});
    assert.match(output,/PASS recovery/);
    get('Bits').children[3].click();assert(get('Pair').hidden);
    get('Handoff').click();await owner.upload('stFile',reply);
    assert.match(get('Notice').textContent,/Different review ID/);
    await owner.upload('stFile',read('request.json'));await owner.upload('stFile',reply);
    assert(!get('Pair').hidden);get('Dismiss').click();
    assert.equal(await owner.save('stCase'),original);
    assert.deepEqual(network,[]);
    console.log('PASS 64 reviewer choices, 12 timeline cells, 6 recorded outcomes per pair, assessment reset, rejected requests and edits, reopened pair, exported tests, fresh C run.');
  }finally{for(const p of pages)p.close();fs.rmSync(dir,{recursive:true,force:true})}
}
main().catch(e=>{console.error(e);process.exitCode=1});

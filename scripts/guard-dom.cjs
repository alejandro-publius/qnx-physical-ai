// Offline, end-to-end regression test. Requires jsdom and a POSIX C toolchain.
const {page,network}=require('./regression-dom.cjs');
const assert=require('node:assert/strict');
const {readFileSync,writeFileSync,mkdtempSync,rmSync}=require('node:fs');
const {join}=require('node:path');
const {tmpdir}=require('node:os');
const {execFileSync,spawnSync}=require('node:child_process');
const {gzipSync,gunzipSync}=require('node:zlib');

async function main(){
  const html=readFileSync(process.argv[2]||'QNX-Hub-Review.html','utf8');
  const p=await page(html.replace('name="hub-home" content=""','name="hub-home" content="guards"'));
  const $=key=>p.el('gd'+key),text=key=>$(key).textContent;
  const dir=mkdtempSync(join(tmpdir(),'guard-dom-'));
  async function load(body){
    const input=$('File');
    Object.defineProperty(input,'files',{configurable:true,value:[new Blob([body])]});
    await input.onchange({target:input});
  }
  const extract=async count=>{
    $('Next').click();
    const bytes=new Uint8Array(await p.blob().arrayBuffer());
    writeFileSync(join(dir,'kit.zip'),bytes);
    execFileSync('unzip',['-qo','kit.zip'],{cwd:dir});
    const report=JSON.parse(readFileSync(join(dir,'selection.json')));
    assert.equal(report.tests.length,count);
    return {bytes,report};
  };
  try{
    await p.until(()=>!$('Next').disabled);
    assert.equal(text('Score'),'12 / 12');
    $('Next').click();assert.equal(text('Score'),'12 / 13');
    assert.equal(text('Before'),'Expected11100100E4');
    assert.equal(text('After'),'Received0110010064');
    $('Next').click();assert.equal(text('Score'),'13 / 13');
    assert.deepEqual([...$('Programs').querySelectorAll('strong')].map(el=>el.textContent),['0 / 4','1 / 4','4 / 4']);
    const boxes=[...$('List').querySelectorAll('input')];
    for(const box of boxes){
      box.click();assert.notEqual(text('Score'),'13 / 13');box.click();assert.equal(text('Score'),'13 / 13');
    }
    $('List').querySelector('button').click();
    await p.until(()=>$('Panel').hidden);
    assert.ok(!p.el('sensor').hidden);
    assert.equal(p.el('stFault').value,'custom');
    p.change('stFault','.');
    assert.ok(!p.el('stBytes').querySelector('[data-crc="bad"]'));
    p.w.location.hash='guards';await p.until(()=>!$('Panel').hidden);
    assert.equal(text('Score'),'13 / 13');
    const {bytes}=await extract(4);
    execFileSync('make',['check'],{cwd:dir});
    const bad=spawnSync('./hub-test',[],{cwd:dir});assert.equal(bad.status,0);
    if(process.argv[3])writeFileSync(process.argv[3],bytes,{flag:'wx',mode:0o600});
    console.log('PASS 12/12 → 12/13 → 13/13, all four removals, inspect and repair bit 23, export and compile');

    // A fresh defect in the OTHER word, absent from the measured matrix.
    const {change}=await import('../climate/edits.mjs');
    const source=change(readFileSync(join(dir,'bounded.c'),'utf8'),['humidity high bit',
      'sht3x_crc8(&rawData[3], 2) != rawData[5]','((sht3x_crc8(&rawData[3], 2) ^ rawData[5]) & 127) != 0']);
    const file=join(dir,'new.c'),scan=join(dir,'scan.json.gz');
    writeFileSync(file,source);
    const trial=spawnSync(process.execPath,['climate/check.mjs','candidate',file,scan],{encoding:'utf8'});
    assert.equal(trial.status,1,trial.stderr);
    assert.equal(JSON.parse(trial.stdout).mismatches,12);
    execFileSync('make',['check','SAMPLE=new.c'],{cwd:dir});
    const input=readFileSync(scan);
    await load(input);
    assert.equal(text('Score'),'14 / 14',text('Notice'));
    const {report}=await extract(5);
    assert.ok(report.tests.some(row=>row.id==='frame 1 bit 47'));
    $('List').querySelector('[aria-label="Inspect frame 1 bit 47"]').click();
    await p.until(()=>$('Panel').hidden);
    assert.match(p.el('stDelta').textContent,/frame 1 bit 47/);
    assert.equal(p.el('stOutcomes').children.length,4);
    p.w.location.hash='guards';await p.until(()=>!$('Panel').hidden);
    const result=spawnSync('make',['check','SAMPLE=new.c'],{cwd:dir,encoding:'utf8'});
    assert.notEqual(result.status,0);assert.match(result.stderr,/FAIL frame 1 bit 47/);
    const edited=JSON.parse(gunzipSync(input));edited.digest='f'.repeat(64);
    await load(gzipSync(JSON.stringify(edited)));
    assert.match(text('Notice'),/rejected/);assert.equal(text('Score'),'14 / 14');
    $('Reset').click();assert.equal(text('Score'),'12 / 12');
    assert.deepEqual(network,[]);
    console.log('PASS fresh humidity edit escaped 4 tests, 12 mismatches, returned scan selected 5 tests, caught bit 47, rejected changed digest, no network');
  }finally{p.close();rmSync(dir,{recursive:true,force:true})}
}
main().catch(error=>{console.error(error);process.exitCode=1});

// Offline integration test. The kit is extracted into a clean directory.
// No uploads, sample patch execution, network listeners or VM are needed.
const {page,network}=require('./regression-dom.cjs');
const assert=require('node:assert/strict');
const {readFileSync,writeFileSync,mkdtempSync,rmSync}=require('node:fs');
const {join}=require('node:path');
const {tmpdir}=require('node:os');
const {execFileSync}=require('node:child_process');

async function main(){
  const html=readFileSync(process.argv[2]||'QNX-Hub-Review.html','utf8');
  const p=await page(html.replace('name="hub-home" content=""','name="hub-home" content="impact"'));
  const {diff,withRevision}=await import('../twins/bench/i2c/recovery/apps.mjs');
  const {readSource}=await import('../twins/bench/i2c/checkout/suite.mjs');
  const $=key=>p.el('ip'+key),text=key=>$(key).textContent;
  const totals=()=>[...$('Totals').children].slice(1).map(n=>Number(n.textContent.split(' ')[0]));
  const ready=()=>p.until(()=>!$('Next').disabled||!$('Error').hidden);
  const temp=mkdtempSync(join(tmpdir(),'hub-impact-'));
  const save=async key=>{$(key).click();return Buffer.from(await p.blob().arrayBuffer())};
  const upload=async body=>{
    const input=$('File');
    Object.defineProperty(input,'files',{configurable:true,value:[new Blob([body])]});
    await input.onchange({target:input});
  };
  try{
    await ready();assert.equal(text('Error'),'');
    assert.deepEqual(totals(),[3,0,0]);
    assert.equal(text('Name'),'LCD 1602');
    assert.match(text('Rows'),/7,794 transfers/);
    const kit=await save('Kit');
    const local=join(temp,'kit.zip');writeFileSync(local,kit);
    execFileSync('unzip',['-q',local],{cwd:temp});
    const review=execFileSync(process.execPath,['scripts/review-patch.mjs','proposal.patch'],{cwd:temp,encoding:'utf8'});
    assert.match(review,/0 → 3/);
    assert.equal(readFileSync(join(temp,'proposal.patch'),'utf8'),diff(1));
    $('Next').click();await ready();assert.deepEqual(totals(),[3,7,3]);
    $('Next').click();await ready();assert.deepEqual(totals(),[7,7,7]);
    assert.equal($('MoreMotor').hidden,false);
    $('MoreMotor').click();assert.equal($('Variant').value,'wrapper');
    assert.equal($('MotorRows').querySelectorAll('.miss').length,2);
    $('MotorToggle').click();assert.equal($('MotorRows').querySelectorAll('.pass').length,2);
    const hostKit=await save('MotorKit');
    const {zip}=await import('../lib/archive.mjs');
    const {motorKitFiles}=await import('../twins/bench/motorkit/check.mjs');
    assert.deepEqual(hostKit,zip(motorKitFiles()));
    $('Other').click();await ready();
    assert.equal(text('Matched'),'6/7 exact matches');
    assert.equal(text('Name'),'LCD 1602');assert.ok($('Delta').hidden);
    console.log('PASS library changes, four caller fixes, separate host tests and per-file evidence withdrawal');

    const fixed=withRevision(63,(_,src)=>src);
    const env={PATH:process.env.PATH,GIT_CEILING_DIRECTORIES:tmpdir(),LC_ALL:'C'};
    for(let mask=0;mask<64;mask++){
      if(mask)await upload(diff(mask));
      else{$('Cases').children[0].click();await ready()}
      assert.equal(text('Error'),'');
      assert.equal(text('Matched'),'7/7 exact matches');
      assert.equal($('Delta').hidden,mask===63);
      if(mask===63)continue;
      const delta=await save('Delta');
      if(mask===1)assert.deepEqual(delta,readFileSync(join(temp,'remaining.patch')));
      withRevision(mask,cwd=>{
        execFileSync('git',['apply','--whitespace=error','-'],{cwd,input:delta,env});
        assert.deepEqual(readSource(cwd),fixed);
      });
    }
    console.log('PASS 64 source sets, all 63 exported follow-up patches applied by Git and reproduced the recorded repair');
    await upload(diff(1).replace('return status;','return status; /* private-change */'));
    assert.equal(text('Matched'),'0/7 exact matches');assert.ok($('Delta').hidden);
    assert.ok(!(await save('Note')).toString().includes('private-change'));
    assert.ok(!(await save('Kit')).includes('private-change'));
    const original=text('Title');
    for(const bad of [diff(1).replace('return I2C_SUCCESS;','return 321;'),diff(1).replaceAll('rpi_i2c.c','../file'),diff(1).repeat(2),'',new Uint8Array([255,0]),'x'.repeat(262145)]){
      await upload(bad);
      assert.equal($('Error').hidden,false);assert.equal(text('Title'),original);
    }
    await upload(diff(1));assert.equal($('Error').hidden,true);
    assert.deepEqual(network,[]);
    if(process.argv[3]){
      writeFileSync(join(process.argv[3],'QNX-Patch-Kit.zip'),kit,{flag:'wx',mode:0o600});
      writeFileSync(join(process.argv[3],'QNX-MotorKit.zip'),hostKit,{flag:'wx',mode:0o600});
    }
    console.log('PASS shared library invalidation, invalid patch rejection, source privacy, CLI from ZIP and zero network requests');
  }finally{p.close();rmSync(temp,{recursive:true,force:true})}
}
main().catch(error=>{console.error(error);process.exitCode=1});

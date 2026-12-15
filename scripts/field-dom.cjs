// Test the offline review from the first decision through the portable kit.
// Optionally check a local copy of the pinned 12 inputs without writing to it.
const assert=require('node:assert/strict');
const {readFileSync,mkdtempSync,writeFileSync,rmSync}=require('node:fs');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {execFileSync}=require('node:child_process');
const {createHash}=require('node:crypto');
const {page,network}=require('./regression-dom.cjs');
const read=p=>readFileSync(p,'utf8');
const record=JSON.parse(read('twins/bench/field/host.json'));
const fieldOutcomes=JSON.parse(read('twins/bench/field/qnx.json'));
const linux=JSON.parse(read('twins/bench/field/linux.json'));
const guest=JSON.parse(read('climate/verified/seven-qnx.json'));

async function main(){
  const p=await page(read('QNX-Hub-Review.html'));
  const $=id=>p.el('ip'+id),txt=id=>$(id).textContent;
  const temp=mkdtempSync(join(tmpdir(),'hub-field-dom-'));
  const upload=async(key,files)=>{
    const input=$(key);
    Object.defineProperty(input,'files',{configurable:true,value:files});
    await input.onchange({target:input});
  };
  const stage=id=>$('FieldStages').querySelector('[data-stage="'+id+'"]').click();
  const cells=()=>Array.from($('FieldRows').rows,r=>Array.from(r.cells,c=>c.textContent).slice(1));
  const verifyCells=(...values)=>assert.deepEqual(cells(),[values,values,values]);
  const run=(file,...args)=>execFileSync(process.execPath,['scripts/'+file+'.mjs',...args],{cwd:temp,encoding:'utf8'});
  try{
    await p.until(()=>!$('Kit').disabled&&!$('FieldBody').hidden||!$('FieldError').hidden);
    assert($('FieldError').hidden,txt('FieldError'));
    assert.equal(p.d.querySelector('#tabs [aria-current=page]').hash,'#impact');
    assert.equal(txt('Name'),'LCD 1602');
    await $('Next').onclick();assert.equal(txt('Title'),'4 of 7 programs still report success on failure');
    await $('Next').onclick();assert.equal(txt('Title'),'All 7 programs passed both checks');
    await $('Next').onclick();assert.equal($('Only').getAttribute('aria-pressed'),'true');
    assert.equal(txt('Name'),'SHT3x sensor');
    await $('Next').onclick();assert.equal($('Mac').getAttribute('aria-pressed'),'true');
    assert($('Controls').hidden);assert.match(txt('Decision'),/QNX check pending/);
    await $('Next').onclick();assert.equal($('Qnx').getAttribute('aria-pressed'),'true');
    assert(!$('Controls').hidden);assert.match(txt('ControlRows'),/Original caller · failed close · exit 0/);
    assert.match(txt('ControlRows'),/Checked caller · failed close · exit 1/);
    for(const line of guest.data.serial.split('\n').slice(5,9))assert(txt('ControlRows').includes(line.slice(4)));
    assert.equal(txt('Next'),'Download test kit');
    $('Next').click();
    const zip=Buffer.from(await p.blob().arrayBuffer());
    writeFileSync(join(temp,'test.zip'),zip);
    execFileSync('unzip',['-q','test.zip'],{cwd:temp});
    assert.match(run('review-patch','--recheck'),/^PASS /m);
    assert.match(run('field-bench','verify'),/18 downstream observations/);
    assert.match(run('field-qnx','verify'),/18\/18 observations match darwin arm64 and linux x64/);
    assert.match(run('review-patch','proposal.patch','--result','returned.json','--base','proposal.patch',
      '--base-result','returned.json','--strict','--brief'),/^PASS /m);
    console.log('PASS one-click sequence from library changes to Mac, QNX, controls and rechecked ZIP');
    $('ShowField').click();assert.equal(p.d.activeElement.id,'ipFieldTitle');
    assert.match(txt('FieldHost'),/Recorded QNX 8/);
    assert.match(txt('FieldIntro'),/All 18 outcomes matched/);
    assert(txt('FieldNumbers').includes(fieldOutcomes.digest));
    assert.deepEqual(JSON.parse(await p.save('ipFieldSummarySave')),fieldOutcomes);
    assert.deepEqual(JSON.parse(await p.save('ipFieldLinux')),linux);
    verifyCells('−4','0','73');
    assert.match(txt('FieldControls'),/9 \/ 9/);
    $('FieldNext').click();verifyCells('−4','1','73');
    $('FieldNext').click();verifyCells('0','0','Skipped');
    stage('libraryOnly');verifyCells('−4','0','73');
    assert.equal((txt('FieldRaw').match(/APP /g)||[]).length,19);
    assert.equal($('FieldRows').querySelectorAll('a[href*="'+record.data.commit+'"]').length,3);
    const copies=$('FieldCopies');
    assert.equal($('FieldBody').lastElementChild,copies);
    assert.equal(copies.tagName,'DETAILS');
    assert.equal(copies.open,false);
    assert.equal(copies.querySelector('summary').textContent,'Where else does this code appear?');
    assert.match(copies.textContent,/third-party source only/);
    assert.match(copies.textContent,/adopted the patch or that it’s safe to apply/);
    assert.equal(copies.querySelector('pre').textContent,'node scripts/compare-copies.mjs PATH');
    const pins=JSON.parse(read('docs/variant-pins.json'));
    const source=(id,lines)=>{
      const {repo,ref,path}=pins.find(pin=>pin.id===id);
      return 'https://github.com/'+repo+'/blob/'+ref+'/'+path+'#'+lines;
    };
    const links=Array.from(copies.querySelectorAll('a'));
    assert.deepEqual(links.map(a=>a.href),[
      source('uotta','L280-L292'),source('qehack','L280-L292'),source('cuhack','L283-L295'),
      source('uw','L376-L379'),source('uw','L131-L146'),
    ]);
    assert(links.every(a=>a.target==='_blank'&&a.relList.contains('noreferrer')));
    copies.querySelector('summary').click();
    assert(copies.open);
    verifyCells('−4','0','73');
    console.log('PASS collapsed source comparison with three modified copies and a C++ counterexample');
    assert.deepEqual(JSON.parse(await p.save('ipFieldSave')),record);
    await upload('FieldFile',[new Blob([JSON.stringify(record)])]);
    assert(!$('FieldReset').hidden);assert.match(txt('FieldHost'),/^Imported/);
    assert($('FieldTarget').hidden);
    stage('checked');
    const bad={...record,digest:'0'.repeat(64)};
    for(const s of [JSON.stringify(bad),JSON.stringify(guest),JSON.stringify(fieldOutcomes),'x'.repeat(32769)]){
      await upload('FieldFile',[new Blob([s])]);
      assert(!$('FieldError').hidden);assert(txt('FieldRaw').includes(record.digest));verifyCells('−4','1','73');
    }
    await $('FieldReset').onclick();
    assert(!$('FieldTarget').hidden);
    assert($('FieldError').hidden);assert.match(txt('FieldHost'),/^Recorded/);
    assert(txt('RunRows').includes(guest.digest));assert($('FieldRaw').textContent.includes(record.digest));
    $('Kit').click();
    assert.deepEqual(Buffer.from(await p.blob().arrayBuffer()),zip);
    console.log('PASS all host stages, no transfer of host evidence to QNX, damaged and mismatched imports rejected');
    const file=(name,source)=>Object.assign(new Blob([source]),{webkitRelativePath:'project/'+name});
    const example=record.data;
    const {read:readSample}=await import('../twins/bench/i2c/matrix.mjs');
    const lib=readSample('sources/upstream.c'),header=readSample('sources/rpi_i2c.h');
    const fake=Object.keys(example.inputs).map(name=>file(name,name.endsWith('.h')?header:
      name.endsWith('rpi_i2c.c')?lib:'LOCAL_CALLER_CHANGE'));
    await upload('Folder',fake);
    assert.equal(txt('CopyState').includes('0 caller fixes'),true);
    assert.equal($('FieldMatch').hidden,true);
    assert.doesNotMatch(await p.save('ipSaveCopies'),/LOCAL_CALLER_CHANGE/);
    assert.equal((txt('Paths').match(/Caller missing or changed/g)||[]).length,3);
    if(process.env.QNX_HUB_VACT){
      const input=process.env.QNX_HUB_VACT;
      const select=changed=>Object.keys(example.inputs).map(name=>
        file(name,changed===name?'LOCAL_CHANGE':readFileSync(join(input,name))));
      await upload('Folder',select());
      assert.match(txt('CopyState'),/3 caller fixes/);assert(!$('FieldMatch').hidden);
      const patch=await p.save('ipSaveCopies');
      assert.equal(createHash('sha256').update(patch).digest('hex'),example.patchSha256);
      execFileSync('git',['-c','core.whitespace=cr-at-eol','apply','--check','--whitespace=error','-'],{
        cwd:input,input:patch,env:{PATH:process.env.PATH,GIT_CEILING_DIRECTORIES:input}});
      for(const changed of ['lcd-1602.c','rpi_i2c.h','public/rpi_i2c.h']){
        await upload('Folder',select('lcd-1602/src/'+changed));
        assert.match(txt('CopyState'),/2 caller fixes/);
        assert.doesNotMatch(await p.save('ipSaveCopies'),/LOCAL_CHANGE|lcd-1602\.c/);
      }
      console.log('PASS browser and command-line proposals match, exact Git check and withdrawal on either header or caller change');
    }
    p.w.location.hash='field';
    await p.until(()=>p.d.activeElement.id==='ipFieldTitle');
    assert.equal(p.d.querySelectorAll('main:not([hidden])').length,1);
    assert.deepEqual(network,[]);
    console.log('PASS independent host route and zero network requests');
  }finally{p.close();rmSync(temp,{force:true,recursive:true})}
}
main().catch(e=>{console.error(e.stack?.slice(0,800));process.exitCode=1});

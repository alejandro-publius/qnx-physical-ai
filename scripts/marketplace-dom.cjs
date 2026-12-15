// Local application-level integration test. No listener or network traffic.
// Run from QNX-Hub with jsdom and Node's --experimental-vm-modules flag.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const {Readable}=require('node:stream'),{createHash,webcrypto}=require('node:crypto');
const {JSDOM}=require('jsdom'),{page}=require('./regression-dom.cjs');
async function main(){
  const {hubServer}=await import('../lib/server.mjs');
  const {recordedGuest}=await import('../ports/guest/recording.mjs');
  const {reports}=recordedGuest();
  const log=id=>fs.readFileSync('ports/'+id+'/host.txt','utf8').replaceAll('\r\n','\n');
  const version=report=>report.match(/ version=([^\n]+)/)[1];
  const caseCount=id=>reports[id].match(/^case=/gm).length;
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hub-market-'));
  const server=hubServer({data:dir});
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
    Object.assign(w,{TextDecoder,TextEncoder,structuredClone,fetch:api,Response,Blob,DecompressionStream,scrollTo(){}});
    Object.defineProperty(w,'crypto',{value:webcrypto});
    w.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','')};
    w.HTMLDialogElement.prototype.close=function(){
      if(!this.open) return;
      this.removeAttribute('open');
      this.dispatchEvent(new w.Event('close'));
    };
    w.HTMLElement.prototype.scrollIntoView=()=>{};
    w.matchMedia=()=>({matches:false,addEventListener(){}});
    const link=async(id,parent)=>{
      const url=new URL(id,parent?.identifier||origin);
      if(!source.has(url.href)){
        const response=await api(url);
        if(url.pathname.endsWith('.json')){
          assert.match(response.headers.get('content-type'),/application\/json/);
          const data=await response.json();
          source.set(url.href,new vm.SyntheticModule(['default'],function(){this.setExport('default',data);},{identifier:url.href,context}));
        }else{
          assert.match(response.headers.get('content-type'),/javascript/);
          source.set(url.href,new vm.SourceTextModule(await response.text(),{identifier:url.href,context}));
        }
      }
      return source.get(url.href);
    };
    const app=await link('/app.mjs');await app.link(link);await app.evaluate();
    const $=s=>doc.querySelector(s),all=s=>Array.from(doc.querySelectorAll(s));
    const [primary,explore] = all('.home-lead .home-actions a');
    assert.equal(all('.home-lead .home-actions > *').length,2);
    assert.equal($('main h1').textContent,'Find and test QNX projects');
    assert.match($('.home-lead p').textContent,/version ran on QNX 8.*reproduce a failure.*maintainer.*test/i);
    assert.equal(primary.textContent.trim(),'Try a repair');
    assert.equal(primary.hash,'#project/raspberry-pi');
    const pulse=$('.home-tools a');
    assert.equal(pulse.textContent,'Test a pulse patch');
    assert.equal(pulse.href,origin+'/select.html#pulse-patch');
    const replay=await api(pulse.href);
    assert.equal(replay.status,200);
    assert.equal(await replay.text(),fs.readFileSync('QNX-Hub-Review.html','utf8'));
    const both=$('.featured-sample a[href="/select.html#impact"]');
    assert.equal(both.textContent.trim(),'Review both fixes');
    assert.equal(explore.textContent.trim(),'Explore projects');
    assert.equal(explore.hash,'#registry');
    assert.equal($('#platform-title').textContent,'Starter workflows');
    assert.match($('.sample-scope').textContent,/Hub recording.*QNX 8.*x86_64 QEMU.*Simulated I²C/);
    assert.equal(all('.featured-list li').length,3);
    assert($('.library-jump a[href="#libraries"]'));
    const overview=$('.featured-list a[href="#project/raspberry-pi"]');
    assert(overview);
    assert.equal($('.featured-list a[href*="#sensor"]').pathname,'/select.html');
    assert.equal($('.featured-sample .sample-action').getAttribute('href'),'/challenge.html#35-61');
    assert.equal($('.home-tools a:last-child').hash,'#port-review/libarchive');
    assert.equal($('.lcd-link').getAttribute('href'),'/select.html#play');
    assert.deepEqual(all('.featured-list a[href^="#workflow/"]').map(a=>a.hash),
      ['#workflow/posix-baseline/1.0.0','#workflow/mailbox-pair/1.0.0']);
    assert.equal(all('.featured-list a[href="#people/Hub%20maintainers"]').length,2);
    assert.deepEqual(all('.run-proof').map(el=>el.textContent),Array(2).fill('2/2 QEMU runs passed'));
    const featured = all('.platform-section a.portal');
    assert.deepEqual(featured.map(a=>a.getAttribute('href')).sort(),['#genome','/release.html','/select.html#queue']);
    assert(!$('.more-projects').open);
    $('.more-projects summary').click();
    assert($('.more-projects').open);
    assert.equal(all('.more-projects a[href^="#workflow/"]').length,7);
    for(const href of ['/select.html#restart','/select.html','/patch.html','/select.html#field']){
      assert($('.home-actions a[href="'+href+'"]'),'Missing home action '+href);
      const response=await api(origin+href);
      assert.equal(response.status,200,href);
    }
    const navigate=async hash=>{
      w.location.hash=hash;
      await new Promise(done=>w.addEventListener('hashchange',done,{once:true}));
    };
    const industryLinks=all('.fields nav a');
    const {industries, references} = await import('../web/directory.mjs');
    assert.deepEqual(industryLinks.map(a=>a.hash),industries.map(f=>f.url));
    $('#jump-industries').click();
    assert.equal(doc.activeElement,industryLinks[0]);
    for(const [i,f] of industries.entries()){
      await navigate(industryLinks[i].hash);
      assert.equal($('#industry').value,f.id);
      assert.equal($('.field-focus p').textContent,f.question);
      assert.equal($('.field-focus a').href,$('#example-projects a').href);
      assert($('.field-focus a[href="'+f.source+'"]'));
      assert($('#categories [data-id="Projects"] span').textContent>0);
      assert($('#categories [data-id="Tests"] span').textContent>0);
      const reports=Number($('#categories [data-id="Issues"] span').textContent);
      assert(reports>0,f.name);
      $('#jump-results').click();
      assert.equal(doc.activeElement,$('.field-focus a'));
      const openLink=$('.field-source a[href$="report=open"]');
      assert.equal(openLink.hash,f.url+'?type=Issues&report=open');
      const openLabel=openLink.textContent.trim();
      await navigate($('.field-source a').hash);
      assert.equal(all('#example-projects a').length,reports);
      assert.equal($('#quick-kind').value,'Issues');
      assert(all('#example-projects a').every(a=>a.textContent.includes('Dec 15, 2026')));
      assert.equal($('.directory-note a').href,$('#example-projects a').href);
      $('#jump-results').click();
      assert.equal(doc.activeElement,$('.directory-note a'));
      await navigate(openLink.hash);
      const open=all('#example-projects a');
      assert(open.length>0 && open.length<=reports,f.name);
      assert.equal(openLabel,open.length+' open issue'+(open.length===1?'':'s'));
      assert.equal($('#report').value,'open');
      assert(open.every(a=>references.find(r=>r.url===a.hash).source.includes('/issues/')));
    }
    for(const r of references){
      await navigate(r.url);
      assert.equal($('.source-action').href,r.source);
      assert.equal($('.source-page h1').textContent,r.name);
      assert.equal(all('.file-case').length,r.files?.length||0);
      if(r.topics){
        assert($('.source-byline').textContent.includes(r.author));
        assert.equal(all('.related-test').length,0);
      } else if(r.related) {
        assert($('.related-test').getAttribute('href') && !$('.related-test').getAttribute('href').includes('undefined'),r.id);
      }
    }
    await navigate('#topics');
    const topicLinks=all('.resource-index nav a');
    assert.equal(topicLinks.length,8);
    for(const a of topicLinks){
      await navigate(a.hash);
      assert.equal($('#listing-title #count').textContent, a.querySelector('span').textContent.split(' ')[0]);
      assert.equal($('#topic').value,a.hash.split('topic=')[1]);
    }
    await navigate(overview.hash);
    assert.equal(doc.body.dataset.screen,'registry');
    assert.equal($('.sample-project h1').textContent,'Raspberry Pi hardware samples');
    assert.match($('.source-revision').href,/github\.com\/qnx\/Raspberry-Pi-Hardware-Component-Samples\/tree\/4d3db29[a-f0-9]{33}$/);
    assert.equal(all('.sample-project .rp-more a[target="_blank"][rel="noopener noreferrer"]').length,3);
    assert($('.sample-project a[href="/select.html#play"]'));
    assert($('.sample-project a[href="/select.html#sensor"]'));
    assert.equal($('.sample-project a[href$="/pull/13"]').textContent,'PR #13 by alejandro-publius');
    assert.equal($('.sample-project a[href$="/pull/3"]').textContent,'PR #3 by Mohit242-bit');
    assert.match($('.sample-project').textContent,/Export.*Download review/);
    const [review,rerun]=all('.sample-review a');
    assert.equal(review.href,both.href);
    assert.equal(rerun.href,origin+'/select.html#combined');
    assert.match(review.textContent,/896 archived observations/);
    assert.match(rerun.textContent,/7\/7 passed · 4 controls matched/);
    assert.match($('.sample-review').textContent,/QNX OS 8\.0\.0 · x86_64 QEMU · Simulated I²C/);
    doc.dispatchEvent(new w.KeyboardEvent('keydown',{key:'k',ctrlKey:true,bubbles:true}));
    const quick=$('.hub-search[open] input');
    assert.equal(quick.placeholder,'Search or jump to…');
    quick.value='unmatched-999';quick.dispatchEvent(new w.Event('input',{bubbles:true}));
    assert.match($('.hub-options').textContent,/No results found/);
    quick.value='workflow runs';quick.dispatchEvent(new w.Event('input',{bubbles:true}));
    assert.equal($('.hub-options a.highlight').hash,'#runs');
    for(const [term,link] of [['I2C review',review],['sensor restart',rerun]]){
      quick.value=term;quick.dispatchEvent(new w.Event('input',{bubbles:true}));
      assert.equal($('.hub-options a.highlight').href,link.href);
    }
    for(const [term,href] of [['LCD','/select.html#play'],['Playground','/select.html#play'],
      ['Raspberry Pi','/#project/raspberry-pi'],['sqlite','/#project/sqlite'],['queue restart','/select.html#restart'],
      ['open issues for heavy machinery','/#industry/heavy-machinery?type=Issues&report=open'],
      ['workflows for robotics','/#industry/robotics?type=Workflows'],
      ['QNX projects for medical devices','/#industry/medical-devices?type=Projects'],
      ['QNX 8 message passing','/#workflow/message-reply/1.0.0'],['clock-check@1.0.0','/#workflow/clock-check/1.0.0']]){
      quick.value=term;quick.dispatchEvent(new w.Event('input',{bubbles:true}));
      assert.equal($('.hub-options a.highlight').href,origin+href,term);
    }
    quick.value='Release replay';quick.dispatchEvent(new w.Event('input',{bubbles:true}));
    assert.equal(all('.hub-options a[href="/release.html"]').length,1);
    $('.hub-search').close();
    await navigate(explore.hash);
    $('.market-heading [data-act="contribute"]').click();
    assert.equal($('#modal-title').textContent,'Contribute to QNX Hub');
    assert.equal($('#dialog [data-act="fork"]').dataset.id,'posix-baseline');
    $('#dialog').close();
    const change=(id,value,type='input')=>{$('#'+id).value=value;$('#'+id).dispatchEvent(new w.Event(type,{bubbles:true}))};
    const links=()=>all('#example-projects a').map(a=>a.href);
    assert.equal($('#search').placeholder,'Search Marketplace');
    assert($('.market-summary [data-act="reset"]').hidden);
    assert.equal($('#listing-title').textContent,(37+references.length)+' results');
    assert.equal(new Set(links()).size,28+references.length);
    assert(links().includes(origin+'/#reproduce/phila'));
    assert(links().includes(origin+'/#reproduce/display'));
    assert.equal(links()[0],origin+'/#project/raspberry-pi');
    assert.equal($('#example-projects a small').textContent,'Upstream project · qnx/Raspberry-Pi-Hardware-Component-Samples · 4d3db29');
    assert($('#categories a[href="#libraries"]'));
    change('industry','medical-devices','change');
    assert.equal(w.location.hash,'#industry/medical-devices');
    assert.equal(links()[0],origin+'/release.html#monitor');
    doc.dispatchEvent(new w.KeyboardEvent('keydown',{key:'k',ctrlKey:true,bubbles:true}));
    quick.value='open issues';quick.dispatchEvent(new w.Event('input',{bubbles:true}));
    assert.equal($('.hub-options a.highlight').hash,'#industry/medical-devices?type=Issues&report=open');
    $('.hub-search').close();
    change('problem','stale','change');
    assert(links().includes(origin+'/release.html#monitor'));
    assert(!links().includes(origin+'/select.html#field'));
    change('compat','qemu','change');
    assert(!links().includes(origin+'/release.html#monitor'));
    assert(links().includes(origin+'/select.html#pulse-patch'));
    assert.equal(w.location.hash,'#industry/medical-devices?problem=stale&target=qemu');
    $('[data-act="reset"]').click();
    assert.equal(w.location.hash,'#registry');
    change('quick-kind','Issues','change');
    for(const [status,count] of [['open',5],['closed',2],['pull',3]]){
      change('report',status,'change');
      assert.equal(links().length,count);
      assert.equal(w.location.hash,'#registry?type=Issues&report='+status);
    }
    change('quick-kind','All','change');
    assert(!$('#report'));
    const focusMatch=()=>{
      $('#search').focus();
      $('#search').dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
    };
    change('search','no-such-project-0123456');
    focusMatch();
    assert.equal(doc.activeElement,$('#listing-title'));
    assert.equal($('#count').textContent,'0');
    for(const [query,reference] of [['medical','praxis'],['fleet','fleet'],['defence','build-files'],
      ['railway','medha'],['robotics','ros'],['cockpit','cockpit'],['machinery','rig'],['factory','cleanup']]){
      change('search',query);assert(links().includes(origin+'/#reference/'+reference),query);
    }
    for(const field of industries){
      change('search',field.name+' open issues');
      assert(links().length,field.name);
      const scoped=links();
      for(const link of links()){
        const record=references.find(x=>x.url===new URL(link).hash);
        assert.equal(record.state,'open');
        assert(record.source.includes('/issues/'));
      }
      change('search','open issues in '+field.name);
      assert.deepEqual(links(),scoped);
      assert.equal($('#cards').children.length,0);
      change('search','workflows for '+field.name);
      assert.equal(links().length,0);
      const workflows=all('#cards article').map(a=>a.dataset.id);
      assert(workflows.length,field.name);
      focusMatch();
      assert.equal(doc.activeElement,$('#cards a'));
      change('search','');
      change('industry',field.id,'change');
      assert.deepEqual(all('#cards article').map(a=>a.dataset.id),workflows);
      change('search','open issues');
      assert.deepEqual(links(),scoped);
      change('industry','','change');
    }
    change('search','medical device projects');
    assert(links().includes(origin+'/#reference/praxis'));
    assert(!links().includes(origin+'/#reference/medha'));
    change('search','sqlite');
    assert.deepEqual(links(),[origin+'/#project/sqlite']);
    $('#search').focus();
    $('#search').dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',isComposing:true,bubbles:true}));
    assert.equal(doc.activeElement,$('#search'));
    focusMatch();
    assert.equal(doc.activeElement,$('#example-projects a'));
    assert.match($('#example-projects a small').textContent,/Library .*QNX 8\.0\.0 .*x86_64 QEMU .*Host test/);
    for(const target of ['qemu','native','host']){
      change('compat',target,'change');
      assert.deepEqual(links(),[origin+'/#project/sqlite'],target);
    }
    change('compat','all','change');

    const settle=async (root,pending)=>{
      while(pending()) await new Promise(done=>{
        const observer=new w.MutationObserver(()=>{observer.disconnect();done()});
        observer.observe(root,{attributes:true,childList:true,subtree:true});
      });
    };
    const openProject=async link=>{
      const id=link.hash.split('/')[1];
      await navigate(link.hash);
      const body=$('#port-body');
      await settle(body,()=>body.hasAttribute('aria-busy'));
      assert($('#port-kit'),body.textContent);
      const count=caseCount(id);
      assert.equal($('.port-facts strong').textContent,count+' of '+count+' cases matched',id);
      const [guestFacts,hostFacts]=all('.port-facts span').map(s=>s.textContent);
      assert.match(guestFacts,/QNX 8\.0\.0 .*x86_64 QEMU/);
      assert(guestFacts.includes(version(reports[id])),id);
      assert.match(hostFacts,/Recorded on macOS/);
      assert(hostFacts.includes(version(log(id))),id);
      assert.equal($('.port-case pre').textContent,log(id),id);
      assert.equal($('pre#port-guest-output').textContent,reports[id],id);
      assert.match(reports[id],/system=QNX release=8\.0\.0 .*arch=x86_64/);
    };
    await openProject($('#example-projects a'));
    assert.equal($('#port-sqlite h1').textContent,'SQLite');
    assert.match($('.port-facts').textContent,/SQLite/);
    assert.deepEqual(all('.port-case tbody tr').map(row=>row.cells[3].textContent),['1','0','0','0']);
    const host=$('.port-case pre').textContent;
    const choose=(button,files)=>{
      let picker;
      const proto=w.HTMLInputElement.prototype,click=proto.click;
      proto.click=function(){picker=this};
      try { $(button).click(); } finally { proto.click=click; }
      assert.equal(picker.type,'file');
      Object.defineProperty(picker,'files',{value:files});
      picker.dispatchEvent(new w.Event('change'));
      return picker;
    };
    const submit=async text=>{
      const status=$('#port-return');
      choose('#port-open',[new File([text],'run.txt')]);
      await settle(status,()=>!status.textContent);
      return status.textContent;
    };
    assert.match(await submit(host),/4 cases matched .*Host result only/);
    assert.match(await submit(host.replace('orphans=1','orphans=0')),/Unexpected result for baseline/);
    assert.match(await submit(reports.sqlite),/4 cases matched .*QNX 8\.0\.0 .*x86_64 .*supplied by the reviewer/);
    assert($('#port-return').classList.contains('port-good'));
    change('port-arch','aarch64','change');
    assert.match($('#port-return').textContent,/selected target is aarch64/);
    change('port-arch','x86_64','change');
    assert($('#port-return').classList.contains('port-good'));
    // Test the UI branch with an in-memory fixture. No QNX evidence is created.
    const synthetic=host.replace(/system=Darwin release=[^ ]+ machine=[^ ]+ arch=[^\n]+/,
      'system=QNX release=8.0.0 machine=virtual arch=aarch64');
    assert.match(await submit(synthetic),/selected target is x86_64/);
    assert($('#port-return').classList.contains('port-error'));
    change('port-arch','aarch64','change');
    assert.match($('#port-return').textContent,/supplied by the reviewer/);
    change('port-arch','x86_64','change');
    assert($('#port-return').classList.contains('port-error'));
    assert.match(await submit(host),/Host result only/);
    assert(!$('#port-return').classList.contains('port-good'));
    let archive,filename;
    w.URL.createObjectURL=blob=>{archive=blob;return 'blob:kit'};
    w.URL.revokeObjectURL=()=>{};
    const click=w.HTMLAnchorElement.prototype.click;
    const captureDownload=(button,name)=>{
      archive=filename=undefined;
      w.HTMLAnchorElement.prototype.click=function(){filename=this.download};
      try { button.click(); } finally { w.HTMLAnchorElement.prototype.click=click; }
      assert.equal(filename,name);
      return archive;
    };
    captureDownload($('#port-kit'),'Hub-sqlite-test.zip');
    assert.equal(archive.type,'application/zip');
    assert.equal(createHash('sha256').update(Buffer.from(await archive.arrayBuffer())).digest('hex'),$('.port-sha').textContent);

    await openProject($('aside a[href="#project/zlib"]'));
    assert.match($('#port-arch-note').textContent,/index lists zlib 1\.3\.1/);
    assert.match($('#port-build').textContent,/--build-qnx x86_64/);
    change('port-arch','aarch64','change');
    assert.match($('#port-build').textContent,/zlib --build-qnx aarch64 zlib-check$/);
    assert.match($('#port-verify').textContent,/zlib --verify result.txt --require qnx-aarch64$/);
    assert.match($('#port-arch-note').textContent,/no listing for zlib/);
    const result=$('.stream-result');
    await settle(result,()=>result.dataset.state==='working');
    assert.equal($('.stream-verdict').textContent,'0 bytes released');
    $('.stream-case[data-case="valid"]').click();
    await settle(result,()=>result.dataset.state==='working');
    assert.equal($('.stream-verdict').textContent,'18 bytes released');
    for(const id of ['libpng','curl']) await openProject($('aside a[href="#project/'+id+'"]'));

    await navigate($('.e-trail a[href="#libraries"]').hash);
    assert.deepEqual(all('#port-rows th a').map(a=>a.hash),['#project/sqlite','#project/zlib','#project/libpng','#project/curl']);
    $('#port-batch-open').click();
    assert($('#dialog').open);
    assert.equal($('#modal-title').textContent,'Check results');
    const batch=$('#port-batch'),status=$('#batch-status'),download=$('#batch-download');
    await settle(batch,()=>$('#batch-choose').disabled && status.textContent.includes('Checking'));
    assert.equal($('#batch-target').value,'qnx-x86_64');
    assert.deepEqual(all('#batch-target option').map(o=>o.value),['qnx-x86_64','qnx-aarch64','host']);
    assert.equal(status.getAttribute('role'),'status');
    const states=()=>Object.fromEntries(all('#batch-rows tr').map(row=>[row.dataset.id,row.dataset.state]));
    const checkRecording=()=>{
      assert.equal($('#batch-target').value,'qnx-x86_64');
      assert.equal($('#batch-source').textContent,'QNX guest');
      assert.match(status.textContent,/Recorded QNX 8\.0\.0 .*x86_64 .*QEMU .*4 of 4 libraries matched .*12 cases matched/);
      assert.deepEqual(states(),{sqlite:'matched',zlib:'matched',curl:'matched',libpng:'matched',control:'matched'});
      assert($('#batch-qnx').hidden && !$('#batch-example').hidden);
      assert(!download.disabled);
      assert.equal($('#batch-issues').textContent,'');
      for(const row of all('#batch-rows tr')){
        const id=row.dataset.id;
        const count=caseCount(id);
        assert.equal(row.cells[1].textContent,version(log(id)),id);
        assert.equal(row.cells[2].textContent,version(reports[id]),id);
        assert.equal(row.cells[3].textContent,count+' of '+count+' matched',id);
      }
    };
    checkRecording();
    const reviewName='Hub-qnx-x86_64-review.md';
    const recorded=await captureDownload(download,reviewName).text();
    assert.match(recorded,/Recorded QNX 8\.0\.0 .*QEMU/);
    assert.match(recorded,/12 cases matched/);
    assert.match(recorded,/Runner control \(optional\) .*matched/);
    assert(recorded.includes('QNX guest version '+version(reports.sqlite)));
    assert(recorded.includes('Recorded Mac version '+version(log('sqlite'))));
    assert.doesNotMatch(recorded,/locally selected files|Bundled Mac results|machine=/);
    for(const text of Object.values(reports)) assert(recorded.includes(text.match(/source=([a-f0-9]{64})/)[1]));
    change('batch-target','qnx-aarch64','change');
    assert.match(status.textContent,/Recorded QNX .*0 of 4 libraries matched/);
    assert.equal(all('#batch-rows [data-state="rejected"]').length,5);
    for(const row of all('#batch-rows tr')) assert.match(row.cells[2].textContent,/qnx-x86_64.*qnx-aarch64/);
    assert(download.disabled);
    $('#batch-example').click();
    assert.equal($('#batch-target').value,'host');
    assert.equal($('#batch-source').textContent,'Mac example');
    assert.match(status.textContent,/Bundled Mac results.*4 of 4 libraries matched/);
    assert(!$('#batch-qnx').hidden && $('#batch-example').hidden);
    assert.equal(all('#batch-rows [data-state="matched"]').length,5);
    assert(!download.disabled);
    assert.match(await captureDownload(download,'Hub-host-review.md').text(),/Bundled Mac results/);
    $('#batch-qnx').click();
    checkRecording();
    $('#batch-example').click();
    change('batch-target','qnx-aarch64','change');
    assert.match(status.textContent,/0 of 4 libraries matched/);
    assert.equal(all('#batch-rows [data-state="rejected"]').length,5);
    assert(download.disabled);

    const submitBatch=async (...texts)=>{
      const picker=choose('#batch-choose',texts.map((s,i)=>new File([s],'private-'+i+'.txt')));
      assert.equal(picker.accept,'.txt');
      assert(picker.multiple);
      await settle(batch,()=>status.textContent==='Checking files…');
    };
    // The same in-memory fixture tests target switching without producing a QNX report.
    await submitBatch(synthetic);
    assert.equal(states().sqlite,'matched');
    change('batch-target','qnx-x86_64','change');
    assert.equal(states().sqlite,'rejected');
    assert(download.disabled);
    await submitBatch(reports.zlib,reports.sqlite);
    assert.deepEqual(states(),{sqlite:'matched',zlib:'matched',curl:'missing',libpng:'missing',control:'missing'});
    assert.match(status.textContent,/^2 of 4 libraries matched.*7 cases matched.*Local files/);
    // Even identical bytes selected locally must retain local provenance.
    await submitBatch(...Object.values(reports));
    assert.equal($('#batch-source').textContent,'Your run');
    assert.match(status.textContent,/^4 of 4 libraries matched.*12 cases matched.*Local files/);
    const local=await captureDownload(download,reviewName).text();
    assert.match(local,/Results from locally selected files/);
    assert.doesNotMatch(local,/Recorded QNX|QEMU|private-|machine=/);
    change('batch-target','host','change');
    assert(download.disabled);
    await submitBatch(log('zlib'),log('libpng').replace('after_pixels=0','after_pixels=6'),host,log('zlib'),'<invalid>');
    assert.deepEqual(states(),{sqlite:'matched',zlib:'duplicate',curl:'missing',libpng:'rejected',control:'missing'});
    assert.match(status.textContent,/^1 of 4 libraries matched/);
    assert.match($('#batch-issues').textContent,/1 file .*unrecognized/);
    assert(!download.disabled);
    const markdown=await captureDownload(download,'Hub-host-review.md').text();
    assert.match(markdown,/Results from locally selected files/);
    assert.match(markdown,/## SQLite/);
    assert.doesNotMatch(markdown,/private-|<invalid>|machine=|Bundled Mac|## zlib/);
    await submitBatch(log('control'));
    assert.equal(states().control,'matched');
    assert.equal(states().sqlite,'missing');
    assert.match(status.textContent,/^0 of 4 libraries matched/);
    assert.equal($('#batch-issues').textContent,'');
    await submitBatch('unknown');
    assert.deepEqual(states(),{sqlite:'missing',zlib:'missing',curl:'missing',libpng:'missing',control:'missing'});
    assert(download.disabled);
    $('#batch-qnx').click();
    checkRecording();
    assert.equal(await captureDownload(download,reviewName).text(),recorded);
    $('#dialog').close();
    assert(!$('#port-batch'));

    $('#port-example').click();
    assert.match($('#port-status').textContent,/2 libraries found in OpenCV/);
    assert.deepEqual(all('#port-rows code').map(c=>c.textContent),['png.h','zlib.h']);
    assert.deepEqual(all('#port-rows td:nth-child(2) a').map(a=>a.hash),['#L61','#L62']);
    assert.equal(doc.activeElement.id,'port-ref');
    for(const [id,header] of [['sqlite','sqlite3.h'],['curl','curl/curl.h'],['zlib','zlib.h']]){
      change('port-ref',id,'change');
      assert.deepEqual(all('#port-rows code').map(c=>c.textContent),[header]);
    }
    assert(!$('#port-example-code').hidden && !$('#port-clear').hidden);
    $('#port-clear').click();
    assert.equal($('#port-status').textContent,'');
    assert.equal(all('#port-rows code').length,0);
    assert($('#port-example-code').hidden && $('#port-clear').hidden);
    assert.equal(doc.activeElement.id,'port-select');
    const scan = async (contents,name) => {
      choose('#port-select',[new File([contents],name)]);
      await settle($('#port-status'),()=>$('#port-status').textContent==='Checking files…');
    };
    await scan('#include <sqlite3.h>','meeting<&>.c');
    assert.match($('#port-status').textContent,/1 library found/);
    assert.equal(all('#port-rows tr').length,1);
    assert.match($('#port-rows small').textContent,/meeting<&>.c/);
    assert.equal($('#port-rows code').textContent,'sqlite3.h');
    await scan('invalid\0','file.c');
    assert.match($('#port-status').textContent,/Unable to read/);
    assert(!$('#port-rows').textContent.includes('meeting'));
    assert.equal(all('#port-rows tr').length,4);
    $('#port-clear').click();
    await navigate($('.e-trail a[href="#registry"]').hash);
    for(const [term,route] of [['playground','/select.html#play'],['Raspberry Pi','/#project/raspberry-pi'],
        ['Queue restart','/select.html#restart'],['sensor','/select.html#sensor'],['seven raspberry pi samples','/select.html#samples']]){
      change('search',term);assert.equal(links()[0],origin+route,term);
    }
    // A portable workflow also runs on QNX. A QEMU match needs a recording for this version.
    for(const [target,total] of [['native',9],['qemu',9],['host',5]]){
      change('search','');
      change('compat',target,'change');
      assert.equal(all('#cards .card').length,total,target);
      assert.equal(Number($('#categories [data-id="Workflows"] span').textContent),total,target);
      change('search','posix-baseline');
      assert.equal($('#cards .card h3 a').hash,'#workflow/posix-baseline/1.0.0',target);
      assert.match($('#cards .card small').textContent,/Host or QNX 8.*2\/2 passed/);
      change('search','mailbox-pair');
      assert.equal($('#count').textContent,target==='host'?'0':'1',target);
    }
    change('search','clock-check@1.0.0');
    for(const target of ['host','native']){
      change('compat',target,'change');
      assert.equal($('#cards .card h3 a').hash,'#workflow/clock-check/1.0.0',target);
      assert.doesNotMatch($('#cards .card small').textContent,/QEMU/);
    }
    change('compat','qemu','change');
    assert.equal($('#count').textContent,'0','Older versions cannot inherit newer reports');
    assert.equal($('.market-empty h3').textContent,'No results found');
    change('compat','all','change');
    change('search','');
    $('#categories [data-id="I²C"]').click();
    assert.deepEqual(links().slice(0,2),[review.href,rerun.href]);
    assert($('#cards').hidden);
    assert.equal(Number($('#count').textContent),links().length);
    $('#categories [data-act="only-saved"]').click();
    assert($('#example-projects').hidden);
    assert.equal($('.market-empty h3').textContent,'You haven’t saved any workflows yet');
    await new Promise(resolve=>setImmediate(resolve));
    $('#categories [data-act="only-saved"]').click();
    assert(!$('#cards').hidden);
    for(const target of ['all','native','qemu']){
      change('compat',target,'change');
      for(const q of ['I²C patch review','I2C seven-sample PR #13','PR13','PR#3','Review two PRs','Mohit242-bit','alejandro-publius','rpi_i2c.c','896 Git','smbus_cleanup']){
        change('search',q);
        const related = { PR13:['cleanup'], 'PR#3':['lock'], 'alejandro-publius':['cleanup'],
          'Mohit242-bit':['ghostboard','lock','checksum','read-error','echo','motor'] };
        const upstream = target==='all' ? related[q] || [] : [];
        assert.deepEqual(links(),[review.href,...upstream.map(id=>origin+'/#reference/'+id)],q);
      }
      for(const q of ['combined','sensor restart','QNX run latest','7/7 x86_64','14 observations']){
        change('search',q);assert.deepEqual(links(),[rerun.href],q);
      }
      change('search','i2c seven samples');
      assert.deepEqual(links().slice(0,2),[review.href,rerun.href]);
      assert.equal(Number($('#count').textContent),links().length);
    }
    change('search','');
    assert.equal(Number($('#count').textContent),links().length+all('#cards .card').length);
    assert(!links().includes(origin+'/#genome'));
    change('compat','host','change');
    change('search','combined');assert($('#example-projects').hidden);
    for(const target of ['all','host','native','qemu']){
      change('compat',target,'change');
      for(const q of ['VActTechnologies','18 observations','31485c4']){
        change('search',q);
        assert.deepEqual(links(),[origin+'/select.html#field',
          ...(['VActTechnologies','31485c4'].includes(q) && target==='all' ? [origin+'/#reference/rig'] : [])]);
      }
      for (const [q,destination] of [['R1065','/select.html#pulse-patch'],['pulse patch','/select.html#pulse-patch'],
          ['libxml2','/#port-review/libxml2'],['libjpeg-turbo','/#port-review/libjpeg-turbo']]) {
        change('search',q);assert.deepEqual(links(),[origin+destination],q);
      }
    }
    change('compat','host','change');
    change('search','I²C patch review');assert.deepEqual(links(),[review.href]);
    change('compat','all','change');
    for(const q of ['sht31','CRC','Humidity','sigrok','sht3x']){
      change('search',q);
      const secondary = {CRC:'/#reference/checksum',Humidity:'/#reference/checksum',sigrok:'/release.html#light'};
      assert.deepEqual(links(),[origin+'/select.html#sensor',...(secondary[q]?[origin+secondary[q]]:[])],q);
      assert.equal($('#count').textContent, String(links().length));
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
    view.w.location.hash=both.hash;
    await view.until(()=>!view.el('impact').hidden&&view.el('ipMatrix').children.length===7);
    assert.match(view.el('ipMatched').textContent,/7\/7 exact matches/);
    assert.equal(view.el('ipSelection').textContent,'Pull request #13');
    view.el('ipNext').click();
    await view.until(()=>view.el('ipSelection').textContent==='Both library fixes'&&!view.el('ipNote').disabled);
    assert.deepEqual([...view.el('ipTotals').children].slice(1).map(el=>parseInt(el.textContent,10)),[3,7,3]);
    assert.match(await view.save('ipNote'),/Both library changes[\s\S]*4d3db29[\s\S]*QEMU[\s\S]*PR #3 covers I²C only/);
    view.w.location.hash=rerun.hash;
    await view.until(()=>!view.el('ipRunOutput').hidden);
    assert.match(view.el('ipDecision').textContent,/7\/7 passed · 4 controls matched/);
    assert.match(view.el('ipMatched').textContent,/6\/7 exact matches/);
    const record=JSON.parse(fs.readFileSync('climate/verified/seven-qnx.json','utf8'));
    assert.equal(record.data.kind,'qnx');
    assert(view.el('ipRunRows').textContent.includes(record.digest));
    assert(!server.listening);
    console.log('PASS home and keyboard search → 4 library kits and 12 recorded QNX cases plus control → Mac and local reviews → stream demo and target filters → sensor replay, seven-sample archive and matching QNX rerun. In-memory GET handlers only.');
  }finally{
    view?.close();dom?.window.close();fs.rmSync(dir,{force:true,recursive:true});
  }
}
// A missing DOM update can leave an unsettled promise with no active Node handles.
process.exitCode=1;
main().then(()=>{process.exitCode=0},error=>console.error(error));

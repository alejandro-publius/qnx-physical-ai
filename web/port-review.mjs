import data, {guestReports, guestScope} from './port-observations.mjs';
import {runs, kind, recorded, source, paths, summarize, requestPlan, rerun} from './port-decision.mjs';
import {readJUnit} from './port-junit.mjs';
import {recheck} from './port-recheck.mjs';
import kit from './port-gate.mjs';
import {renderCase} from './port-cases.mjs';

const pinned = recorded(data);
const labels = {PASS:'Passed',FAIL:'Failed',SKIP:'Skipped',ERROR:'Error',TIMEOUT:'Timed out'};
const signal = value => value==='PASS' ? 'ok' : !value || value==='SKIP' ? 'quiet' : 'bad';
const limit = 2 * 1024 * 1024;

export function portReview({main,h,download,sourceKey}) {
  document.title = 'Compare test results · QNX Hub';
  const $ = id => main.querySelector('#'+id);
  const link = (url,label) => '<a href="'+h(url)+'" target="_blank" rel="noopener noreferrer">'+h(label)+'</a>';
  const status = (value,url,line) => '<span class="pv-verdict '+signal(value)+'">'+
    (value ? labels[value] : 'No result')+'</span>'+(url && line ? ' '+link(url,'L'+line) : '');
  const save = (name,object) => download(name,new Blob([JSON.stringify(object,null,2)+'\n'],{type:'application/json'}));

  main.innerHTML = `<article class="port-page pv" id="port-review">
    <div class="e-trail"><a href="#registry">Marketplace</a><span>/</span><a href="#libraries">Libraries</a><span>/</span>Compare</div>
    <header><h1>Compare test results</h1>
      <p>Find the tests that changed, even when the total looks better.</p></header>
    <div class="pv-modes" role="group" aria-label="Result source">
      <button type="button" data-mode="published">Public projects</button>
      <button type="button" data-mode="guest">QNX sample</button>
      <button type="button" data-mode="mine">Your files</button>
    </div><section id="pv-content" aria-label="Comparison"></section></article>`;
  const root = $('port-review'), content = $('pv-content');

  const cases = ['libarchive','libjpeg-turbo','libxml2','matched'];
  const modes = ['guest','mine'];
  let selection=cases.includes(sourceKey)?sourceKey:'matched';
  function setPath(key) {
    const view=main.ownerDocument.defaultView;
    const hash='#port-review'+(key==='matched'?'':'/'+key);
    root.dataset.caseHash=hash;
    if(view.location.hash!==hash) {
      try { view.history.replaceState(view.history.state,'',hash); }
      catch { view.location.replace(hash); }
    }
  }
  function publicView() {
    content.innerHTML='<div class="pv-controls"><label>Comparison<select id="pv-case">'+
      '<option value="libarchive">PortPilot · libarchive across three runs</option>'+
      '<option value="libjpeg-turbo">qnx-porter · libjpeg-turbo releases</option>'+
      '<option value="libxml2">qnx-porter · libxml2 releases</option>'+
      '<option value="matched">qnx-porter and PortPilot · 9 libraries</option>'+
      '</select></label></div><div id="pv-panel"></div>';
    const menu=$('pv-case'), panel=$('pv-panel');
    function show() {
      if(selection==='matched') matchedView(panel);
      else renderCase(selection,panel,{h,status,link});
    }
    menu.value=selection;
    menu.onchange=()=>{
      selection=menu.value;
      setPath(selection);
      show();
    };
    show();
  }
  function matchedView(content) {
    const options = data.libraries.map(lib=>'<option value="'+h(lib.name)+'">'+h(lib.name)+'</option>').join('');
    const summary = summarize(pinned);
    content.innerHTML = `<div class="pv-head"><div><h2>${summary.conflict} tests passed in one project only</h2>
        <p>Two projects tested nine of the same library releases on QNX x86_64. They share ${summary.shared} test names. ${summary.both} passed in both projects and ${summary.neither} passed in neither. One more test ran in PortPilot alone.</p>
        <small>Published logs · Different builds · No QNX run in this tab</small></div></div>
      <div class="pv-controls">
        <label>Library<select id="pv-library"><option value="">All libraries</option>${options}</select></label>
        <label>Outcome<select id="pv-outcome">
          <option value="conflict">Passed in one</option><option value="neither">Passed in neither</option>
          <option value="both">Passed in both</option><option value="unpaired">Missing result</option>
          <option value="all">All results</option></select></label>
        <label class="pv-find">Test name<input type="search" id="pv-find" placeholder="Filter tests" autocomplete="off"></label>
        <button type="button" id="pv-download">Download retest plan</button>
      </div>
      <div class="pv-grid"><div>
        <div class="pv-table"><table><caption class="pv-sr">Published results. Select a program to inspect the evidence.</caption>
        <thead><tr><th scope="col">Program</th><th scope="col">qnx-porter</th><th scope="col">PortPilot</th></tr></thead>
        <tbody id="pv-rows"></tbody></table></div>
        <div class="pv-foot"><small id="pv-count" role="status"></small><small>Line links open GitHub.</small></div>
      </div><aside id="pv-focus" aria-label="Evidence for the selected test"></aside></div>
      <details class="port-details"><summary>How Hub matched these results</summary>
      <p>Hub matched exact library names, release tags and test program names. The ${link(source(data,'porter','results/ports.csv'),'port table')} and ${link(source(data,'pilot','results/selection.json'),'selected runs')} identify the logs. A timeout counts as a nonpass. Different flags, patches, fixtures and guests can change an outcome.</p>
      <p>To check 25 original files against this snapshot, run the following command from the source directory with Node.js 22.14 or later. It contacts GitHub and reads the files without executing them.</p>
      <pre>node tools/port-review/import.mjs --fetch</pre>
      <p>Source revisions &nbsp; ${['porter','pilot'].map(k=>link('https://github.com/'+data.sources[k].repo+'/tree/'+data.sources[k].ref,data.sources[k].repo+' @ '+data.sources[k].ref.slice(0,8))).join(' · ')}</p>
      </details>`;
    let visible = [];
    const rows = $('pv-rows'), focus = $('pv-focus'), plan = $('pv-download');
    function select(index) {
      for(const button of rows.querySelectorAll('button')) button.setAttribute('aria-pressed',String(Number(button.dataset.row)===index));
      const row = visible[index];
      if (!row) { focus.hidden=true;focus.innerHTML='';return; }
      focus.hidden=false;
      const {library,version,name}=row, state=kind(row.left,row.right);
      const advice = state==='conflict'?rerun(data,row):null;
      const intro = state==='unpaired' ? 'Only one project reported this test. Keep it out of the shared total.' :
        state==='both' ? 'Both programs passed. Check the source revision and build settings before using either result for a new patch.' :
        state==='neither' ? 'Neither project recorded a pass. Compare the last completed step before investigating a cause.' :
        advice.control;
      focus.innerHTML = `<div class="pv-detail">
        <small>${h(library)} · ${h(version)}</small><h3><code>${h(name)}</code></h3>
        <p>${h(intro)}</p>
        ${library==='json-c' && advice ? '<p>'+link(source(data,'porter','ports/json-c/qnx.patch'),'Inspect the test change')+'</p>':''}
        ${advice?'<h4>What to rerun</h4><p>'+h(advice.check)+'</p>':''}
        <div class="pv-sources">${link(source(data,'porter','ports/'+library+'/report.json'),'qnx-porter report')}
          ${link(source(data,'pilot','ports/'+library+'/recipe.json'),'PortPilot recipe')}</div>
        </div>`;
    }
    function update(){
      const lib=$('pv-library').value, verdict=$('pv-outcome').value, query=$('pv-find').value.toLowerCase().trim();
      visible=pinned.filter(r=>(!lib||r.library===lib)&&(verdict==='all'||kind(r.left,r.right)===verdict)&&r.name.toLowerCase().includes(query));
      rows.innerHTML = visible.map((r,i)=>{
        const file=paths(r);
        return '<tr><th scope="row"><button type="button" data-row="'+i+'" aria-controls="pv-focus">'+h(r.name)+'</button><small>'+h(r.library)+'</small></th>'+
          '<td>'+status(r.left,source(data,'porter',file.porter,r.ln),r.ln)+'</td><td>'+status(r.right,source(data,'pilot',file.pilot,r.rn),r.rn)+'</td></tr>';
      }).join('') || '<tr><td colspan="3">No tests match these filters.</td></tr>';
      const count=visible.filter(r=>kind(r.left,r.right)==='conflict').length;
      plan.hidden=!count;
      plan.textContent = 'Download retest plan ('+count+')';
      $('pv-count').textContent=visible.length+(visible.length===1?' result':' results');
      select(0);
    }
    rows.onclick=e=>{
      const b=e.target.closest('button[data-row]');
      if (!b) return;
      select(Number(b.dataset.row));
      if (globalThis.matchMedia?.('(max-width: 800px)').matches) {
        focus.tabIndex=-1;focus.focus({preventScroll:true});focus.scrollIntoView({block:'start'});
      }
    };
    plan.onclick=()=>save('QNX-retest-plan.json',requestPlan(data,visible));
    $('pv-library').onchange=update;$('pv-outcome').onchange=update;$('pv-find').oninput=update;
    update();
  }

  function localView(guest) {
    content.innerHTML = (guest ? `
      <div class="pv-head"><div><h2>Raspberry Pi hardware samples</h2>
      <p>Seven programs share a library. After the I²C service stops, each should report the failed close and allow the next read.</p>
      <small>Recorded QNX 8.0.0 x86_64 · QEMU · Simulated I²C · Converted to JUnit XML</small></div></div>
      <div class="pv-controls"><label>Change<select id="pv-pair"><option value="35-61">Set 35 → 61</option><option value="61-63">Set 61 → 63</option><option value="35-63">Set 35 → 63</option><option value="35-61-63">Check the repair · 35 → 61 → 63</option></select></label>
      <span id="pv-go"></span></div>` : `
      <div class="pv-head"><div><h2>Review a change with JUnit XML</h2>
      <p>Choose the original and proposed runs. Add a rerun to see if the fix kept every pass from both. Files stay in this tab. Names alone cannot verify the source, build or device.</p>
      <small>UTF-8 · Up to 2 MiB and 5,000 test cases per file</small></div></div>
      <div class="pv-uploads"><label>Before<input type="file" id="pv-before" accept=".xml,application/xml,text/xml"></label>
      <label>After<input type="file" id="pv-after" accept=".xml,application/xml,text/xml"></label>
      <label id="pv-third" hidden>Rerun (optional)<input type="file" id="pv-rerun" accept=".xml,application/xml,text/xml"></label>
      <button type="button" id="pv-clear" hidden>Remove rerun</button></div>`) +
      '<div id="pv-notice" role="status"></div><div id="pv-result"></div>';
    const result=$('pv-result'),notice=$('pv-notice');
    function present(report,labels) {
      const third=labels.length===3;
      const {beforePass,afterPass,before,after,lost,gained,missing,added,verdict}=report;
      const outcome=third ? report.restored+' restored · '+report.unresolved+' unresolved · '+report.newLosses+' new losses · '+missing+' missing' :
        lost+' lost · '+gained+' gained · '+missing+' missing · '+added+' added';
      notice.innerHTML='<div class="pv-summary"><strong>'+beforePass+'/'+before+' → '+afterPass+'/'+after+
        (third?' → '+report.rerunPass+'/'+report.rerun:'')+' passed</strong><b>'+h(verdict)+'</b><span>'+outcome+'</span></div>';
      const ordered=report.rows.slice().sort((a,b)=>priority(a)-priority(b));
      function priority(r){
        if (third && ['unresolved','new-loss'].includes(r.state)) return -1;
        if (r.left==='PASS' && r.right!=='PASS') return 0;
        return r.left!==r.right || (third && r.right!==r.rerun)?1:2;
      }
      result.innerHTML = '<div class="pv-table"><table><thead><tr><th scope="col">Test</th>'+labels.map(s=>'<th scope="col">'+h(s)+'</th>').join('')+'<th scope="col">Change</th></tr></thead><tbody>'+
        ordered.map(r=>'<tr><th scope="row">'+h(r.name)+'</th><td>'+status(r.left)+'</td><td>'+status(r.right)+'</td>'+(third?'<td>'+status(r.rerun)+'</td>':'')+'<td>'+h(r.change)+'</td></tr>').join('')+
        '</tbody></table></div><p class="port-caption">Hub compares exact test identities. A missing or skipped test cannot keep a previous pass.</p>'+
        (guest?'<div class="pv-controls">'+labels.map((s,i)=>'<button type="button" id="pv-xml-'+('abc'[i])+'">Save '+h(s)+' XML</button>').join('')+'</div>':
        '<div class="pv-controls"><button id="pv-own-save" type="button">Download comparison</button><small>Includes test names and outcomes. Check for private names before sharing.</small></div>');
    }
    if (guest) {
      const inspect=()=>{
        const sets=$('pv-pair').value.split('-');
        const reports=sets.map(set=>readJUnit(guestReports[set]));
        const go=main.ownerDocument.createElement('a');
        go.href='/challenge.html#'+sets.slice(0,2).join('-');
        go.textContent='Review the patch and logs →';
        $('pv-go').replaceChildren(go);
        present(sets.length===3?recheck(...reports):runs(...reports),sets.map(s=>'Set '+s));
        const detail=document.createElement('details');
        detail.className='port-details';
        detail.innerHTML='<summary>How often did a higher total hide a regression?</summary>'+
          '<p>Hub compared all '+guestScope.pairs+' pairs of '+guestScope.variants+' caller variants with the same two library fixes. In '+guestScope.regressions+' of the '+guestScope.higher+' pairs with different totals, the higher-scoring patch lost a previous pass.</p>'+
          '<p>These are controlled comparisons of the same recorded cases. They do not estimate failure rates in other projects.</p>'+
          '<pre>node tools/guest-proof/decision-audit.mjs</pre>';
        result.append(detail);
        sets.forEach((s,i)=>{
          $('pv-xml-'+'abc'[i]).onclick=()=>download('set-'+s+'.xml',new Blob([guestReports[s]],{type:'application/xml'}));
        });
      };
      $('pv-pair').onchange=inspect;inspect();
    } else {
      let generation=0;
      async function read(file) {
        if (!file?.size || file.size>limit) throw Error('Choose a nonempty XML file up to 2 MiB.');
        let bytes;
        try {bytes=await file.arrayBuffer();}
        catch {throw Error('Could not read this file. Choose it again.');}
        let text;
        try {text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}
        catch {throw Error('Use UTF-8 XML.');}
        return readJUnit(text);
      }
      const inputs=[$('pv-before'),$('pv-after')];
      const optional=$('pv-rerun'),clear=$('pv-clear');
      const cli=document.createElement('details');
      cli.className='port-details';
      cli.innerHTML='<summary>Run this check in CI</summary><p>Download the command and three sample reports. Your files stay here. Use Node.js 22.14 or later and Python 3 on macOS or Linux.</p>'+
        '<button id="pv-kit" type="button">Download CI kit</button><p>Run from the extracted folder. The first command checks for lost passes. The second checks the fix against both earlier runs.</p>'+
        '<pre>node tools/port-review/gate.mjs before.xml after.xml\nnode tools/port-review/gate.mjs before.xml after.xml --rerun fix.xml</pre>'+
        '<p>Exit 0 means the earlier passes held. Exit 1 means a previous pass is absent. Exit 2 means the inputs cannot be checked. Keep your normal test job for new failures.</p>';
      content.append(cli);
      $('pv-kit').onclick=()=>{
        const bytes=Uint8Array.from(atob(kit), ch=>ch.charCodeAt(0));
        download('QNX-Hub-Gate.zip',new Blob([bytes],{type:'application/zip'}));
      };
      const compare=async(event)=>{
        const ticket=++generation;
        result.replaceChildren();
        const files=inputs.map(input=>input.files?.[0]);
        if(event.target!==optional) optional.value='';
        $('pv-third').hidden=!files.every(Boolean);
        clear.hidden=event.target!==optional || !optional.files?.[0];
        if (!files.every(Boolean)){notice.textContent='Choose both reports to compare them.';return;}
        notice.textContent='Reading reports…';
        try {
          if(event.target===optional && optional.files?.[0]) files.push(optional.files[0]);
          const reports=await Promise.all(files.map(read));
          if(ticket!==generation||!result.isConnected)return;
          const third=reports.length===3;
          const report=third?recheck(...reports):runs(...reports);
          present(report,third?['Before','After','Rerun']:['Before','After']);
          $('pv-own-save').onclick=()=>save('Test-comparison.json',{
            format:third?'qnx-hub/junit-recheck/1':'qnx-hub/junit-comparison/1',scope:'Local results by test identity only. Source, build and target unverified.',...report});
        } catch(e) {
          if(ticket===generation&&result.isConnected){notice.textContent='Could not compare these reports. '+e.message;result.replaceChildren();}
        }
      };
      [...inputs,optional].forEach(input=>input.onchange=compare);
      clear.onclick=()=>{
        optional.value='';
        compare({target:clear});
        optional.focus();
      };
    }
  }
  function choose(key) {
    root.querySelectorAll('[data-mode]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.mode===key)));
    setPath(key==='published'?selection:key);
    if(key==='published')publicView();
    else localView(key==='guest');
  }
  for(const button of root.querySelectorAll('[data-mode]'))button.onclick=()=>{
    if(button.getAttribute('aria-pressed')!=='true')choose(button.dataset.mode);
  };
  choose(modes.includes(sourceKey)?sourceKey:'published');
}

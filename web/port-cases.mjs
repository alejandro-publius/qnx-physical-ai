import history from './port-history.mjs';
import {runs} from './port-decision.mjs';
import {recheck} from './port-recheck.mjs';
import {flags, guestRetests, maxBytes, parseRetest} from './port-reruns.mjs';

const original = (path,line) => 'https://github.com/'+path.replace(/^([^/]+\/[^/]+)\//,'$1/blob/')+(line?'#L'+line:'');
const pretty = name => name.replace(/^qnx-target::/,'');
const context = {
  libarchive: {
    title:'Passes rose from 4 to 30. Two earlier passes were lost.',
    summary:'PortPilot ran the same 180 libarchive utility tests three times. The second run gained 28 passes and lost two. Both came back in the third run.',
    next:'Both failures reported that they could not create a temporary directory. The maintainer added cleanup between runs. Check free space and rerun the same commands before changing library code.',
    more:'The first log also contains 957 core tests. This comparison keeps all 180 utility tests present across the three runs, including skips. The logs do not isolate the effect of cleanup.',
    link:'https://github.com/HyunsikParker/portpilot/commit/298f0202f9b157680a1859db3c312bc7de910d1f',
    action:'Inspect the test environment change', project:'PortPilot'
  },
  'libjpeg-turbo':{
    title:'662 passed. What happened to eight earlier checks?',
    summary:'qnx-porter reported 590 passes in 3.0.4 and 662 passes plus two skips in 3.2.1. Eight names disappeared. The library renamed the checks from ifast to islow.',
    next:'The 12-bit checks switched from testorig.ppm to monkey16.png. We rebuilt 3.2.1 and encoded the earlier image with both the shared and static versions of cjpeg.',
    more:'The four 8-bit checks kept the same reference checksum. Hub keeps all eight old names separate from their replacements. A missing name alone cannot establish a regression.',
    link:'https://github.com/libjpeg-turbo/libjpeg-turbo/commit/2468fdcbc0d72c6e51c9b2681aefd34217d710b5',
    action:'Inspect the upstream rename', project:'qnx-porter'
  },
  libxml2:{
    title:'Seven tests passed in each release. Which test disappeared?',
    summary:'Each qnx-porter run passed seven of the eight tests it executed. The newer report also lists 14 skips. It gained testcatalog and no longer lists testThreads. The same testapi failure remains.',
    next:'Upstream moved the thread check into runtest. We built 2.15.4 and ran just the Catalog and Threads group. Each run reported 500 tests with no errors and exited 0.',
    more:'Missing means the standalone test name has no result. The thread checks may still run inside another program. See RELEASES.md in the source for exact commands.',
    link:'https://github.com/GNOME/libxml2/commit/481fd6bbee029e15a6a4015e5160a332d7c18cba',
    action:'Inspect the upstream change', project:'qnx-porter'
  }
};

export function renderCase(key, container, {h,status,link}) {
  const {labels,logs,rows} = history[key];
  const info=context[key];
  const reports=labels.map((_,i)=>rows.filter(row=>row[2*i+1]).map(row=>({name:row[0],status:row[2*i+1]})));
  const diff = runs(...reports.slice(0,2));
  const again = reports.length===3 ? recheck(...reports) : null;
  const citations=new Map(rows.map(row=>[row[0],row]));
  const losses=diff.rows.filter(r=>r.left==='PASS' && r.right!=='PASS');
  const total=reports.map(cases=>{
    const passes=cases.filter(r=>r.status==='PASS').length, skips=cases.filter(r=>r.status==='SKIP').length;
    return passes+'/'+(cases.length-skips)+' passed'+(skips?' ('+skips+' skipped)':'');
  }).join(' → ');
  const recap=again ? again.retained+' of '+again.required+' earlier passes confirmed · '+reports[2].filter(t=>t.status==='FAIL').length+' failed · '+reports[2].filter(t=>t.status==='SKIP').length+' skipped' :
    diff.missing+' missing · '+diff.added+' added · '+diff.shared+' shared';
  const observations=again?.rows ?? diff.rows;
  const ordered=[...observations].sort((a,b)=>score(a)-score(b));
  function score(row) {
    if(row.left==='PASS' && row.right!=='PASS') return 0;
    if(row.left!==row.right || (again && row.right!==row.rerun)) return 1;
    return 2;
  }
  function rowHTML(row) {
    const raw=citations.get(row.name);
    const cells=logs.map((log,i)=>'<td>'+status(raw[2*i+1],original(log,raw[2*i+2]),raw[2*i+2])+'</td>').join('');
    const renamed=key==='libjpeg-turbo' && !row.right ? citations.get(row.name.replace('-ifast-','-islow-')) : null;
    const note=renamed ? link(original(logs[1],renamed[4]),'Renamed'+(row.name.includes('cjpeg12')?' · new input':'')) : h(row.change);
    return '<tr><th scope="row">'+h(pretty(row.name))+'</th>'+cells+'<td>'+note+'</td></tr>';
  }
  container.innerHTML='<div class="pv-head"><h2>'+h(info.title)+'</h2><p>'+h(info.summary)+'</p>'+
    '<small>'+h(info.project)+' · Published QNX 8 x86_64 logs · Compared offline</small></div>'+
    '<div class="pv-summary"><strong>'+total+'</strong><span>'+recap+'</span></div>'+
    '<div class="pv-table"><table><caption class="pv-sr">Earlier passes that need review</caption><thead><tr><th scope="col">Test</th>'+
      labels.map(s=>'<th scope="col">'+h(s)+'</th>').join('')+'<th scope="col">Change</th></tr></thead><tbody id="pv-trace"></tbody></table></div>'+
    '<div class="pv-foot"><button type="button" id="pv-expand" aria-expanded="false" aria-controls="pv-trace">Show all '+ordered.length+' tests</button><small>Line links open the original logs.</small></div>'+
    '<section class="pv-detail"><h3>'+(again?'What changed before the rerun?':'Hub retest · QNX 8.0.0 x86_64 · QEMU')+'</h3><p>'+h(info.next)+'</p>'+
    (again?'':retestView(key,guestRetests))+
    '<div class="pv-sources">'+link(info.link,info.action)+
      (again?'':logs.map((s,i)=>link(original(s.replace('tests.log','tests.junit.xml')),labels[i]+' XML')).join(''))+'</div></section>'+
    '<details class="port-details"><summary>How to reproduce this comparison</summary><p>'+h(info.more)+'</p>'+
    '<p>Hub compared archived results by exact name. The reports came from the projects’ own tools. To verify the eleven source files for all three examples, run this from your copy of the source with Node.js and Python 3. It reads public files from GitHub.</p>'+
    '<pre>node tools/port-review/history.mjs --fetch</pre>'+
    (again?'':'<p>Hub kept separate counts from two new boots. See tools/port-review/retest/README.md for the sources and build steps. To check the saved counts offline, run</p>'+
    '<pre>node tools/port-review/retest/check.mjs</pre>'+
    '<label>Check your own retest file here<input id="pv-retest" type="file"></label>'+
    '<p>Choose the kit’s serial.log or host.txt. The file stays in this tab.</p><div role="status" id="pv-local"></div>')+
    '</details>';
  if (!again) bindRetest(key,container);
  const toggle=container.querySelector('#pv-expand');
  const body=container.querySelector('#pv-trace');
  function show(expanded) {
    body.innerHTML=(expanded?ordered:ordered.slice(0,losses.length)).map(rowHTML).join('');
    toggle.textContent=expanded?'Show only earlier passes that changed':'Show all '+ordered.length+' tests';
    toggle.setAttribute('aria-expanded',String(expanded));
  }
  toggle.onclick=()=>show(toggle.getAttribute('aria-expanded')!=='true');
  show(false);
}

function retestView(key,boots) {
  const xml=key==='libxml2';
  const total=boots.length;
  const heading=xml ? flags(boots).length+' of '+(total*3)+' runs wrote to stderr' :
    (total*4)+' of '+(total*4)+' encodes matched the original checksums';
  const titles=xml?['Run','Reported','stderr lines','Load warnings','Entity messages']:
    ['Program','Bits','Bytes','Original MD5','Wrong MD5'];
  const compact=xml?['Run','Passed','stderr','Loads','Entities']:['Program','Bits','Bytes','MD5','Bad MD5'];
  const rows=boots.flatMap(boot=>{
    const target=boot.cpu?boot.cpu+' vCPU'+(boot.cpu===2?'s':''):'Host';
    return xml ? boot.xml.map(([n,,,,,lines,loads,entities])=>
      [target+' · '+n,'500 passed',lines.toLocaleString('en-US'),loads,entities]) :
      boot.jpeg.map(([program,bits,,,,bytes])=>[program+' · '+target,bits,bytes.toLocaleString('en-US'),'Matched','Rejected']);
  });
  return '<h4>'+heading+'</h4><div class="pv-table pv-retest-table" tabindex="0" role="region" aria-label="Retest counts"><table>'+
    '<caption class="pv-sr">'+heading+'</caption><thead><tr>'+titles.map((s,i)=>'<th scope="col" aria-label="'+s+'">'+
      '<span class="pv-wide">'+s+'</span><span class="pv-compact">'+compact[i]+'</span></th>').join('')+
    '</tr></thead><tbody>'+rows.map(([label,...fields])=>'<tr><th scope="row">'+label+'</th>'+
      fields.map((value,i)=>'<td'+(xml && i===1 && value!=='0'?' class="bad"':'')+'>'+value+'</td>').join('')+'</tr>').join('')+
    '</tbody></table></div><p>'+(xml?
      'Counts refer to lines of text. One error can produce several lines. Check the diagnostics before accepting the pass.' :
      'The same comparison rejected an all-zero checksum for every file. These results cover the earlier input only.')+'</p>';
}

function bindRetest(key,container) {
  const input=container.querySelector('#pv-retest'), output=container.querySelector('#pv-local');
  let version=0;
  input.onchange=async ()=>{
    const seq=++version, file=input.files?.[0];
    output.replaceChildren();
    if (!file) return;
    try {
      if (file.size>maxBytes) throw Error();
      const boot=parseRetest(await file.text());
      if (seq!==version) return;
      output.innerHTML='<strong>'+(boot.cpu?'QNX record':'Host control')+' · local file · origin unverified</strong>'+retestView(key,[boot]);
    } catch {
      if (seq===version) output.textContent='Could not verify this retest. Check the size (up to 512 KiB) and run the command with --input for details.';
    }
  };
}

import {icon as I} from './icons.mjs';
import {samplePatch,reviewRepair,openRepair,repairKit,proposalFor,advance,verifyRepair} from './repair-model.mjs';
import {applySampleDiff} from '../twins/bench/i2c/checkout/diff.mjs';

// A portable copy keeps decisions in this open document. Files only leave
// the page through an explicit download. The server writes to its checkout.
const sessionReleases=[];
const names = {
  0:'Original sample code', 1:'Return errors · PR #13', 32:'Restore access · PR #3',
  33:'Both library fixes', 34:'PR #3 + LCD check', 35:'Library fixes + LCD', 59:'Six pass · light fails',
  61:'Six pass · display fails', 63:'All four callers fixed', sensor:'Sensor follow-up',
};
const callerBits = {2:2,4:4,7:8,8:16};
const order=[2,4,7,8,1,5,6];
const displayName = {1:'Potentiometer',2:'LCD display',4:'Light sensor',5:'GG board',6:'LED control',7:'SHT3x sensor',8:'Controller'};
const fmt=v=>String(v).replace(/^-/,'−');
const button=(id,text,icon='',style='')=>`<button type="button" data-repair="${id}" class="${style}">${icon?I(icon,16):''}${text}</button>`;

function cause(app,row) {
  if(!row)return 'The source changed. The archived QNX result belongs to an earlier build.';
  if(!row.fault)return 'The service stayed up. A normal close should return success. The error case needs a separate check.';
  if(!row.cleanup)return 'The library discarded the error from close. Even a program that checks the return value sees success.';
  if(!row.exit)return app.id===8 ? 'A wrapper discarded the error. The controller could not report it.' :
    'The library returned an error. The program ignored it and reported success.';
  if(!row.next)return 'The program reported the failure, but the old handle or lock blocked the next test read.';
  return 'The supervisor can see that cleanup failed. The test harness also reached the replacement service.';
}

function trace(row) {
  const node=(title,value,note,style='')=>`<div class="rp-node ${style}"><span>${title}</span>
    <strong>${value}</strong><small>${note}</small></div>`;
  if(!row)return `<div class="rp-missing">${I('clock',26)}<div><strong>No matching QNX build</strong>
    <small>Six other programs still have matching inputs.</small></div></div>`;
  return `<div class="rp-trace">
    ${node('QNX close',row.fault?'EBADF':'0',row.fault?'Old handle':'Closed')}
    ${I('arrow',18)}
    ${node('I²C library',fmt(row.cleanup),row.cleanup?'Error returned':'Success',row.fault&&!row.cleanup?'bad':'')}
    ${I('arrow',18)}
    ${node('Program exit',row.exit,row.exit?'Failure reported':row.fault?'False success':'Success',row.exit===row.fault?'good':'bad')}
  </div>
  <div class="rp-read ${row.next?'':'bad'}">${I(row.next?'check':'info',16)}
    ${row.next?`The test harness read <b>${row.next}</b> from the replacement service.`:'The test harness skipped the next read. The lock or handle was still in use.'}</div>`;
}

function sourceView(library,tree,app,h) {
  const data=library.model.apps.find(x=>x.id===app.id);
  const path=library.model.paths[data.deps[0]];
  const excerpt=files=>{
    const lines=files[path].split('\n');
    const i=lines.findLastIndex(line=>/smbus_cleanup\(|pwm_driver_pca9685_destroy/.test(line));
    if(i<0)return null;
    const next=lines[i+1]?.trim();
    return {number:i+1,text:lines[i].trim(),next:next==='return 0;' ? {number:i+2,text:next} : null};
  };
  const orig=excerpt(library.original),edited=excerpt(tree);
  if(!orig || !edited)return '';
  const line=(tag,item,sign)=>`<div class="${tag}"><span>${item.number} ${sign}</span><code>${h(item.text)}</code></div>`;
  const changed=orig.text!==edited.text;
  const base='https://github.com/'+library.project+'/blob/'+library.upstream+'/'+path+'#L'+orig.number;
  return `<div class="rp-source">
    <a href="${h(base)}" target="_blank" rel="noopener noreferrer">${I('file',14)}${h(path.split('/').at(-1))} ${I('external',12)}</a>
    ${changed?line('was',orig,'−')+line('now',edited,'+'):line('',edited,'')}
    ${edited.next?line('',edited.next,''):''}
  </div>`;
}

function programs(review,appId,fault,selection) {
  const cells=order.map(id=>{
    const app=review.checks.find(a=>a.id===id);
    const row=app.rows[fault];
    const label=!row?'Needs run':row.pass?'Pass':row.fault&&!row.exit?'Missed error':'Blocked';
    const compare=fault && selection===61;
    const badge=compare && id===2?'Lost pass':compare && id===4?'Regained':label;
    const type=!row?'missing':row.pass?'good':'bad';
    return `<button type="button" data-repair="app-${app.id}" aria-pressed="${id===appId}">
      <span>${displayName[id]}</span><code>${row?.exit??'–'}</code>
      <small class="${type}">${badge}</small></button>`;
  });
  return `<aside class="rp-programs" aria-label="Programs that share the library">
    <div class="rp-comparison"><h3>Who else uses this library?</h3>
    <div class="rp-total"><b>${review.passed} of 7</b> pass both tests</div>
    <div class="rp-labels"><span>Program</span><span>Exit</span><span>${fault?'Service stopped':'Normal close'}</span></div>
    ${cells.slice(0,2).join('')}</div>${cells.slice(2).join('')}
    <div class="rp-hint">Choose a program to inspect its source and test results.</div>
  </aside>`;
}

function evidence(library,review,app,record,h) {
  const rows=app.rows.map(r=>`<div><b>${r.fault?'Service stopped':'Normal close'}</b><code>${h(r.raw)}</code></div>`).join('');
  const bin=review.result?.guest ? 'Separate guest run' : app.binary || 'No matching binary';
  return `<details class="rp-proof">
    <summary>Inspect ${h(app.name)} evidence</summary>
    <div class="rp-observations">
      ${rows || '<p>Both QNX observations are missing for these inputs.</p>'}
      <p>Each row records the program ID, transfer count, close error, library result, return value, cached handle, lock state, next byte, retry results and process exit. Error 9 means EBADF.</p>
      <dl><dt>Environment</dt><dd>${h(library.model.target)} · QEMU · ${h(library.model.compiler)}</dd>
        <dt>Kernel</dt><dd>${h(library.model.kernel)}</dd>
        <dt>Source set</dt><dd>${h(review.impact.after.source)}</dd>
        <dt>Test setup</dt><dd>${h(library.model.basis)}</dd>
        <dt>Binary</dt><dd>${h(bin)}</dd></dl>
      ${review.result?.guest ? `<details><summary>Guest log and build records</summary><pre>${h(record.data.serial)}\n${h(record.data.build)}</pre></details>` : ''}
    </div></details>`;
}

function nextAction(review,selection,packet,id) {
  if(selection==='sensor' && !packet) return button('host','Compare the host result','arrow','rp-primary');
  if(selection==='sensor' && packet==='host')return button('guest','Check the QNX rerun','arrow','rp-primary');
  if(selection==='accepted')return '';
  if(selection===0)return button('status','Try the error return','arrow','rp-primary');
  if(selection===34)return button('report','Add the library error return','arrow','rp-primary');
  if(selection===1 || selection===32)return button('both','Combine the library fixes','arrow','rp-primary');
  if(selection===59)return button('swap','Compare the other six passes','arrow','rp-primary');
  if(selection===61)return button('all','Keep both repairs','check','rp-primary');
  if(selection===33 && callerBits[id])return button('one',id===2?'Fix the display program':'Fix this program','branch','rp-primary');
  if(!review.ready)return button('all','Fix '+(selection===33?'all four':'the other '+(7-review.passed))+' programs','branch','rp-primary');
  return '';
}

function sensorResult(review,packet,host) {
  const n=review.impact.after.known;
  const guest=review.result?.guest;
  return `<div class="rp-rerun" id="rp-sensor">
    <h3>One program changed</h3>
    <p>The temperature sample now checks the sensor data and limits repeated failures. Its build no longer matches the earlier QNX result.</p>
    <div class="rp-verdicts">
      <div><b>${n}/7</b><span>Archived matches</span></div>
      <div><b>${host?host.result.passed+'/7':'—'}</b><span>macOS · Arm64</span></div>
      <div class="${guest?'good':'missing'}"><b>${guest?review.passed+'/7':'Needed'}</b><span>QNX rerun</span></div>
    </div>
    <p>${guest?'The separate QNX run matches this patch. Both tests passed for every program. Four LCD controls matched.':
      packet?'All seven passed on the Mac. We still need the result from QNX for the new sensor build.':
      'The other six builds still match. Check the result from the developer’s Mac first.'}</p>
  </div>`;
}

export async function mountRepair(root,{request,download,chooseFile,h,onRelease}) {
  const {library,portable,releases,head:base}=await request('repairs');
  if(!root.isConnected)return;
  let head=base;
  if(portable)for(const item of sessionReleases) {
    const verified=await verifyRepair(library,head,item);
    releases.push(verified);
    head=advance(head,verified);
  }
  let selection=head.count?'accepted':33, appId=2, fault=1, packet=null;
  let reading=head.count, imported=null, reviewMode=false, busy=false, kit, message='', ticket=0;
  const getKit=async()=>kit??=new Uint8Array(await (await request('repairs/kit')).arrayBuffer());
  const focus=id=>root.querySelector('[data-repair="'+id+'"]')?.focus({preventScroll:true});
  const help=msg=>{const box=root.querySelector('#rp-note');if(box)box.textContent=msg;};
  const pick=(value,id=2)=>{
    selection=value;appId=id;fault=1;packet=null;reading=0;
    imported=null;reviewMode=false;message='';
  };
  const readVersion=n=>{
    pick('accepted');reading=n;
    message='Viewing local version '+n+'. The original revision is always available in the comparison menu.';
  };
  function current(){
    if(reading){
      const proposal=releases[reading-1];
      return {patch:proposal.data.patch,record:proposal.data.record,proposal};
    }
    return {patch:samplePatch(library,selection), record:packet ? library[packet] : null};
  }
  const ownKind=()=>selection==='sensor'?'sensor':'callers';
  const getProposal=()=>reading ? releases[reading-1] : imported?.proposal || proposalFor(library,head,ownKind());

  function historyPanel() {
    if(!releases.length)return '';
    return `<div class="rp-history" aria-label="Local releases">
      <b>${portable?'This tab':'This checkout'}</b>
      ${releases.map(({data},i)=>`<button type="button" data-repair="version-${i+1}" aria-pressed="${reading===i+1}">v${i+1} · ${data.source.slice(0,7)}</button>`).join('')}
      ${button('both','Start over','back','rp-plain')}
    </div>`;
  }
  function returnPanel(review,saved,patch) {
    const active=imported?.proposal || saved;
    const existing=head.sources.indexOf(review.impact.after.source)+1;
    if(existing && !saved)return `<div class="rp-share">${button('version-'+existing,'View local version '+existing,'history')}</div>`;
    if(!review.ready)return '';
    if(!saved && head.count && patch===samplePatch(library,63))
      return `<p class="rp-share">This version would remove a later edit. Open v${head.count} to keep that change.</p>`;
    const title=saved ? 'Local version '+reading : imported?'Returned repair verified':reviewMode?'Review before accepting':'Ready for another developer';
    const explanation=saved ? 'Rechecked against the original source and your copy of the QNX evidence.' :
      reviewMode ? (portable?'This keeps the repair in the open page until you reload. Download the kit to keep a copy.':
        'Accepting adds a new file under sample-releases in this checkout. Nothing is sent to GitHub.') :
      'Send the kit to a maintainer. They can open it in another copy of Hub and check the observations before accepting.';
    return `<div class="rp-return" id="rp-return">
      <h3>${title}</h3><p>${explanation}</p>
      ${active ? `<code>${active.data.target} · v${active.data.revision} · ${active.digest.slice(0,12)}</code>` : ''}
      ${reviewMode||saved ? `<details><summary>Read the complete patch</summary><pre>${h(patch)}</pre></details>`:''}
      <div class="rp-actions">
        ${!saved && reviewMode ? button('accept',portable?'Keep v'+(head.count+1)+' in this tab':'Accept as local v'+(head.count+1),'check','rp-primary') : ''}
        ${button('kit','Download repair kit','download',reviewMode?'':'rp-primary')}
        ${!saved && !reviewMode ? button('review','Review locally','file') : ''}
        ${!saved && reviewMode ? button('cancel','Cancel','','rp-plain'):''}
      </div>
    </div>`;
  }

  async function draw(focusId) {
    const token=++ticket;
    const {patch,record,proposal}=current();
    const tree=patch ? applySampleDiff(library.original,patch) : library.original;
    const review=await reviewRepair(library,patch,record);
    const sensor=patch===library.sensor;
    const host=sensor && packet ? await reviewRepair(library,patch,library.host) : null;
    if(token!==ticket || !root.isConnected)return;
    const app=review.checks.find(a=>a.id===appId),row=app.rows[fault];
    const actual=selection==='accepted' ? 'Local version '+reading : names[selection] || 'Selected callers';
    const decision=review.ready?'ready':review.known<7?'incomplete':'hold';
    const choice=(value,label)=>`<button type="button" data-repair="case-${value}" aria-pressed="${fault===value}">${label}</button>`;
    const prompt=selection===61 ? 'The light sensor now reports failures. The LCD lost that check. Both versions pass six.' :
      selection===59 ? 'The display reports the error. The light sensor still hides it. Can another set of six do better?' :
      selection===35 ? 'The display now reports the failure. Three callers still ignore the same error.' :
      selection===34 ? 'The display checks the result now. The library still returns zero when the service stops. Which line needs to change next?' :
      selection===33 ? 'Two proposed library fixes restore access and return the error. Four programs still ignore it.' :
      selection===32 ? 'The test reaches the replacement service. What if you change the display program before the library reports the error?' :
      review.ready ? 'All seven programs report the failure, keep a normal close successful and let the harness read again.' :
      'QNX runs the device service in its own process. What happens when that process exits just before close?';
    root.innerHTML=`
      <div class="rp-head">
        <div class="rp-scope"><span>${I('chip',16)} Recorded on QNX 8.0.0</span><span>x86_64 QEMU</span><span>Simulated I²C · No board</span></div>
        ${button('open','Open repair kit','fileup')}
      </div>
      ${historyPanel()}
      <div role="status" id="rp-note">${h(message)}</div>
      <div class="rp-grid" data-selection="${selection}" data-state="${decision}">
        <div class="rp-lab">
          <div class="rp-controls">
            <label>Compare <select data-rp-select aria-label="Compare code versions">
              ${!Object.hasOwn(names,selection) ? `<option selected disabled>${actual}</option>` : ''}
              ${[33,35,63,'sensor',59,61,0,1,32,34].map(n=>`<option value="${n}" ${selection===n?'selected':''}>${names[n]}</option>`).join('')}
            </select></label>
            <div role="group" aria-label="Close condition">${choice(1,'Service stopped')}${choice(0,'Normal close')}</div>
          </div>
          <h2>${h(app.name)}</h2>
          <p class="rp-summary">${sensor && appId===7 && !row?'The temperature program has a new build. Which tests still apply?':cause(app,row)}</p>
          ${sensor && !proposal ? sensorResult(review,packet,host) : ''}
          ${row?trace(row):''}
          ${sourceView(library,tree,app,h)}
          <div class="rp-actions">
            ${nextAction(review,selection,packet,appId)}
            ${selection===32 ? button('first','Try the LCD fix first','branch','rp-plain'):''}
            ${selection===35 ? button('equal','Compare two partial fixes','branch','rp-plain'):''}
            ${review.ready && !reviewMode && !sensor && !releases.some(r=>r.data.patch===library.sensor) && (!proposal || reading===head.count) ?
              button('sensor','Try the next sensor edit','arrow','rp-plain') : ''}
          </div>
          ${returnPanel(review,proposal,patch)}
          ${evidence(library,review,app,record,h)}
        </div>
        <div class="rp-side">
          ${programs(review,appId,fault,selection)}
          <p class="rp-explain">${sensor ? 'The QNX rerun tests service loss after the sensor edit. The separate sensor replay checks invalid readings.' : prompt}</p>
          <a class="rp-pair" href="/challenge.html#59-61">Which test stopped passing? ${I('arrow',14)}</a>
        </div>
      </div>`;
    if(focusId==='compare')root.querySelector('[data-rp-select]').focus({preventScroll:true});
    else if(focusId)focus(focusId);
    root.ariaBusy='false';
  }

  async function handle(act){
    if(act.startsWith('app-'))appId=Number(act.slice(4));
    else if(act.startsWith('version-'))readVersion(Number(act.slice(8)));
    else if(act.startsWith('case-'))fault=Number(act.slice(5));
    else if(act==='one')pick(33|callerBits[appId],appId);
    else if(act==='status')pick(1);
    else if(act==='first')pick(34);
    else if(act==='report')pick(35);
    else if(act==='both')pick(33);
    else if(act==='all')pick(63);
    else if(act==='equal')pick(59,4);
    else if(act==='swap')pick(61,2);
    else if(act==='sensor')pick('sensor',7);
    else if(act==='host' || act==='guest') {
      packet=act==='host'?'host':'qnx';appId=7;
    } else if(act==='review') {
      const proposed=await getProposal();
      await verifyRepair(library,head,proposed);
      reviewMode=true;message='Checked the source, target and both observations for each program.';
    } else if(act==='cancel') {
      reviewMode=false;imported=null;message='Review closed. No local version was added.';
    } else if(act==='kit') {
      const proposal=await getProposal();
      help('Preparing the patch and its test…');
      const bytes=await getKit();
      download('QNX-Repair-v'+proposal.data.revision+'.zip',repairKit(bytes,proposal));
      help('Open this ZIP in a second copy of Hub or extract it and run node scripts/review-patch.mjs --recheck.');
      return;
    } else if(act==='open') {
      chooseFile('.zip,.json',async ([file])=>{
        if(!root.isConnected || busy)return;
        await run(async()=>{
          help('Checking the returned repair against this copy…');
          const checked=await openRepair(library,head,file,getKit);
          if(!root.isConnected)return;
          const sensor=checked.kind==='sensor';
          pick(sensor?'sensor':63,sensor?7:2);
          packet=sensor?'qnx':null;
          imported=checked;reviewMode=true;
          message='Verified against this copy. Review the patch before accepting it.';
          await draw('accept');
          root.querySelector('#rp-return')?.scrollIntoView({block:'nearest'});
        });
      });
      return;
    } else if(act==='accept' && reviewMode && !reading) {
      const proposal=await verifyRepair(library,head,await getProposal());
      if(portable)sessionReleases.push(proposal);
      else {
        const saved=await request('repairs/accept',{kind:ownKind(),digest:proposal.digest});
        if(saved.digest!==proposal.digest)throw Error('The accepted version differs. Reload the project.');
      }
      releases.push(proposal);
      head=advance(head,proposal);
      onRelease(head);
      readVersion(head.count);
      message='Accepted v'+reading+(portable?' in this tab. Download the kit before reloading.':' in sample-releases. The previous source is still available.');
    } else return;
    const next={one:'all',all:'kit',host:'guest',guest:'kit',review:'accept',cancel:'review',
      equal:'swap',swap:'all',sensor:'host',both:'one',status:'both',first:'report',report:'all',accept:'kit'};
    await draw(next[act] || act);
    if(root.isConnected && next[act])root.querySelector('[data-repair="'+next[act]+'"]')?.scrollIntoView({block:'nearest'});
  }
  async function run(action){
    if(busy)return;
    busy=true;
    root.ariaBusy='true';
    try { await action(); }
    catch(e){help(e.message);}
    finally{busy=false;root.ariaBusy='false';}
  }
  root.addEventListener('click',e=>{
    const trigger=e.target.closest('[data-repair]');
    if(trigger)run(()=>handle(trigger.dataset.repair));
  });
  root.addEventListener('change',e=>{
    if(!e.target.matches('[data-rp-select]'))return;
    const option=e.target.value;
    run(()=>{
      pick(option==='sensor'?option:Number(option),option==='sensor'?7:2);
      return draw('compare');
    });
  });
  await draw();
}

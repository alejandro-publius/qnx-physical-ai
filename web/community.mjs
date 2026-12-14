// Public data comes from this checkout. Local previews are shown only to this user.
export function community({ main, dlg, modal, h, I, btn, ns, stepList, request, refresh, jsonFile, download,
  chooseFile, readJSON, notify, go, getLocal, put, state, bundleView }) {
  const $ = selector => document.querySelector(selector);
  const route = r => '#workflow/' + r.id + '/' + r.version;
  const ref = r => r.id + '@' + r.version;
  const owner = name => `<a href="#people/${encodeURIComponent(name)}">${h(name)}</a>`;
  const project = r => `<a href="${route(r)}">${h(r.name)} <span>v${r.version}</span></a>`;
  const props = r => `data-id="${r.id}" data-version="${r.version}"`;
  const needsQnx = r => r.steps.some(id => state().catalog.steps[id].native);
  const badge = (text, ok) => `<span class="e-flag ${ok ? 'e-pass' : ''}">${h(text)}</span>`;
  const target = r => r.target === 'host' ? 'Host · ' + r.system + ' ' + r.arch : 'QNX · ' + r.arch;
  let verified = {entries:[], changes:[], pending:[]}, issue, editing, reviewing;
  async function load() {
    try {
      verified = await request('community');
      issue = '';
    } catch (e) {
      verified = {entries:[], changes:[], pending:[]};
      issue = e.message;
    }
  }
  const warning = () => issue ? `<div class="alert" role="alert">Evidence unavailable. ${h(issue)}</div>` : '';
  const match = (report, r) => report.recipeId === r.id && report.version === r.version;
  const boots = r => verified.entries.filter(e => match(e.report, r));
  const records = r => verified.changes.filter(e => match(e.change.report, r));
  function pitch() {
    const replay = verified.replay;
    if (!replay) return warning();
    return `<div class="e-spot">
      <span class="e-art">${I('pulse',23)}</span><span><b>One program still exits successfully after a failed close.</b>
      <small>Follow the error through seven C programs. Carry the check into your next revision.</small></span>
      <div class="e-links"><a href="/patch.html">Inspect QNX results ${I('arrow',16)}</a>
      <a href="/trace.html">Trace a QNX 8 pulse ${I('arrow',16)}</a>
      <a href="/release.html">Replay a station fault ${I('arrow',16)}</a></div></div>`;
  }
  const trail = label => `<div class="e-trail"><a href="#registry">Marketplace</a> <span>/</span> ${h(label)}</div>`;
  const missing = () => { main.innerHTML = `<div class="empty"><h1>Release unavailable</h1>
    <p>This link doesn’t match a release in your checkout.</p><a href="#registry">Browse projects</a></div>`; };
  function measurements(report) {
    return `<div class="e-metrics"><div><b>Probe</b><b>Median</b><b>p99</b><b>Peak</b></div>${report.results.map(row =>
      `<div><b>${h(row.id)}${row.passed ? '' : ' · Failed'}</b><span>${ns(row.p50_ns)}</span><span>${ns(row.p99_ns)}</span><span>${ns(row.max_ns)}</span></div>`).join('')}</div>`;
  }
  const short = hash => `<code title="${hash}">${hash.slice(0,12)}</code>`;
  function proof(entry, index) {
    const {report, boot, capture} = entry;
    return `<details class="e-record" ${index === 0 ? 'open' : ''}>
      <summary>${boot ? 'QEMU · Boot ' + boot : h(entry.origin)} · ${report.passed ? 'Passed' : 'Failed'} <span>${h(report.createdAt.slice(0,10))}</span></summary>
      ${measurements(report)}
      <div class="e-proof">Bundle ${short(report.digest)} ${capture ? ' · Capture ' + short(capture) : ''}
       ${btn('community-report','Report','download','plain','data-index="'+index+'"')}</div>
      </details>`;
  }
  let visibleProof = [];
  function release(id, version) {
    const {catalog, runs} = state();
    const versions = Object.hasOwn(catalog.versions, id) && catalog.versions[id];
    const r = versions && (version === undefined ? versions[0] : versions.find(v => v.version === version));
    if (!r) return missing();
    document.title = r.name + ' v' + r.version + ' · QNX Hub';
    const original = records(r)[0];
    const related = verified.changes.filter(e => ref(e.change.base) === ref(r));
    const local = runs.filter(e => match(e.report, r) && JSON.stringify(e.recipe) === JSON.stringify(r));
    const pinned = boots(r);
    visibleProof = [...pinned];
    if (original) {
      visibleProof.push({report:original.change.report, origin:'Contributor · ' + target(original.change.report)});
      if (original.repeat) visibleProof.push({report:original.repeat, origin:'Maintainer · ' + target(original.repeat)});
    }
    const evidence = arch => {
      const rows = visibleProof.filter(p => p.report.target === arch);
      if (!rows.length) return badge('No evidence');
      const passed = rows.every(p => p.report.passed);
      return badge(passed ? rows.length + ' passed' : 'Failure recorded', passed);
    };
    const reviews = catalog.reviews.filter(x => x.workflow === ref(r));
    const latest = versions[0].version === r.version;
    main.innerHTML = `<section class="exchange">${trail(r.category)}${warning()}
      <div class="e-head"><div><h1>${h(r.name)}</h1><p>${h(r.description)}</p>
      <div class="e-by">${owner(r.author)} · v${r.version} ${badge(latest ? 'Latest' : 'Earlier release',latest)}</div></div>
      <div class="row wrap">${btn('fork','Fork','branch','',props(r))}${needsQnx(r) ?
        btn('install','Install workflow','download','blue',props(r)) : btn('run','Run preview','play','blue',props(r))}</div></div>
      <div class="e-grid"><div>
      ${original ? `<section class="e-box e-accepted"><div class="kicker">Accepted change</div><h2>${h(original.change.summary)}</h2>
        <p>${owner(original.change.contributor)} · Based on ${project(original.change.base)}</p>
        ${diff(original.change)}${btn('community-receipt','Download review','download','plain','data-key="'+original.key+'"')}</section>` : ''}
      <section class="e-box"><h2>Target evidence</h2><p>Results for this release only. A compiled bundle alone has no verdict.</p>
        <div class="e-targets"><div>QNX 8 · x86_64 ${evidence('x86_64')}</div><div>QNX 8 · ARM64 ${evidence('aarch64le')}</div>
        <div>Host ${evidence('host')}</div></div>
        ${pinned.length ? '<p class="e-note">Recorded QEMU runs. Hub checked the measurements against the serial logs and rebuilt the bundle digest. Timings reflect emulation.</p>' : ''}
        ${original && !original.repeat ? '<p class="e-note">Contributor report checked for consistency. Target identity is self-reported.</p>' : ''}
        ${visibleProof.map(proof).join('')}
        ${local.length ? `<a class="e-local" href="#runs">${local.length} private run${local.length === 1 ? '' : 's'} on this workstation →</a>` : ''}
      </section>
      <section class="e-box"><h2>Workflow</h2><p>${r.samples} samples per probe · ${needsQnx(r) ? 'Requires QNX 8' : 'Host or QNX 8'}</p>
      ${stepList(r)}<div class="row wrap">${btn('install','Install','download','',props(r))}${btn('json','Recipe JSON','file','',props(r))}</div></section>
      </div><aside>
        <section class="e-box"><h2>Releases</h2><label class="field">Version<select id="e-version">${versions.map(v =>
          `<option value="${v.version}" ${v.version === r.version ? 'selected' : ''}>v${v.version}</option>`).join('')}</select></label>
          ${related.map(x => `<p>Updated in ${project(x.change.candidate)}</p>`).join('')}
          <p class="e-note">${h(r.id)} · MIT</p>
          ${btn('details','Reviews (' + reviews.length + ')','star','plain',props(r))}
        </section>
        <section class="e-box"><h2>Contribute</h2><p>${latest ? 'Edit a fork, test the proposed version and send one file to its maintainer.' : 'Start from the latest release to propose a change.'}</p>
          ${latest ? btn('fork','Fork this release','branch','',props(r)) : project(versions[0])}
          <a href="#changes" class="e-local">Review changes →</a></section>
        ${r.id === 'mailbox-pair' ? `<a class="e-box e-example" href="/release.html#ipc">${I('pulse',21)}<b>Explore IPC timing</b><p>Use the original v1.0.0 guest recordings to compare peak and p99 latency.</p></a><a href="/release.html" class="e-box e-example">${I("repo",21)}<b>Station sign test</b><p>Take the three-message regression into another project.</p></a>` : ''}
      </aside></div></section>`;
    $('#e-version').onchange = e => go('workflow/' + id + '/' + e.target.value);
  }
  function profile(name) {
    const versions = Object.values(state().catalog.versions).flat().filter(r => r.author === name);
    const contributions = verified.changes.filter(x => x.change.contributor === name);
    if (!versions.length && !contributions.length) return missing();
    document.title = name + ' · QNX Hub';
    main.innerHTML = `<section class="exchange">${trail('Contributors')}${warning()}<div class="e-head">
      <div><h1>${h(name)}</h1><p>Local contributor history · Names come from release files and are self-reported.</p></div></div>
      <div class="e-grid"><section class="e-box"><h2>Published releases</h2>${versions.map(r =>
        `<div class="e-item">${project(r)}${badge(r.category)}</div>`).join('') || '<p>No authored releases yet.</p>'}</section>
      <section class="e-box"><h2>Accepted changes</h2>${contributions.map(c =>
        `<p>${project(c.change.candidate)}<br>${h(c.change.summary)}</p>`).join('') || '<p>No accepted changes under this name.</p>'}</section></div></section>`;
  }
  function diff({base, candidate}) {
    const fields = [['description','Description'],['category','Category'],['steps','Probe order'],['samples','Samples'],['budgetNs','p99 limits']];
    const describe = (r,k) => k === 'steps' ? r.steps.join(' → ') : k === 'budgetNs'
      ? Object.entries(r.budgetNs).map(([id,n]) => id+' ≤ '+ns(n)).join(', ') || 'Measure only' : String(r[k]);
    return `<div class="e-diff">${fields.filter(([k]) => describe(base,k) !== describe(candidate,k)).map(([k,label]) =>
      `<div><b>${label}</b><del>${h(describe(base,k))}</del><ins>${h(describe(candidate,k))}</ins></div>`).join('')}</div>`;
  }
  function changes() {
    main.innerHTML = `<section class="exchange">${trail('Contributions')}${warning()}
      <div class="e-head"><div><h1>Change review</h1><p>Check a proposed release against the original workflow and its test results.</p></div>
      <div class="row wrap">${btn('community-example','Try a local example','play')}${btn('community-import','Review a file','fileup','blue')}</div></div>
      <div class="e-grid"><div><section class="e-box"><h2>Proposed changes</h2>
        ${verified.pending.map(x => `<div class="e-item"><div>${h(x.change.summary)}<p>${h(x.change.contributor)} · ${h(ref(x.change.candidate))}</p></div>
          ${btn('community-open','Review','arrow','','data-key="'+x.key+'"')}</div>`).join('') ||
          '<p>There are no open proposals in this checkout. Import a contributor’s file or try a local example to see the review.</p>'}
      </section><section class="e-box"><h2>Accepted releases</h2>${verified.changes.map(x =>
        `<div class="e-item"><div>${project(x.change.candidate)}<p>${h(x.change.summary)} · ${owner(x.change.contributor)}</p></div>${badge('Accepted',true)}</div>`).join('') ||
          '<p>Accepted changes will appear here with a link to the parent release and both test reports when available.</p>'}</section></div>
      <aside class="e-box"><h2>Return a change</h2><ol><li>Fork a workflow from the <a href="#registry">marketplace</a>.</li><li>Edit a probe, sample count or timing limit.</li><li>Choose <b>Propose change</b> and test the new version.</li><li>Send the downloaded JSON to a maintainer or add it to <code>proposals/</code> in a Git pull request.</li></ol></aside></div></section>`;
  }
  function propose(base, draft, example = false) {
    const version = base.version.split('.').map(Number);
    version[2]++;
    const candidate = {...draft, id:base.id, name:base.name, author:base.author, version:version.join('.')};
    const contributor = example ? 'Local example' : draft.author === 'Local author' ? getLocal('contributor','') : draft.author;
    editing = {base, candidate, example};
    modal('Propose a change', `<p>${h(base.name)} · v${base.version} → v${candidate.version} · ${h(base.author)}</p>
      ${example ? '<p class="e-note">Local demonstration using a real host run. Nothing is shared or published automatically.</p>' : ''}
      ${diff(editing) || ''}
      <label class="field">Contributor name<input id="e-name" maxlength="64" value="${h(contributor)}" placeholder="Your name or handle"></label>
      <label class="field">Why should this change ship?<input id="e-note" maxlength="280" value="${example ? 'Double the sample count to measure more calls in each preview.' : ''}" placeholder="Describe what you tested"></label>
      <p class="tiny">The proposed patch keeps the project’s name, owner and ID. The test uses the new release version.</p>
      <div class="row wrap">${needsQnx(candidate) ? '' : btn('community-run','Test & prepare','play','blue')}
      ${btn('community-native','Export QNX bundle','download')}${btn('community-attach','Attach report','fileup')}</div>`);
  }
  function review(entry, sender = false) {
    reviewing = entry;
    const {change, key, current, passed, latest} = entry;
    const {base, candidate, report} = change;
    const host = report.target === 'host';
    modal(sender ? 'Change ready for review' : 'Review change', `<p>${h(base.name)} · v${base.version} → v${candidate.version}</p>
      <h3>${h(change.summary)}</h3><p>${h(change.contributor)} · Self-reported contributor</p>${diff(change)}
      <div class="row wrap">${badge(passed ? 'Checks passed' : 'Checks failed',passed)} ${h(target(report))} · ${short(report.digest)}</div>
      ${measurements(report)}
      <p class="tiny">${!current ? 'This change is stale. The latest version is v'+latest+'.' : !passed ? 'Resolve the failed checks before acceptance.' :
      sender ? 'Send this JSON to the maintainer or add it to proposals/ in a Git pull request.' :
      host ? 'Acceptance reruns the checks here, then writes the new release and review to this checkout. No automatic push.' :
      'The report matches the bundle. QNX execution and identity are self-reported. Acceptance writes the release and review locally.'}</p>
      <div class="row wrap">${btn('community-download','Download change','download',sender ? 'blue' : '')}
        ${!sender && current && passed ? btn('community-accept',host ? 'Rerun & accept locally' : 'Accept locally','check','blue') : ''}
        ${sender ? btn('community-preview','Preview as maintainer','arrow') : ''}</div>
      <p class="tiny">Change ${short(key)}</p>`);
  }
  async function prepare(report) {
    const contributor = $('#e-name').value, summary = $('#e-note').value;
    const selected = editing;
    const entry = await request('changes/prepare',{base:selected.base,candidate:selected.candidate,contributor,summary,report});
    if (!selected.example) put('contributor',contributor);
    await refresh();
    if (selected === editing && dlg.open && $('#e-name')) review(entry,true);
  }
  async function act(el) {
    const key = el.dataset.key;
    switch (el.dataset.act) {
      case 'community-report': return jsonFile('workflow-report.json',visibleProof[Number(el.dataset.index)].report);
      case 'community-receipt': return jsonFile('review.json',verified.changes.find(x=>x.key===key));
      case 'community-import': return chooseFile('.json',async ([file])=>review(await request('changes/inspect',{change:await readJSON(file)})));
      case 'community-example': {
        const base = state().catalog.recipes.find(r=>r.id==='posix-baseline');
        if (!base || base.samples > 2500 || needsQnx(base)) throw Error('Open a portable workflow and change the samples to try a review.');
        return propose(base,{...base,samples:base.samples*2},true);
      }
      case 'community-run': return prepare();
      case 'community-attach': return chooseFile('.json',async ([file])=>prepare(await readJSON(file)));
      case 'community-native': return bundleView(editing.candidate);
      case 'community-open': return review(verified.pending.find(x=>x.key===key));
      case 'community-preview': return review(reviewing);
      case 'community-download': return jsonFile(reviewing.key+'.json',reviewing.change);
      case 'community-accept': {
        const {change} = await request('changes/accept',{change:reviewing.change});
        await refresh();
        dlg.close();
        go(route(change.candidate).slice(1));
        notify('Release and review saved to this checkout.');
        break;
      }
    }
  }
  async function address() {
    document.title = 'PCA9685 parser · QNX Hub';
    main.innerHTML = '<p role="status">Checking recorded results…</p>';
    const data = await request('address');
    if (location.hash !== '#address') return;
    const {cases, values, counts, head, scores, lost, repaired} = data;
    main.innerHTML = `<section class="exchange">${trail('Public source review')}
      <div class="e-head"><div><h1>When 065 becomes 53</h1>
        <p>A change to the QNX PCA9685 sample adds hexadecimal input. It also reads a leading zero as octal. Should a padded address keep its decimal value?</p>
        <div class="e-by"><a href="https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/11" target="_blank" rel="noreferrer">QNX samples · PR #11 ↗</a>${short(head)}</div>
      </div><button id="c-download" class="blue">${I('download',16)} Download C test</button></div>
      <div class="e-grid"><div><section class="e-box">
        <h2>Compare an input</h2>
        <div class="row wrap e-picks">${[65,193,321,324,392,402].map(i=>`<button data-case="${i}">${h(cases[i][1])}</button>`).join('')}</div>
        <label class="field">All recorded inputs<select id="e-input">
          ${cases.map(([flag,text],i)=>`<option value="${i}">${flag} ${h(text)}</option>`).join('')}</select></label>
        <div role="status" id="e-compare"></div></section>
        <section class="e-box"><h2>Compatibility across ${cases.length} inputs</h2>
        <p>The proposal fixes ${repaired} cases and breaks ${lost} that previously matched Hub’s decimal rule. The maintainer decides the input contract.</p>
        ${scores.map((score,i)=>`<div class="e-score"><b>${['Original','PR #11','Hub fix'][i]}</b><progress max="${cases.length}" value="${score}"></progress><span>${score} / ${cases.length}</span></div>`).join('')}
        </section></div>
      <aside><section class="e-box"><h2>Target evidence</h2>
        ${counts.map((n,i)=>`<div class="e-item">Boot ${i+1} ${badge(n.toLocaleString('en-US')+' matches',true)}</div>`).join('')}
        <p>QNX 8.0.0 · x86_64 QEMU</p><p class="e-note">Three parser versions. The guest recordings match the host on every input. A test double intercepted driver initialization. No hardware was connected.</p>
      </section><section class="e-box"><h2>Keep the regression</h2><p>Run the downloaded C test with six examples or use <code>--full</code> for all 408. Link your own parser using <code>HUB_EXTERNAL</code>.</p>
      <a href="/patch.html">Review driver error handling →</a></section></aside></div></section>`;
    const select = $('#e-input');
    const draw = index => {
      select.value = String(index);
      const [flag,text,expected] = cases[index];
      const format = n => n === null ? 'Reject' : n;
      main.querySelectorAll('[data-case]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.case===select.value));
      $('#e-compare').innerHTML = `<div class="e-targets">${values.map((row,i)=>
        `<div>${['Original','PR #11','Hub fix'][i]}<strong class="e-value">${format(row[index])}</strong>
        ${badge(row[index]===expected?'Matches':'Differs',row[index]===expected)}</div>`).join('')}</div>
        <p>For <code>${flag} ${h(text)}</code>, Hub expects <b>${format(expected)}</b>. Only the 0x prefix selects hexadecimal. Partial conversions must fail.</p>`;
    };
    select.onchange = () => draw(Number(select.value));
    main.querySelectorAll('[data-case]').forEach(b=>b.onclick=()=>draw(Number(b.dataset.case)));
    $('#c-download').onclick = () => download('hub_check.c',new Blob([data.check],{type:'text/plain'}));
    draw(321);
  }
  return { address, load, pitch, release, profile, changes, propose, act, route, owner, boots };
}

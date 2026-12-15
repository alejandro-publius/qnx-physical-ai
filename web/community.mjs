// Public data comes from this checkout. Local previews are shown only to this user.
export function community({ main, dlg, modal, h, I, btn, ns, stepList, request, refresh, jsonFile, download,
  chooseFile, readJSON, notify, go, getLocal, put, state, bundleView, forkWithLimit }) {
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
  const warning = () => issue ? `<div class="alert" role="alert">Couldn’t load community data. ${h(issue)}</div>` : '';
  const match = (report, r) => report.recipeId === r.id && report.version === r.version;
  const boots = r => verified.entries.filter(e => match(e.report, r));
  // Only the campaign has serial captures. Keep private and contributor reports separate.
  function bootPair(r) {
    const pair = boots(r).sort((a,b) => a.boot - b.boot);
    if (pair.length === 2 && pair.every(({boot,capture,report},i) =>
      boot === i+1 && /^[a-f0-9]{64}$/.test(capture) && report.target === 'x86_64') &&
      pair[0].capture !== pair[1].capture && pair[0].report.digest === pair[1].report.digest) return pair;
  }
  const compareButton = (r,kind = '') =>
    btn('community-compare','Compare QNX runs','activity',kind,props(r) + ' aria-haspopup="dialog"');
  const records = r => verified.changes.filter(e => match(e.change.report, r));
  const trail = label => `<div class="e-trail"><a href="#registry">Marketplace</a> <span>/</span> ${h(label)}</div>`;
  const missing = (item = 'Release') => { main.innerHTML = `<div class="empty"><h1>${item} unavailable</h1>
    <p>Hub couldn’t find this ${item.toLowerCase()} in your checkout.</p><a href="#registry">Browse Marketplace</a></div>`; };
  function measurements(report) {
    return `<div class="e-metrics"><table aria-label="Probe timings for v${report.version} on ${h(target(report))}">
      <thead><tr><th scope="col">Probe</th><th scope="col">Median</th><th scope="col">p99</th><th scope="col">Peak</th></tr></thead>
      <tbody>${report.results.map(row =>
        `<tr><th scope="row">${h(row.id)}${row.passed ? '' : ' · Failed'}</th><td>${ns(row.p50_ns)}</td><td>${ns(row.p99_ns)}</td><td>${ns(row.max_ns)}</td></tr>`).join('')}</tbody>
    </table></div>`;
  }
  const short = hash => `<code title="${hash}">${hash.slice(0,12)}</code>`;
  function proof({report, boot, capture, origin}, index) {
    const source = boot ? 'QEMU boot ' + boot : origin;
    return `<section class="e-record">
      <div class="row spread wrap"><h3>${h(source)}</h3><span class="${report.passed ? 'good' : 'bad'}">${report.passed ? 'Passed' : 'Failed'}</span></div>
      <div class="e-note">${h(target(report))} · <time datetime="${report.createdAt}">${report.createdAt.slice(0,10)}</time></div>
      ${measurements(report)}
      <div class="e-proof"><span>Bundle ${short(report.digest)}</span>${capture ? '<span>Capture ' + short(capture) + '</span>' : ''}
       ${btn('community-report','Download report','download','plain',`data-index="${index}" aria-label="Download report for ${h(source)}"`)}</div>
      </section>`;
  }
  let visibleProof = [];
  function evidence(r, original) {
    const pinned = boots(r);
    visibleProof = [...pinned];
    if (original) {
      visibleProof.push({report:original.change.report, origin:'Contributor'});
      if (original.repeat) visibleProof.push({report:original.repeat, origin:'Maintainer'});
    }
    const status = (arch, label) => {
      const rows = visibleProof.filter(p => p.report.target === arch);
      const failed = rows.filter(p => !p.report.passed).length;
      const result = !rows.length ? 'No shared runs' : failed ? `<span class="bad">${failed} failed</span>` :
        `<span class="good">${I('check',15)} ${rows.length} passed</span>`;
      return `<div><dt>${label}</dt><dd>${result}</dd></div>`;
    };
    return `<section class="e-evidence">
      <div class="row spread wrap"><h2>Checks by target</h2><code>v${r.version}</code></div>
      ${issue ? warning() : `<dl>${status('x86_64','QNX 8 · x86_64')}${status('aarch64le','QNX 8 · aarch64le')}
        ${needsQnx(r) ? '' : status('host','Host')}</dl>
      ${pinned.length ? '<p>Hub matched the QEMU reports to the serial logs and bundle digest. QEMU timings reflect emulation and may differ on hardware.</p>' : ''}
      ${bootPair(r) ? compareButton(r,'plain') : ''}
      ${original ? `<p>${original.repeat ? 'The maintainer repeated the checks on a host. Neither report covers QNX.' :
        'The report matches the bundle. The contributor reported the QNX run and target. Hub can’t verify either.'}</p>` : ''}
      ${visibleProof.length ? `<details class="e-reports"><summary>View ${visibleProof.length} report${visibleProof.length === 1 ? '' : 's'}</summary>
        ${visibleProof.map(proof).join('')}</details>` : '<p>Only shared runs appear here. Building a bundle alone doesn’t run the checks.</p>'}`}
      <a id="e-runs" href="#runs" ${props(r)} hidden></a>
    </section>`;
  }
  function updateRuns() {
    const link = $('#e-runs');
    if (!link) return;
    const {id, version} = link.dataset;
    const {catalog, runs} = state();
    const r = catalog.versions[id]?.find(v => v.version === version);
    if (!r) return;
    const count = runs.filter(e => match(e.report, r) && JSON.stringify(e.recipe) === JSON.stringify(r)).length;
    link.hidden = !count;
    link.textContent = count ? `Workflow runs · ${count} private run${count === 1 ? '' : 's'}` : '';
  }
  function updateSave(el) {
    const saved = state().saved.has(el.dataset.id);
    el.setAttribute('aria-pressed', String(saved));
    el.innerHTML = I('save',16,saved) + (saved ? 'Saved' : 'Save');
  }
  function release(id, version) {
    const {catalog} = state();
    const versions = Object.hasOwn(catalog.versions, id) && catalog.versions[id];
    const r = versions && (version === undefined ? versions[0] : versions.find(v => v.version === version));
    if (!r) return missing();
    document.title = r.name + ' v' + r.version + ' · QNX Hub';
    const original = records(r)[0];
    const related = verified.changes.filter(e => ref(e.change.base) === ref(r));
    const pending = verified.pending.filter(e => ref(e.change.base) === ref(r));
    const reviews = catalog.reviews.filter(x => x.workflow === ref(r)).length;
    const native = needsQnx(r);
    const latest = versions[0].version === r.version;
    const changingVersion = document.activeElement?.id === 'e-version';
    const picker = versions.length === 1 ? `<code>v${r.version}</code>` :
      `<select id="e-version" aria-label="Release version">${versions.map((v,i) =>
        `<option value="${v.version}" ${v.version === r.version ? 'selected' : ''}>v${v.version}${i ? '' : ' · Latest'}</option>`).join('')}</select>`;
    main.innerHTML = `<section class="exchange e-release">${trail(r.category)}
      <div class="e-head">
        <div><div class="row wrap"><h1>${h(r.name)}</h1>${picker}</div>
          <p>${h(r.description)}</p>
          <div class="e-by">${owner(r.author)} · ${native ? 'Requires QNX 8' : 'Host or QNX 8'} ·
            ${btn('details',reviews ? reviews + (reviews === 1 ? ' review' : ' reviews') : 'Write a review','star','plain',props(r) + ' data-reviews')}</div>
        </div>
        <div class="e-actions row wrap">
          ${btn('save','Save','save','',props(r) + ` aria-label="Save ${h(r.name)}"`)}
          ${btn('fork','Fork','branch','',props(r))}
          ${native ? btn('install','Install workflow','download','blue',props(r)) :
            btn('run','Run on host','play','blue',props(r))}
        </div>
      </div>
      <div class="e-grid"><div>
        ${original ? `<section class="e-box e-accepted"><div class="kicker">Accepted change</div><h2>${h(original.change.summary)}</h2>
          <p>${owner(original.change.contributor)} · Based on ${project(original.change.base)}</p>
          ${diff(original.change)}${btn('community-receipt','Download review','download','plain','data-key="'+original.key+'"')}</section>` : ''}
        <section class="e-box e-workflow">
          <div class="row spread wrap"><h2>Workflow</h2><span>${r.samples} samples per probe</span></div>
          <div class="e-probes">${stepList(r, true)}</div>
          <div class="row wrap e-assets"><code>${h(r.id)}</code>
            ${native ? '' : btn('install','Install workflow','download','plain',props(r))}
            ${btn('json','Workflow file','file','plain',props(r))}</div>
        </section>
      </div><aside>
        ${evidence(r, original)}
        <section><h2>Contribute</h2>
          ${latest ? '<p>Fork this release and edit the workflow. Select <b>Propose changes</b> to test the new version.</p>' :
            `<p>To propose changes, fork the <a href="${route(versions[0])}">latest release (v${versions[0].version})</a>.</p>`}
          ${related.map(x => `<p>Updated in ${project(x.change.candidate)}</p>`).join('')}
          ${pending.map(x => `<div class="e-item"><span>${h(x.change.summary)}</span>${btn('community-open','Review changes','','plain','data-key="'+x.key+'"')}</div>`).join('')}
          <a href="#changes">View all proposed changes</a>
        </section>
        ${r.id === 'mailbox-pair' ? `<section><h2>Related examples</h2>
          <p><a href="/release.html#ipc">Compare IPC timings</a> from the QNX guest recordings for v1.0.0.</p>
          <p><a href="/release.html">Replay a station sign failure</a> and export a three-message regression test.</p></section>` : ''}
      </aside></div></section>`;
    const select = $('#e-version');
    if (select) select.onchange = e => go('workflow/' + id + '/' + e.target.value);
    // A version change stays on this project. Keep keyboard focus on the picker after routing.
    if (changingVersion && select) queueMicrotask(() => select.focus({preventScroll:true}));
    updateSave(main.querySelector('[data-act="save"]'));
    updateRuns();
  }
  function profile(name) {
    const versions = Object.values(state().catalog.versions).flat().filter(r => r.author === name);
    const contributions = verified.changes.filter(x => x.change.contributor === name);
    if (!versions.length && !contributions.length) return missing('Contributor');
    document.title = name + ' · QNX Hub';
    main.innerHTML = `<section class="exchange">${trail('Contributors')}${warning()}<div class="e-head">
      <div><h1>${h(name)}</h1><p>Hub groups contributions by name in this checkout. Anyone can use this name.</p></div></div>
      <div class="e-grid"><section class="e-box"><h2>Published releases</h2>${versions.map(r =>
        `<div class="e-item">${project(r)}${badge(r.category)}</div>`).join('') || '<p>No releases under this name.</p>'}</section>
      <section class="e-box"><h2>Accepted changes</h2>${contributions.map(c =>
        `<p>${project(c.change.candidate)}<br>${h(c.change.summary)}</p>`).join('') || '<p>No accepted changes under this name.</p>'}</section></div></section>`;
  }
  function diff({base, candidate}) {
    const fields = [['description','Description'],['category','Category'],['steps','Probe order'],['samples','Samples per probe'],['budgetNs','p99 limits']];
    const describe = (r,k) => k === 'steps' ? r.steps.join(' → ') : k === 'budgetNs'
      ? Object.entries(r.budgetNs).map(([id,n]) => id+' ≤ '+ns(n)).join(', ') || 'No limits' : String(r[k]);
    return `<div class="e-diff">${fields.filter(([k]) => describe(base,k) !== describe(candidate,k)).map(([k,label]) =>
      `<div><b>${label}</b><del>${h(describe(base,k))}</del><ins>${h(describe(candidate,k))}</ins></div>`).join('')}</div>`;
  }
  const maxLimit = 10_000_000_000;
  const validLimit = n => Number.isInteger(n) && n >= 1 && n <= maxLimit;
  async function compareRuns({id, version}) {
    const {versions, steps} = state().catalog;
    const releases = versions[id];
    const index = releases?.findIndex(r => r.version === version);
    const r = releases?.[index], pair = r && bootPair(r);
    if (!pair) throw Error('This release needs two matching QEMU recordings.');
    const base = releases[index+1], latest = releases[0];
    modal('Compare QNX runs','<p id="e-check-recordings" role="status">Checking recorded reports…</p>',true);
    const pending = $('#e-check-recordings');
    // The same comparison checks each report against the exact release bundle online and offline.
    const [before,after] = pair.map(({report}) => ({recipe:r,report}));
    let rows;
    try {
      rows = await request('compare',{before,after});
    } catch (error) {
      if (!dlg.open || pending !== $('#e-check-recordings')) return;
      pending.remove();
      throw error;
    }
    if (!dlg.open || pending !== $('#e-check-recordings')) return;
    modal('Compare QNX runs',`<div id="e-compare-runs">
      <h3>${h(r.name)} <span>v${r.version}</span></h3>
      <p class="e-note">QNX 8 · x86_64 · QEMU · ${r.samples} samples per probe</p>
      <div class="e-metrics"><table aria-label="Recorded p99 times for ${h(r.name)} v${r.version}">
        <thead><tr><th scope="col">Probe</th><th scope="col">Release limit</th>
          ${pair.map(e=>`<th scope="col">Boot ${e.boot} p99</th>`).join('')}</tr></thead>
        <tbody>${rows.map(row=>`<tr><th scope="row">${h(steps[row.id].name)}</th>
          <td>${r.budgetNs[row.id] ? ns(r.budgetNs[row.id]) : 'None'}</td><td>${ns(row.beforeNs)}</td><td>${ns(row.afterNs)}</td></tr>`).join('')}</tbody>
      </table></div>
      <div class="e-proof"><span>Bundle ${short(before.report.digest)}</span>
        ${pair.map(e=>`<span>Boot ${e.boot} capture ${short(e.capture)}</span>`).join('')}</div>
      ${base ? `<details><summary>Changes from v${base.version} to v${r.version}</summary>
        ${diff({base,candidate:r})}</details>
        ${boots(base).length ? '' : `<p class="e-note">There are no QEMU recordings for v${base.version} in this checkout.</p>`}` : ''}
      <h3>Try a p99 limit</h3>
      <p class="e-note" id="e-limit-help">At least 99% of samples must finish at or below the limit. This comparison uses the recorded times.</p>
      <div class="row wrap e-trial">
        ${rows.length > 1 ? `<label class="field">Probe<select id="e-probe">${rows.map(row=>
          `<option value="${row.id}">${h(steps[row.id].name)}</option>`).join('')}</select></label>` : ''}
        <label class="field">Limit (ns)<input id="e-limit" type="number" required min="1" max="${maxLimit}" step="1" aria-describedby="e-limit-help"></label>
        <div class="row wrap" id="e-presets" role="group" aria-label="Example limits"></div>
      </div>
      <p id="e-verdict" role="status" aria-atomic="true"></p>
      <details class="e-command"><summary>Reproduce in a checkout</summary>
        <pre id="e-replay-command"></pre>
        <p class="e-note">This checks saved QEMU measurements. It doesn’t run the workflow or change its reports.</p>
      </details>
      <div class="row wrap e-fork-limit">
        ${btn('community-fork-limit','Fork with this limit','branch','blue',props(r))}
        <p class="e-note">Fork v${latest.version} and run it on your target before proposing changes.</p>
      </div></div>`,true);
    const select = $('#e-probe'), input = $('#e-limit'), presets = $('#e-presets');
    const fork = dlg.querySelector('[data-act="community-fork-limit"]');
    const selected = () => rows[select?.selectedIndex ?? 0];
    function update() {
      const {id,beforeNs,afterNs} = selected();
      const limit = input.valueAsNumber;
      const valid = validLimit(limit);
      input.setAttribute('aria-invalid',String(!valid));
      fork.disabled = !valid || !latest.steps.includes(id);
      for (const button of presets.children)
        button.setAttribute('aria-pressed',String(Number(button.dataset.trial) === limit));
      const command = $('#e-replay-command');
      command.parentElement.hidden = !valid;
      command.textContent = valid ? ['node hub.mjs replay-limit',ref(r),id,limit].join(' ') : '';
      const count = [beforeNs,afterNs].filter(n=>n <= limit).length;
      $('#e-verdict').textContent = !valid ? 'Enter a whole number from 1 to 10,000,000,000 ns.' :
        `${count}/2 boots would meet the ${ns(limit)} limit for ${steps[id].name.toLowerCase()}.` +
        (beforeNs === afterNs ? ` Both recorded a p99 of ${ns(beforeNs)}.` : '') +
        (latest.steps.includes(id) ? '' : ' The latest release no longer includes this probe.');
    }
    function chooseProbe() {
      const {beforeNs,afterNs} = selected();
      const high = Math.max(beforeNs,afterNs);
      const low = beforeNs === afterNs ? high-1 : Math.min(beforeNs,afterNs);
      const limits = [...new Set([low,high].map(n=>Math.min(maxLimit,Math.max(1,n))))];
      presets.innerHTML = limits.map(n=>`<button type="button" data-trial="${n}">${ns(n)}</button>`).join('');
      for (const button of presets.children)
        button.onclick = () => { input.value = button.dataset.trial; update(); };
      input.value = limits[0];
      update();
    }
    if (select) select.onchange = chooseProbe;
    input.oninput = update;
    chooseProbe();
    const title = $('#modal-title');
    title.tabIndex = -1;
    title.focus({preventScroll:true});
  }
  function exampleBase() {
    const r = state().catalog.recipes.find(r => r.id === 'posix-baseline');
    if (r && r.samples <= 2500 && !needsQnx(r)) return r;
  }
  function changes() {
    const {pending, changes} = verified;
    const clock = state().catalog.versions['clock-check']?.find(bootPair);
    main.innerHTML = `<section class="exchange e-changes">${trail('Contributions')}
      <div class="e-head"><div><h1>Proposed changes</h1><p>Compare each proposal with the original release and review the checks for the new version.</p></div>
        ${btn('community-import','Open proposal','fileup','blue')}</div>
      <div class="e-grid"><div>${warning()}
        ${issue ? '' : `<section class="e-box">
          <h2>${pending.length ? 'Open proposals' : 'No open proposals'}</h2>
          ${pending.map(({key,current,passed,change}) => `<div class="e-item"><div><b>${h(change.summary)}</b>
            <p>${project(change.base)} → v${change.candidate.version} · ${h(change.contributor)}</p>
            <p>${h(target(change.report))}${change.report.target === 'host' ? '' : ' · Self-reported'} · ${!current ? 'Out of date' : passed ? 'Checks passed' : 'Checks failed'}</p></div>
            ${btn('community-open','Review changes','','',`data-key="${key}"`)}</div>`).join('') ||
            `<p>Open a contributor’s JSON file to review the proposed changes and test results.</p>
             ${exampleBase() ? btn('community-example','Try a local example','play','plain') : ''}`}
        </section>`}
        ${changes.length ? `<section class="e-box"><h2>Accepted changes</h2>${changes.map(({change}) =>
          `<div class="e-item"><div>${project(change.candidate)}
            <p>${h(change.summary)} · ${owner(change.contributor)}</p>
            <p>${h(target(change.report))} · ${change.report.target === 'host' ? 'Checks passed on the maintainer’s host' : 'Self-reported QNX run'}</p></div></div>`).join('')}</section>` : ''}
        ${clock ? `<section class="e-box e-item"><div><h2>${project(clock)}</h2>
          <p>Try a p99 limit against two recorded QEMU boots.</p></div>${compareButton(clock)}</section>` : ''}
      </div>
      <aside><h2>Propose changes</h2><ol>
        <li>Find a workflow in <a href="#registry">Marketplace</a> and fork the latest release.</li>
        <li>Change the probes, sample count, or p99 limits.</li>
        <li>Select <b>Propose changes</b>. Run the checks on your host or attach a report for the new version.</li>
        <li>Download the proposal and send the JSON file to a maintainer.</li>
      </ol></aside></div></section>`;
  }
  // Keep unsent text in this page only. Each fork has its own draft object,
  // while reopening the example creates a new copy of the same release.
  const forkFields = new WeakMap();
  let exampleFields;
  function proposalFields(base, draft, example) {
    if (example) {
      if (exampleFields?.release !== ref(base)) exampleFields = {release:ref(base)};
      return exampleFields;
    }
    if (!forkFields.has(draft)) forkFields.set(draft, {});
    return forkFields.get(draft);
  }
  function propose(base, draft, example = false) {
    const version = base.version.split('.').map(Number);
    version[2]++;
    const candidate = {...draft, id:base.id, name:base.name, author:base.author, version:version.join('.')};
    const native = needsQnx(candidate);
    const contributor = example ? 'Local example' : draft.author === 'Local author' ? getLocal('contributor','') : draft.author;
    const summary = example ? 'Double the sample count to measure more calls per run.' : '';
    const previous = proposalFields(base, draft, example);
    const returnTo = example ? 'Try a local example' : 'Propose changes';
    editing = {base, candidate, example, fields:previous, returnTo};
    const runner = `<p class="tiny">Run v${candidate.version} on your target. Reopen <b>${returnTo}</b> and attach the JSON report for that version, target, and bundle.</p>
      <div class="row wrap">${btn('community-native','Install workflow','download',native ? 'blue' : '')}
        ${btn('community-attach','Attach report','fileup')}</div>`;
    modal('Propose changes', `<p>${h(base.name)} · v${base.version} → v${candidate.version} · ${h(base.author)}</p>
      ${example ? '<p class="e-note">This example runs checks on your host. Hub keeps the results local.</p>' : ''}
      ${diff(editing)}
      <label class="field">Contributor name<input id="e-name" maxlength="64" value="${h(previous?.contributor ?? contributor)}" placeholder="Your name or handle"></label>
      <label class="field">Change summary<input id="e-note" maxlength="280" value="${h(previous?.summary ?? summary)}" placeholder="What changed and why?"></label>
      <p class="tiny">You’ll test v${candidate.version}. The workflow keeps its name, owner, and ID.</p>
      ${native ? runner : `${btn('community-run','Run on host','play','blue')}
        <details ${previous?.runner ? 'open' : ''}><summary>Use a report from another run</summary>${runner}</details>`}`);
    $('#e-name').oninput = e => { previous.contributor = e.target.value; };
    $('#e-note').oninput = e => { previous.summary = e.target.value; };
    $('#e-name').focus({preventScroll:true});
  }
  function review(entry, sender = false) {
    reviewing = entry;
    const {change, key, current, passed, latest} = entry;
    const {base, candidate, report} = change;
    const host = report.target === 'host';
    const ready = passed && current;
    modal(sender && ready ? 'Changes ready for review' : 'Review changes', `<p>${h(base.name)} · v${base.version} → v${candidate.version}</p>
      <h3>${h(change.summary)}</h3><p>${h(change.contributor)} · Unverified contributor name</p>${diff(change)}
      <div class="row wrap">${badge(passed ? 'Checks passed' : 'Checks failed',passed)} ${h(target(report))} · ${short(report.digest)}</div>
      ${measurements(report)}
      ${host ? '' : '<p class="tiny">The report matches the bundle. The contributor reported the QNX run and target. Hub can’t verify either.</p>'}
      <p class="tiny">${!current ? 'This proposal is out of date. Fork v'+latest+' and test your changes again.' : !passed ? 'Fix the failing checks and test the new version again.' :
      sender ? 'Download the proposal and send the JSON file to a maintainer.' :
      host ? 'Hub reruns the checks on this host. If they pass, it saves the release and review in this checkout.' :
      'Hub saves the release and review in this checkout without rerunning the QNX checks.'}</p>
      <div class="row wrap">${btn('community-download','Download proposal','download',sender && ready ? 'blue' : '')}
        ${!sender && ready ? btn('community-accept','Accept changes locally','check','blue') : ''}
        ${sender ? btn('community-preview','Preview as maintainer') : ''}</div>
      <p class="tiny">Proposal ID ${short(key)}</p>`);
    const title = dlg.querySelector('#modal-title');
    title.tabIndex = -1;
    title.focus({preventScroll:true});
  }
  async function prepare(report) {
    const contributor = $('#e-name').value, summary = $('#e-note').value;
    const selected = editing;
    const entry = await request('changes/prepare',{base:selected.base,candidate:selected.candidate,contributor,summary,report});
    if (!selected.example) put('contributor',contributor);
    await refresh();
    if (selected === editing && dlg.open && $('#e-name')) review(entry,true);
  }
  function installProposal(target) {
    Object.assign(editing.fields, {contributor:$('#e-name').value, summary:$('#e-note').value, runner:true});
    return bundleView(editing.candidate, target, editing.returnTo);
  }
  async function act(el) {
    const key = el.dataset.key;
    // Match the proposal validator before asking someone to run a kit on another machine.
    if (['community-run', 'community-native', 'community-attach'].includes(el.dataset.act)) {
      const {base, candidate} = editing;
      if (base.samples === candidate.samples && base.steps.length === candidate.steps.length &&
          base.steps.every((id, i) => id === candidate.steps[i] && base.budgetNs[id] === candidate.budgetNs[id]))
        throw Error('Change the probes, sample count or timing limits before proposing a release.');
    }
    switch (el.dataset.act) {
      case 'community-compare': return compareRuns(el.dataset);
      case 'community-fork-limit': {
        const releases = state().catalog.versions[el.dataset.id];
        const current = releases[0];
        const probe = $('#e-probe')?.value ?? releases.find(r=>r.version===el.dataset.version).steps[0];
        const limit = $('#e-limit').valueAsNumber;
        if (validLimit(limit) && current.steps.includes(probe)) return forkWithLimit(current,probe,limit);
        break;
      }
      case 'community-report': return jsonFile('workflow-report.json',visibleProof[Number(el.dataset.index)].report);
      case 'community-receipt': return jsonFile('review.json',verified.changes.find(x=>x.key===key));
      case 'community-import': return chooseFile('.json',async ([file])=>review(await request('changes/inspect',{change:await readJSON(file)})));
      case 'community-example': {
        const base = exampleBase();
        if (!base) throw Error('This example is unavailable. To try a review, fork a host workflow and change the sample count.');
        return propose(base,{...base,samples:base.samples*2},true);
      }
      case 'community-run': return prepare();
      case 'community-attach': return chooseFile('.json',async ([file])=>prepare(await readJSON(file)));
      case 'community-native': return installProposal('x86_64');
      case 'community-open': return review(verified.pending.find(x=>x.key===key));
      case 'community-preview': return review(reviewing);
      case 'community-download': return jsonFile(reviewing.key+'.json',reviewing.change);
      case 'community-accept': {
        const {change} = await request('changes/accept',{change:reviewing.change});
        await refresh();
        dlg.close();
        go(route(change.candidate).slice(1));
        notify('Saved the release and review in this checkout.');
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
      <div class="e-head"><div><h1>Why the parser reads 065 as 53</h1>
        <p>The proposed QNX PCA9685 parser accepts hexadecimal addresses. It reads 065 as octal, which gives 53 in decimal. Should a leading zero change the address?</p>
        <div class="e-by"><a href="https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/11" target="_blank" rel="noreferrer">QNX samples on GitHub · Pull request #11</a>${short(head)}</div>
      </div><button id="c-download" class="blue">${I('download',16)} Download C test</button></div>
      <div class="e-grid"><div><section class="e-box">
        <h2>Compare parser results</h2>
        <div class="row wrap e-picks">${[65,193,321,324,392,402].map(i=>`<button data-case="${i}">${h(cases[i][1])}</button>`).join('')}</div>
        <label class="field">Recorded input<select id="e-input">
          ${cases.map(([flag,text],i)=>`<option value="${i}">${flag} ${h(text)}</option>`).join('')}</select></label>
        <div role="status" id="e-compare"></div></section>
        <section class="e-box"><h2>Compatibility across ${cases.length} inputs</h2>
        <p>Under Hub’s input rules, the proposal fixes ${repaired} cases and breaks ${lost} that previously passed. The maintainer decides which formats to support.</p>
        ${scores.map((score,i)=>`<div class="e-score"><b>${['Original','Proposal','Hub fix'][i]}</b><progress max="${cases.length}" value="${score}"></progress><span>${score} / ${cases.length}</span></div>`).join('')}
        </section></div>
      <aside><section class="e-box"><h2>Checks by target</h2>
        ${counts.map((n,i)=>`<div class="e-item">Boot ${i+1} ${badge(n.toLocaleString('en-US')+' matches',true)}</div>`).join('')}
        <p>QNX 8.0.0 · x86_64 QEMU</p><p class="e-note">For each parser, the QNX guest matched the host on every input. A test double handled driver initialization. The test used no physical device.</p>
      </section><section class="e-box"><h2>Test your parser</h2><p>The C test checks six inputs by default. Use <code>--full</code> to check all ${cases.length}. To link your own parser, compile with <code>-DHUB_EXTERNAL</code>.</p>
      <a href="/patch.html">Review driver error handling</a></section></aside></div></section>`;
    const select = $('#e-input');
    const draw = index => {
      select.value = String(index);
      const [flag,text,expected] = cases[index];
      const format = n => n === null ? 'Reject' : n;
      main.querySelectorAll('[data-case]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.case===select.value));
      $('#e-compare').innerHTML = `<div class="e-targets">${values.map((row,i)=>
        `<div>${['Original','Proposal','Hub fix'][i]}<strong class="e-value">${format(row[index])}</strong>
        ${badge(row[index]===expected?'Matches':'Differs',row[index]===expected)}</div>`).join('')}</div>
        <p>Hub expects <b>${format(expected)}</b> for <code>${flag} ${h(text)}</code>. Use <code>0x</code> or <code>0X</code> for hexadecimal. Reject the input if any characters remain after the number.</p>`;
    };
    select.onchange = () => draw(Number(select.value));
    main.querySelectorAll('[data-case]').forEach(b=>b.onclick=()=>draw(Number(b.dataset.case)));
    $('#c-download').onclick = () => download('hub_check.c',new Blob([data.check],{type:'text/plain'}));
    draw(321);
  }
  return { address, load, release, updateSave, updateRuns, profile, changes, propose, act, route, owner, boots };
}

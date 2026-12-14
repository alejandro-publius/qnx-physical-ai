// Bundled with receiver-model.mjs in the live and standalone views.
(() => {
  const $ = id => document.getElementById(id);
  const {suite,results,stationResults,labels,archive} = JSON.parse($('record').textContent);
  const runs = results.map(result => evaluate(suite,result));
  const original = runs.length;
  runs.push(...stationResults.map(result=>evaluate(suite,result)));
  labels.push(['Station · Original','A delayed message from an older generation can overwrite the current platform.'],
    ['Station · Fixed','The corrected station keeps the newest generation and sequence across every update.']);
  const seeded = runs.slice(1,-1);
  const plan = reduce(suite,seeded);
  const caught = test => seeded.filter(test).length;
  const metric = (name,n,description) => `<div><span>${name}</span>
    <b>${n}<em> / ${seeded.length}</em></b>
    <div class="meter" aria-hidden="true">${seeded.map((_,i)=>`<i class="${i<n?'hit':''}"></i>`).join('')}</div>
    <small>${description}</small></div>`;
  $('band').innerHTML =
    metric('Original replay',caught(r=>r.original),'255 ordered cases') +
    metric('Expanded suite',caught(r=>r.failures.length),'2,139 cases · 6,508 replies') +
    metric('Smallest regression',caught(r=>r.failures.some(f=>plan.ids.includes(f.index))),
      `${plan.ids.length} cases · ${plan.size} messages`);
  $('coverage').textContent = `Cases ${plan.ids.map(i=>(i+1).toLocaleString('en-US')).join(' and ')} catch the station bug and all six injected faults in just ${plan.size} messages. The full kit tests a wider range of inputs.`;
  $('digest').textContent = suite.id;
  function download(name,content,type='text/plain') {
    const a = document.createElement('a');
    a.download = name;
    a.href = URL.createObjectURL(new Blob([content],{type}));
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  }
  $('download').onclick = () => download('receiver-kit.zip',Uint8Array.from(atob(archive),c=>c.charCodeAt(0)),'application/zip');
  $('save').onclick = () => download('regression.c',guardSource(suite,plan.ids));
  const rows = (events,answers) => events.map(([generation,sequence,incoming,expected],i) =>
    `<tr class="${expected!==answers[i]?'wrong':''}"><th scope="row">${i+1}</th><td>${generation}</td>
      <td>${sequence}</td><td>${incoming}</td><td>${expected}</td><td>${answers[i]}${expected!==answers[i]?'<span aria-label="wrong reply"> ✕</span>':''}</td></tr>`).join('');
  const val = n => `<span class="${n?'count':'zero'}">${n}</span>`;
  const external = labels.length;
  function buildList() {
    const order = [original,original+1,...results.slice(1).map((_,i)=>i+1),0];
    if (runs[external]) order.unshift(external);
    $('choices').innerHTML = order.map(i=>`<button data-index="${i}" aria-pressed="false"
      aria-label="${labels[i][0]}, ${runs[i].original} original failures and ${runs[i].extra} additional failures">
      <span>${labels[i][0]}</span>${val(runs[i].original)}${val(runs[i].extra)}</button>`).join('');
    for (const button of $('choices').children) button.onclick = () => select(Number(button.dataset.index));
  }
  function select(i,recovered=false) {
    const run = runs[i];
    const [name,description] = labels[i];
    for (const button of $('choices').children)
      button.setAttribute('aria-pressed',String(Number(button.dataset.index)===i));
    const f = recovered ? run.failures.find(f => f.answers.at(-1)===suite.cases[f.index].at(-1)[3]) : run.failures[0];
    const head = `<div class="heading"><h2>${name}</h2><span class="tag">${i===external?'Imported':'Host C'}</span></div>
      <p class="summary">${description}</p>`;
    if (!f) {
      $('detail').innerHTML = head + `<div class="passed"><strong>All 2,139 cases passed.</strong>
        <p>Every reply matched the expected display. This covers 6,508 checks, including intermediate values. Other inputs or timing conditions could still expose a fault.</p></div>`;
      return;
    }
    const events = suite.cases[f.index], expected = events[f.first][3], got = f.answers[f.first];
    const recoveredAtEnd = events.at(-1)[3] === f.answers.at(-1);
    $('detail').innerHTML = head + `<div class="switch">
      <button id="first" aria-pressed="${!recovered}">Shortest failure</button>
      ${run.hidden?`<button id="hidden" aria-pressed="${recovered}">Ends correctly (${run.hidden})</button>`:''}
      </div><div class="caption">Case ${f.index+1} &nbsp; · &nbsp; ${f.index<suite.original?'Original replay':'Generated sequence'}</div>
      <table aria-label="Receiver replies in message order"><thead><tr><th scope="col">#</th><th scope="col">Gen.</th><th scope="col">Seq.</th>
      <th scope="col">Input</th><th scope="col">Expected</th><th scope="col">Reply</th></tr></thead>
      <tbody>${rows(events,f.answers)}</tbody></table>
      <p class="explain"><strong>Message ${f.first+1} shows ${got} instead of ${expected}.</strong> ${recoveredAtEnd?'The last reply matches, so a final-value test would pass.':'The error is still visible in the last reply.'}</p>
      <div class="bottom"><span>${run.failures.length.toLocaleString('en-US')} of 2,139 cases failed</span>
      <button id="one">Download this case ↓</button></div>`;
    for (const id of ['first','hidden']) if ($(id)) $(id).onclick = () => {
      select(i,id==='hidden');
      $(id).focus({preventScroll:true});
    };
    $('one').onclick = () => download('case-'+(f.index+1)+'.c',guardSource(suite,[f.index]));
  }
  $('choose').onclick = () => $('file').click();
  $('file').onchange = async () => {
    const file = $('file').files[0];
    if (!file) return;
    $('file').value = '';
    try {
      if (file.size>32768) throw Error();
      const result = JSON.parse(await file.text());
      const run = evaluate(suite,result);
      runs[external] = run;
      // evaluate() admits only three literal target strings. Never interpolate filenames.
      labels[external] = ['Your receiver',`Reported target · ${result.target}. Checked locally against every expected reply.`];
      buildList();
      select(external);
      $('feedback').textContent = `${file.name} · ${run.failures.length} failing cases. Only the built-in examples count toward the totals above.`;
    } catch {
      $('feedback').textContent = 'Could not read this file. Choose a result.json from this kit, up to 32 KiB. The previous results are unchanged.';
    }
  };
  buildList();
  select(2);
})();

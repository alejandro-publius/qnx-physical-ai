// Reuse the same parsers as the Node check. Switching a rule only reveals
// recorded decisions. The sweep animation seeks through trial 1 by request.
const patchReview = (() => {
  const boots = data.sweeps.map(b => ({...b, ...PulseSweep.parse(b)}));
  const early = data.boots.slice(2).map(b => ({...b, ...Pairs.parse(b.raw, b.source, b.run)}));
  const shortRows = early[0].rows.filter(r => r.delay === 0);
  const rules = {8: '8-bit counter', 9: '9-bit counter', lease: 'Reserved tickets'};
  const schedules = ['No pause', 'Pause before receive', 'Pause after receive', 'Pause before and after'];
  const initial = {rule:'9', cpu:1, trial:1, gap:512};
  let pick = {...initial}, extended = false, frame = 0;
  const boot = () => boots[pick.cpu - 1];
  const trial = () => boot().trials[pick.trial - 1];
  const rows = () => !extended ? shortRows : pick.trial === 1 ? boot().rows : trial().errors;
  const current = () => rows().find(r => r.gap === pick.gap);
  const decision = r => extended ? r.decisions[pick.rule] : Pairs.score(r, pick.rule, null);
  const failed = d => d.stale || !d.valid;
  const each = (query, fn) => document.querySelectorAll(query).forEach(fn);
  const pressed = (el, on) => el.setAttribute('aria-pressed', String(on));

  function identity(r) {
    const stale = decision(r).stale, ticket = pick.rule === 'lease';
    const bits = Number(pick.rule);
    function word(old) {
      const gen = old ? 1 : r.gen, slot = old ? 0 : r.slot;
      const key = ticket ? (old ? 0 : r.ticket) : gen % 2**bits;
      const cells = ticket ? [0, 1].map(n =>
        `<span class="token ${n === key ? 'pinned' : ''}">Ticket ${n}</span>`).join('') :
        gen.toString(2).padStart(10,'0').split('').map((v,i) =>
          `<span class="bit ${v === '1' ? 'on' : ''} ${i < 10 - bits ? 'out' : ''}">${v}</span>`).join('');
      return `<div class="req"><small>${old ? 'Held' : 'Current'} <span>· Slot ${slot}</span></small><b>R${old ? 41 : 41+r.gap}</b></div>
        <div class="${ticket ? 'ticketLine' : 'word'} ${old ? '' : 'active'} ${stale ? 'alias' : ''}">${cells}</div>
        <div class="readout">${key}</div>`;
    }
    $('logic').innerHTML = `<div class="lHead">Request</div>
      <div class="lHead bitsHead" style="margin-left:${ticket?0:(10-bits)*10}%">${ticket ? 'Ticket in use' : 'Low '+bits+' bits'}</div>
      <div class="lHead" style="text-align:right">Value</div>${word(true)}${word(false)}`;
    $('pairText').textContent = 'R41 uses slot 0, generation 1 and ticket 0. R'+(41+r.gap)+
      ' uses slot '+r.slot+', generation '+r.gen+' and ticket '+r.ticket+'.';
    const bad = failed(decision(r));
    $('decisionLine').innerHTML = `<div class="decision ${bad?'bad':''}">
      <b>${icon(stale?'no':'yes',18)} R41 ${stale?'accepted':'rejected'}</b>
      <span>${icon('yes',18)} R${41+r.gap} kept</span></div>`;
  }

  function drawPlot() {
    // The trace shows the selected key. Slot is checked separately. Only
    // the first trial in each boot contains the intervening successes.
    const width = pick.rule === 'lease' ? 1 : 2**Number(pick.rule)-1;
    const points = boot().rows.map(r => {
      const v = pick.rule === 'lease' ? r.ticket : r.gen % (width+1);
      return (r.gap-1) + ',' + (45-42*v/width).toFixed(2);
    });
    const errors = boot().rows.filter(r => failed(decision(r)));
    const tickets = pick.rule === 'lease';
    const path = tickets
      ? [0, 1].map(n => {
          // Split the 1,026 interleaved events into one line per slot.
          const lane = boot().rows.filter(r => r.slot === n).map(r => (r.gap-1)+','+(39-30*r.ticket));
          return `<polyline points="${lane.join(' ')}" fill="none" stroke="${n?'#396dbe':'#09826b'}" stroke-width="3" vector-effect="non-scaling-stroke"/>`;
        }).join('')
      : `<polygon points="0,48 ${points.join(' ')} 1025,48" fill="#e2ebff"/>
         <polyline points="${points.join(' ')}" stroke="#497bdd" fill="none" stroke-width="2" vector-effect="non-scaling-stroke"/>`;
    $('plot').innerHTML = path + errors.map(r =>
      `<path d="M${r.gap-1} 0v48" stroke="#d14a28" stroke-width="7" vector-effect="non-scaling-stroke"/>`).join('');
  }

  function focusRow() {
    const r = current();
    identity(r);
    if (extended) {
      $('scrub').value = r.gap;
      $('scrub').setAttribute('aria-valuetext', 'R'+(41+r.gap)+' · slot '+r.slot+' · generation '+r.gen);
      $('trackName').textContent = 'R'+(41+r.gap)+' · Slot '+r.slot;
      $('trackHint').textContent = (pick.rule === 'lease' ? 'Ticket '+r.ticket : 'Generation '+r.gen) +
        (pick.trial === 1 ? '' : ' · Trial '+pick.trial);
      $('stepBack').disabled = r.gap === 1;
      $('stepNext').disabled = r.gap === PulseSweep.last;
      each('[data-jump]', b => pressed(b, +b.dataset.jump === r.gap));
    } else {
      $('trackName').textContent = 'Active request';
      $('trackHint').textContent = 'Slot '+r.slot+' · Generation '+r.gen;
      each('[data-short]', b => pressed(b, +b.dataset.short === r.gap));
    }
  }

  function drawTrack() {
    $('earlySteps').hidden = extended;
    $('longSteps').hidden = $('stepButtons').hidden = !extended;
    if (extended) drawPlot();
    else $('earlySteps').innerHTML = shortRows.map(r => {
      const alias = failed(decision(r));
      return `<button data-short="${r.gap}" class="${alias?'alias':''}">R${41+r.gap}<small>${alias?'False':'OK'}</small></button>`;
    }).join('');
    focusRow();
  }

  function explain() {
    const k = pick.rule;
    const first = Pairs.report(early, k, null);
    const long = PulseSweep.report(boots, k);
    const bad = extended ? long.failed.length > 0 : !first.pass;
    const n = first.tests.length;
    const next = extended ? (k === 'lease' ? 'Get regression test' : k === '8' ? 'Try 9 bits' : 'Try reserved tickets')
      : (k === '8' ? 'Try 9 bits' : 'Test past R553');
    $('testRange').textContent = extended ? 'EXTENDED TEST  /  R42–R1067' : 'ORIGINAL TEST  /  THROUGH R553';
    $('rulingTitle').textContent = extended ?
      (bad ? long.failedTrials+' of '+long.trials+' trials failed' : 'All '+long.trials+' trials passed') :
      (first.pass ? 'All '+n+' checks passed' : first.failures.length+' of '+n+' checks failed');
    $('rulingTitle').className = bad ? 'bad' : 'good';
    const short = {
      8:'The receiver still holds a pulse from R41. When R553 takes the same slot, the 8-bit counter reads 1 again. The receiver accepts both pulses.',
      9:'A receiver mistook an old alert from R41 for a new one at R553. The patch widens the counter from 8 to 9 bits. Now it can tell them apart.',
      lease:'The sender keeps ticket 0 for R41 until the receiver finishes checking it. R553 takes ticket 1. A third request for this slot would have to wait.'
    };
    const full = {
      8:'The old pulse got through twice, at R553 and R1065. Both times the receiver saw slot 0 and a counter of 1.',
      9:'The receiver accepted R41’s old alert for R1065. After 512 reuses of slot 0, the count reached 513. In nine bits, 513 and 1 look identical.',
      lease:'R41 kept ticket 0. R1065 took ticket 1. The receiver rejected the old pulse and kept the real one. When both tickets are in use, the sender has to wait.'
    };
    $('rulingText').textContent = (extended ? full : short)[k];
    const code = {
      8:'<span>  slot == active.slot</span>\n<span>  mask = 0xff</span>',
      9:'<span class="removed">− mask = 0xff</span>\n<span class="inserted">+ mask = 0x1ff</span>',
      lease:'<span class="removed">− compare low bits</span>\n<span class="inserted">+ reserve until reply</span>'
    };
    $('guardCode').innerHTML = code[k];
    $('reviewAction').innerHTML = next + icon(k==='lease'&&extended?'code':'right',20);
    each('[data-guard]', b => pressed(b,b.dataset.guard===k));
  }

  function trialStatus() {
    const t = trial();
    $('trialInfo').textContent = pick.cpu+' vCPU'+(pick.cpu===2?'s':'')+' · Trial '+t.n+' · '+schedules[t.mode];
    each('[data-trial]', el => {
      const on = +el.dataset.lane === pick.cpu && +el.dataset.trial === pick.trial;
      pressed(el,on);
      el.tabIndex = on ? 0 : -1;
    });
  }

  function shelf() {
    pressed($('longRun'),extended);
    pressed($('shortRun'),!extended);
    $('recordTitle').textContent = extended ? 'Trials by guest' : 'The 64 checks';
    $('shortInfo').hidden = extended;
    $('trials').hidden = !extended;
    if (!extended) return;
    $('trialMap').innerHTML = boots.map(b => {
      let count = 0;
      const tiles = b.trials.map(t => {
        const bad = t.errors.some(r => failed(decision(r)));
        if (bad) count++;
        const label = b.cpu+' vCPU · Trial '+t.n+' · '+schedules[t.mode]+' · '+(bad ? 'Fail' : 'Pass');
        return `<button data-lane="${b.cpu}" data-trial="${t.n}" class="${bad?'err':''}" aria-label="${label}" title="${label}"></button>`;
      }).join('');
      return `<div class="trialLane"><span>${b.cpu} vCPU${b.cpu===2?'s':''}</span>
        <div class="tiles">${tiles}</div><b class="${count?'bad':'good'}">${count?count+' failed':b.trials.length+' passed'}</b></div>`;
    }).join('');
    trialStatus();
  }

  function paint() { drawTrack(); explain(); shelf(); }
  function stop() {
    if (!frame) return;
    cancelAnimationFrame(frame);
    frame = 0;
    pick.gap = pick.rule === '8' ? 512 : 1024;
    paint();
  }
  function extend(animate) {
    stop();
    extended = true;
    pick.trial = 1;
    const end = pick.rule === '8' ? 512 : 1024;
    const start = pick.gap;
    if (!animate || start >= end || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      pick.gap = end; paint(); return;
    }
    drawTrack();
    $('testRange').textContent = 'QNX 8.0.0  /  TRIAL 1';
    $('rulingTitle').className = '';
    $('rulingTitle').textContent = 'Replaying the longer run';
    $('rulingText').textContent = 'Watch the current request as the sender keeps reusing slot 0. The receiver still has the pulse from R41.';
    $('reviewAction').innerHTML = 'Skip to result' + icon('next',18);
    const time = performance.now();
    function scan(now) {
      const n = Math.min(1, Math.max(0, (now - time) / 1050));
      if (n < 1) {
        // Stay on the held pulse's slot until the wrap.
        pick.gap = Math.max(2, 2 * Math.floor((end - (end-start)*(1-n)**1.6)/2));
        focusRow();
        frame = requestAnimationFrame(scan);
      } else {
        frame = 0;
        pick.gap = end;
        paint();
      }
    }
    frame = requestAnimationFrame(scan);
  }
  function guard(rule) {
    stop();
    pick.rule = rule;
    pick.gap = extended && rule !== '8' ? 1024 : 512;
    paint();
  }
  function seek(gap) {
    stop();
    if (extended && pick.trial !== 1 && ![512,1024].includes(gap)) {
      pick.trial = 1; trialStatus();
    }
    pick.gap = Math.min(1026, Math.max(1,gap));
    focusRow();
  }
  function selectTrial(cpu,n) {
    stop();
    pick.cpu = cpu;
    pick.trial = n;
    if (n > 1 && ![512,1024].includes(pick.gap)) pick.gap = pick.rule==='8'?512:1024;
    trialStatus(); focusRow();
  }
  $('earlySteps').onclick = e => {
    const b = e.target.closest('[data-short]');
    if (b) seek(+b.dataset.short);
  };
  $('guardPicker').onclick = e => {
    const b = e.target.closest('[data-guard]');
    if (b) guard(b.dataset.guard);
  };
  $('scrub').oninput = e => seek(+e.target.value);
  $('stepBack').onclick = () => seek(pick.gap - 1);
  $('stepNext').onclick = () => seek(pick.gap + 1);
  each('[data-jump]', b => b.onclick = () => seek(+b.dataset.jump));
  $('shortRun').onclick = () => {
    stop(); extended = false; pick = {...initial, rule:pick.rule}; paint();
  };
  $('longRun').onclick = () => extend(false);
  $('startOver').onclick = () => { stop(); extended = false; pick = {...initial}; paint(); };
  $('reviewAction').onclick = () => {
    if (frame) { stop(); return; }
    if (pick.rule === '8') guard('9');
    else if (!extended) extend(true);
    else if (pick.rule === '9') guard('lease');
    else files();
  };
  $('trialMap').onclick = e => {
    const b = e.target.closest('[data-trial]');
    if (b) selectTrial(+b.dataset.lane, +b.dataset.trial);
  };
  $('trialMap').onkeydown = e => {
    if (!e.target.dataset.trial || e.altKey || e.metaKey || e.ctrlKey) return;
    let {cpu,trial:n} = pick;
    if (e.key === 'ArrowRight') n = Math.min(n+1,100);
    else if (e.key === 'ArrowLeft') n = Math.max(n-1,1);
    else if (e.key === 'ArrowUp') cpu = 1;
    else if (e.key === 'ArrowDown') cpu = 2;
    else if (e.key === 'Home') n = 1;
    else if (e.key === 'End') n = 100;
    else return;
    e.preventDefault(); selectTrial(cpu,n);
    $('trialMap').querySelector('[aria-pressed=true]').focus({preventScroll:true});
  };
  function evidence() {
    stop();
    const b = extended ? boot() : early[0], r = current();
    const line = extended ? r.line : b.line + 1 + b.rows.indexOf(r);
    const d = decision(r), id = 'R'+(41+r.gap);
    const t = trial();
    const fields = r.raw.split(' ');
    const offset = 4 + 2 * PulseSweep.rules.indexOf(pick.rule);
    const block = extended ? `<pre class="logLine"><small>serial.log  /  line ${line}</small>
${fields.slice(0,offset).join(' ')} <mark class="${failed(d)?'':'ok'}">${fields.slice(offset,offset+2).join(' ')}</mark>${offset < 8 ? ' '+fields.slice(offset+2).join(' '):''}</pre>
      <p>The first four numbers are the gap, slot, generation and ticket. The last six are three pairs of decisions for 8 bits, 9 bits and tickets. In each pair, <code>0 1</code> rejects the old pulse and keeps the current one.</p>
      <details><summary>What did this trial record?</summary><p>Trial 1 printed every row. The other trials printed every row where any rule failed. Each trial also printed the count, errors per rule, a checksum over all rows and time spent in the requested pauses in nanoseconds.</p>
      <pre>TRIAL ${t.n} ${t.sender} ${t.mode}\n${t.check}</pre>
      <p>${schedules[t.mode]}. Each pause requests 1 ms at R1065. All four schedules ran 25 times per guest. The observer PID was ${b.observer}. The sender PID was ${t.sender}.</p></details>` :
      `<pre class="logLine"><small>serial.log  /  line ${line}</small>
${r.raw}</pre><p>This pair comes from the 1 vCPU recording with no added pause. Open <b>Counter wrap</b> to compare both CPUs, both pauses and the recorded times. The eighth number is a mask of the counter widths that accepted the old pulse.</p>`;
    modal('Guest console',`<div class="kicker">QNX 8.0.0 · X86-64 · ${b.cpu} VCPU${b.cpu===2?'S':''} · ${extended?'TRIAL '+t.n:'ORIGINAL'}</div>
      <h3>${rules[pick.rule]} · R41 ${d.stale?'accepted':'rejected'} · ${id} kept</h3>
      ${block}
      <div class="tags"><button class="primary" id="getTranscript">Save transcript</button><button class="outline" id="showTranscript">Show transcript</button></div>
      <pre id="transcript" hidden></pre>
      <details><summary>Source and recording</summary>
      <p>The sender calls <code>MsgSendPulse</code>, then <code>MsgSend</code>. The observer calls <code>MsgReceivePulse</code>, keeps R41 and checks each new token before <code>MsgReply</code>. This is a controlled test of an application rule. Emulation and the extra messages affect timing.</p>
      <pre id="logHashes"></pre>
      <p>Node checks SHA-256 when building this file. The browser checks the embedded transcript against a model. Neither identifies the operator or proves hardware timing.</p></details>`);
    $('logHashes').textContent = [extended ? 'tools/pulse-guard/evidence/x86_64-'+b.cpu : 'trace/examples/fifo/evidence/bridge-1',
      'Run '+b.run, b.start+' to '+b.end, 'Serial SHA-256',b.serialHash,extended?'Source manifest SHA-256':'Source SHA-256',
      b.source,'Program SHA-256',b.program,'Receipt SHA-256',b.pin].join('\n');
    $('getTranscript').onclick = () => download((extended?'sweep-':'bridge-')+b.cpu+'.txt',b.raw);
    $('showTranscript').onclick = () => {
      $('transcript').textContent = b.raw;
      $('transcript').hidden = false;
      $('showTranscript').hidden = true;
    };
  }

  // A new build overwrites pulse.txt. Clear the native selection so picking
  // the same path fires change again, even when its size is unchanged.
  function takeFile(input) {
    const file = input.files[0];
    input.value = '';
    $(input.getAttribute('aria-describedby')).textContent = file?.name || '';
    return file;
  }

  function ownRule() {
    stop();
    modal('Test your C guard',`<div class="kicker">HOST TEST / R42–R1067</div>
      <p>Edit <code>pulse_accept()</code> in a single C file. It starts with your selection, <b>${rules[pick.rule]}</b>, and includes all 1,026 input pairs shared by both QNX guests.</p>
      <button class="primary" id="saveGuard">Save pulse-guard.c</button>
      <pre>cc -std=c11 -Wall -Wextra -Werror pulse-guard.c -o pulse-guard
./pulse-guard &gt; pulse.txt</pre>
      <p>Run both commands in the download folder. Exit 1 means a wrong decision. Open the result below even if the test fails.</p>
      <div class="pickFile"><label>Open pulse.txt<input type="file" id="hostInput" accept=".txt" aria-describedby="hostName"></label><span id="hostName"></span></div>
      <div role="status" id="hostScore"></div>
      <section class="guardReading" id="hostRows" hidden>
        <div class="bridgeHead"><strong id="hostPair"></strong><button class="plain" id="nextBad">Next failure →</button></div>
        <input id="hostSeek" type="range" min="1" max="1026" aria-label="Request in your result">
        <div id="hostDecisions" aria-live="polite"></div>
      </section>
      <details><summary>Recheck with two processes</summary>
        <p>Hub reads the decisions as text. It checks the inputs against both recordings. Only run C code you trust. From the source root, adjust both paths and run</p>
        <pre>node tools/pulse-guard/check.mjs --guard ./pulse-guard.c --confirm ./pulse.txt --junit my-run.xml</pre>
        <p>The command compiles your rule into the host sender and observer test and compares every decision. The ticket rule requires the sender to reserve a ticket until the observer replies.</p>
      </details>`);
    $('saveGuard').onclick = () => download('pulse-guard.c',PulseGuard.program(boots,pick.rule));
    const score = $('hostScore'), panel = $('hostRows'), seek = $('hostSeek'), next = $('nextBad');
    let seq = 0;
    $('hostInput').onchange = async e => {
      const n = ++seq, file = takeFile(e.target);
      score.textContent = '';
      score.className = '';
      panel.hidden = true;
      seek.oninput = next.onclick = null;
      if (!file) return;
      try {
        if (file.size > PulseGuard.limit) throw Error();
        const result = PulseGuard.inspect(boots,await file.text());
        if (n !== seq || !score.isConnected) return;
        score.innerHTML = `<b class="${result.failures.length?'bad':'good'}">${result.passed.toLocaleString('en-US')} of 2,052 checks passed</b>
            <p>Old alerts accepted · ${result.stale} &nbsp; Current alerts lost · ${result.missed}<br>Host file · Recorded inputs · Origin unverified</p>`;
        function show(gap) {
          const r = result.rows[gap-1], id = 'R'+(gap+41);
          seek.value = gap;
          seek.setAttribute('aria-valuetext',id);
          $('hostPair').textContent = 'R41 and '+id;
          $('hostDecisions').innerHTML = `<p>R41 · Slot 0 · Generation 1 · Ticket 0<br>${id} · Slot ${r.slot} · Generation ${r.gen} · Ticket ${r.ticket}</p>
            <b class="${r.stale?'bad':'good'}">R41 ${r.stale?'accepted':'rejected'}</b>
            <b class="${r.valid?'good':'bad'}">${id} ${r.valid?'kept':'dropped'}</b>`;
        }
        seek.oninput = () => show(+seek.value);
        next.hidden = !result.failures.length;
        next.textContent = result.failures.length===1?'Jump to failure':'Next failure →';
        next.onclick = () => show((result.failures.find(r=>r.gap>+seek.value) || result.failures[0]).gap);
        show(result.failures[0]?.gap ?? 1024);
        panel.hidden = false;
        panel.scrollIntoView({block:'nearest'});
      } catch {
        if (n === seq && score.isConnected) {
          score.textContent = 'Could not read this result. Choose the complete pulse.txt file for these recordings (up to 32 KiB).';
          score.className = 'bad';
        }
      }
    };
  }

  function files() {
    stop();
    const b = extended ? boot() : early[0], r = current();
    const id = 'R'+(41+r.gap), label = rules[pick.rule];
    const c = Pairs.fixture(b, {...r, old:0, active:r.gap+41}, pick.rule);
    const n = extended ? PulseSweep.report(boots,pick.rule).tests.length : 64;
    const which = extended ? 'Both extended QNX runs. Each request has one stale check and one current check per CPU configuration. Repeats share the same test names.' :
      'Both original QNX runs. The extended test is a separate review.';
    modal('Review files',`<div class="kicker">${extended?'EXTENDED':'ORIGINAL'} · ${label} · R41 AND ${id}</div>
      <div class="panelGrid">
        <div><b>Regression test</b><p>Edit <code>accept()</code> in a standalone C11 test for this pair. Run it on the host.</p></div>
        <button id="savePulseC" class="primary">Save C test</button>
        <div><b>${n.toLocaleString('en-US')} checks</b><p>${which}</p></div>
        <button id="savePulseXML" class="outline">Save JUnit</button>
        ${extended ? '<div><b>Review for a teammate</b><p>Send the selected row, rule and result. A second copy of this page checks them against its own recordings.</p></div><button id="savePulseJSON" class="outline">Save review</button>' : ''}
      </div>
      <button id="allPairs" class="plain">Test your C guard on all 1,026 pairs →</button>
      <details><summary>Read and run the C test</summary>
        <p>This file tests two tokens. It exits 1 on a wrong decision and 0 if both pass. It has no IPC or timing code.</p>
        <pre>cc -std=c11 -Wall -Wextra -Werror pulse-case.c -o pulse-case\n./pulse-case</pre>
        <pre id="previewC"></pre>
      </details>
      <details><summary>Reproduce the report from source</summary>
        <pre>node ${extended?'tools/pulse-guard/check.mjs --target qnx':'trace/examples/fifo/native/verify.mjs'} --rule ${pick.rule} --junit result.xml</pre>
        <p>Run this from the repository root. Use a new output filename. Exit 1 means a check failed. Exit 2 means the check could not finish.</p>
      </details>
      <h3>Open an extended review</h3>
      <p>Choose a saved JSON file. It stays in this tab.</p>
      <div class="pickFile"><label>Open extended review<input type="file" accept=".json" id="reviewInput" aria-describedby="reviewName"></label><span id="reviewName"></span></div>
      <div role="status" id="reviewStatus"></div><button class="primary" hidden id="reopen">Show this case</button>`);
    $('previewC').textContent = c;
    $('allPairs').onclick = ownRule;
    $('savePulseC').onclick = () => download('pulse-case.c',c);
    $('savePulseXML').onclick = () => download((extended?'sweep-':'pulse-')+pick.rule+'.xml',
      extended ? PulseSweep.junit(boots,pick.rule) : Pairs.report(early,pick.rule,null).xml);
    if (extended) $('savePulseJSON').onclick = () => download('sweep-'+id+'.json',
      JSON.stringify(PulseSweep.receipt(boots,pick),null,2)+'\n');
    let seq = 0;
    $('reviewInput').onchange = async e => {
      const token = ++seq, file = takeFile(e.target), msg = $('reviewStatus'), open = $('reopen');
      msg.textContent = ''; open.hidden = true;
      if (!file) return;
      try {
        if (file.size > 8192) throw Error();
        const saved = PulseSweep.restore(boots,await file.text());
        if (seq !== token || !msg.isConnected) return;
        const p = saved.selection;
        msg.className = 'good';
        msg.textContent = 'Matches both recordings · '+rules[p.rule]+' · R'+(41+p.gap)+' · '+
          saved.failedTrials+' of '+saved.trials+' trials failed.';
        open.hidden = false;
        open.onclick = () => {
          pick = {...p}; extended = true; paint(); $('dialog').close();
        };
      } catch {
        if (seq !== token || !msg.isConnected) return;
        msg.className = 'bad';
        msg.textContent = 'Rejected. Choose an extended review saved from the same recordings.';
      }
    };
  }
  $('inspectPulse').onclick = $('openTrial').onclick = evidence;
  $('reviewFiles').onclick = files;
  $('ownRule').onclick = ownRule;
  paint();
  return {stop,evidence,rule:()=>pick.rule};
})();

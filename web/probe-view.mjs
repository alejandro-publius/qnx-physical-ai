import {comparison, examples, microseconds, withLimit} from './probe-timing.mjs';

const pretty = n => (n/1000).toLocaleString('en-US', {maximumFractionDigits:3});
const met = g => g.measurements.filter(m => m.met).length;

export function showTimings(root, steps, {start, name, save, draft}) {
  const first = start?.probe ?? (steps.includes('ipc') ? 'ipc' : steps[0]);
  const initialLimit = start?.budgetNs ?? examples[first];
  root.innerHTML = `
    <div class="tm-intro">
      <h3>Ten runs of these probes</h3>
      <span>QNX 8.0.0 · x86_64 QEMU</span>
    </div>
    <p>Hub timed its own probes, 500 samples per run. Pick a bar to find its log line.</p>
    <div class="tm-settings">
      <label>Probe<select id="tm-probe">${steps.map(id =>
        `<option value="${id}" ${first===id?'selected':''}>${name(id)}</option>`).join('')}</select></label>
      <label>Example p99 limit (µs)<input id="tm-limit" value="${initialLimit / 1000}" type="text"
        inputmode="decimal" spellcheck="false" aria-describedby="tm-error"></label>
      <button type="button" id="tm-reset">Reset</button>
    </div>
    <p class="tm-error" role="alert" id="tm-error" hidden></p>
    <div class="tm-plot" id="tm-plot"></div>
    <div class="tm-notes">
      <span><i></i> Within limit</span><span><i></i> Over limit</span>
      <small>p99 in µs</small>
    </div>
    <output class="tm-detail" aria-live="polite"></output>
    <div class="tm-actions">
      <button type="button" id="tm-save">Save comparison</button>
      <button type="button" id="tm-use">Use limit in workflow</button>
    </div>
    <details class="tm-about"><summary>How to read these numbers</summary>
      <p>Each row is a separate process. The 495th of 500 sorted timings is the 99th percentile (p99). Equality meets the limit. Pick any bar to inspect that run.</p>
      <p>Each column comes from one boot. VM scheduling can change the timings. Set a device limit only after testing on that device. The limits here are examples.</p>
      <p>In the source ZIP, check <code>tools/probe-matrix/evidence/x86_64-1/serial.log</code> or <code>x86_64-2/serial.log</code>. A saved comparison contains the probe IDs, limit and recorded numbers. Your source and filenames stay out of it.</p>
    </details>`;

  const pick = root.querySelector('#tm-probe'), input = root.querySelector('#tm-limit');
  const error = root.querySelector('#tm-error'), plot = root.querySelector('#tm-plot');
  const details = root.querySelector('.tm-detail');
  const use = root.querySelector('#tm-use'), download = root.querySelector('#tm-save');
  let selected, review;
  function inspect(index) {
    selected = index;
    for (const button of plot.querySelectorAll('button'))
      button.setAttribute('aria-pressed', String(+button.dataset.timing === index));
    const guest = review.guests[index % 2], n = Math.floor(index / 2);
    const row = guest.measurements[n];
    const cpu = guest.cpu === 1 ? '1 vCPU' : '2 vCPUs';
    details.innerHTML = `<span>${cpu} · Run ${n+1} · PID ${row.pid} · Log line ${row.line}</span>
      <span>p50 ${pretty(row.p50)} · p99 ${pretty(row.p99)} · Max ${pretty(row.max)} µs</span>`;
  }
  function draw() {
    const probe = pick.value;
    try {
      review = comparison(steps, probe, microseconds(input.value));
      input.removeAttribute('aria-invalid');
      error.hidden = true;
      use.disabled = download.disabled = false;
      plot.hidden = details.hidden = root.querySelector('.tm-notes').hidden = false;
    } catch (err) {
      review = null;
      input.setAttribute('aria-invalid','true');
      error.hidden = false;
      error.textContent = err.message;
      use.disabled = download.disabled = true;
      plot.hidden = details.hidden = root.querySelector('.tm-notes').hidden = true;
      return;
    }
    const {guests, budgetNs} = review;
    const rows = guests[0].measurements.flatMap((m,i)=>[m, guests[1].measurements[i]]);
    const peak = Math.max(1,...rows.map(m=>m.p99));
    const scale = Math.max(peak, Math.min(peak * 1.25, budgetNs));
    const marker = (budgetNs/scale) * 100;
    const bar = (r,i) => {
      const width = (r.p99/scale)*100, cpu = i % 2 === 0 ? '1 vCPU' : '2 vCPUs';
      const desc = `Run ${1+Math.floor(i/2)}, ${cpu}, ${pretty(r.p99)} µs, ${r.met?'within':'over'} limit`;
      return `<button type="button" data-timing="${i}" class="tm-bar${r.met?'':' over'}" aria-label="${desc}">
        <svg aria-hidden="true" viewBox="0 0 100 10" preserveAspectRatio="none">
          <rect y="2" height="6" width="100" fill="#edf1f6"/>
          <rect y="2" height="6" width="${width}" fill="currentColor"/>
          ${marker<=100?`<path d="M${marker} 0v10" vector-effect="non-scaling-stroke" stroke="#152a41" stroke-width="1.5"/>`:''}
        </svg><span>${pretty(r.p99)}</span><b aria-hidden="true">${r.met?'✓':'×'}</b></button>`;
    };
    plot.innerHTML = `<span class="tm-axis">Run</span>` + guests.map(g =>
      `<div class="tm-col"><b>${g.cpu} vCPU${g.cpu===2?'s':''}</b><span>${met(g)}/5 met</span></div>`
    ).join('') + rows.map((r,i)=>(i%2===0?`<span class="tm-axis">${i/2+1}</span>`:'')+bar(r,i)).join('');
    inspect(selected ?? rows.findIndex(r=>r.p99===peak));
  }

  const reset = () => {
    input.value = ((pick.value===first ? initialLimit : examples[pick.value])/1000).toString();
    selected = undefined;
    draw();
  };
  plot.onclick = e => {
    const bar = e.target.closest('[data-timing]');
    if (bar && review) inspect(+bar.dataset.timing);
  };
  input.oninput = draw;
  pick.onchange = reset;
  root.querySelector('#tm-reset').onclick = reset;
  use.onclick = () => { if (review) draft(withLimit(review)); };
  download.onclick = () => { if (review) save(`probe-${review.probe}.json`, review); };
  draw();
}

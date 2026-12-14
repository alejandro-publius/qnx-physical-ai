import { simulate } from './genome/model.mjs';
import { inspect } from './genome/trace.mjs';
import { CHROMOSOMES, bedGraph } from './genome/coordinates.mjs';
const choices = {
  mixed: 'Mixed faults',
  clean: 'Clean stream',
  drop: 'Packet loss',
  corrupt: 'Checksum failure',
  duplicate: 'Duplicates',
  late: 'Delayed packets',
  reorder: 'Out of order',
};
const $ = (s) => document.querySelector(s);
const number = (n) => n.toLocaleString('en-US');
const summary = (c) =>
  choices[c.scenario] + ' · Seed ' + c.seed + ' · ' + c.budget + ' ms' + (c.repair ? ' · Retries' : '');
export function genomeLab({
  main,
  dlg,
  request,
  modal,
  download,
  jsonFile,
  btn,
  go,
  fail,
  notify,
  ns,
  h,
  chooseFile,
  readJSON,
}) {
  let sim = simulate(),
    trace = inspect(sim),
    selected = -1,
    record,
    records = [],
    epoch = 0,
    busy = false;
  function leave() {
    epoch++;
  }
  function change(config, rec = null) {
    sim = simulate(config);
    trace = inspect(sim);
    record = rec;
    selected = -1;
    epoch++;
  }
  function select(i, focus = false) {
    const info = trace.notes[i],
      t = sim.tiles[i];
    const old = $('#g-map button[aria-pressed="true"]');
    if (old) {
      old.tabIndex = -1;
      old.setAttribute('aria-pressed', 'false');
    }
    selected = i;
    const el = $('#region-' + i);
    el.tabIndex = 0;
    el.setAttribute('aria-pressed', 'true');
    if (focus) el.focus();
    $('#g-info').innerHTML = `<b>${info.chrom} · ${number(info.start)}–${number(info.end)}</b>
   <div>${t.value === null ? (t.state === 'corrupt' ? 'Checksum failed' : 'No packet received') : t.value + '× depth · ' + t.delay + ' ms' + (t.state === 'repaired' ? ' · Recovered' : '') + (t.delay > sim.config.budget ? ' · Late' : '')}${t.reordered ? ' · Out of order' : ''}${info.duplicate ? ' · Duplicate ignored' : ''}</div>`;
  }
  function mount() {
    const { config: c, tiles, summary: s } = sim;
    const ok = !s.missing && !s.late;
    const initial = c.repair ? simulate({ ...c, repair: false }).summary : s;
    const r = record?.report;
    main.innerHTML = `<section class="glab"><div class="page-title"><div><div class="kicker">Life sciences · Synthetic data</div><h1>Genome Lab</h1><p>Check whether all 384 regions arrive intact and on time.</p></div>
  <div class="row wrap">${btn('g-tour', 'Lab guide', 'book')}${btn('g-export', 'Install workflow', 'download', 'blue')}</div></div>
  <div class="row spread wrap instrument-link"><div><b>Instrument twins</b><p>Replay a data fault on a 3D lab robot, sequencer, bedside monitor or imaging scanner.</p></div>
  <a class="launch" href="/twins.html">Open digital twins ↗</a></div>
  <div class="g-grid"><section class="map-panel"><div class="row spread wrap"><h2>Chromosome map</h2><span>GRCh38 · 24 chromosomes</span></div>
  <div class="g-legend">${[
    ['ok', 'Received'],
    ['missing', 'Missing'],
    ['corrupt', 'Corrupt'],
    ['late', 'Late'],
    ['repaired', 'Recovered'],
    ['extra', 'Duplicate / reordered'],
  ]
    .map(([id, name]) => `<span><i class="cell ${id}"></i>${name}</span>`)
    .join('')}</div>
  <div id="g-map">${CHROMOSOMES.map(
    ({ name }, j) =>
      `<div>${tiles
        .slice(16 * j, 16 * j + 16)
        .map((t) => {
          const n = trace.notes[t.id],
            kind = t.state === 'ok' && (t.reordered || n.duplicate) ? 'extra' : t.state;
          const label =
            name +
            ' region ' +
            ((t.id % 16) + 1) +
            ' · ' +
            kind +
            (t.value === null ? '' : ' · ' + t.value + '×');
          return `<button id="region-${t.id}" class="cell ${kind}" tabindex="-1" data-index="${t.id}" title="${label}" aria-label="${label}"></button>`;
        })
        .join('')}<span>${name.slice(3)}</span></div>`,
  ).join('')}</div>
  <div class="g-detail"><div id="g-info" aria-live="polite"></div>${trace.flagged.length ? btn('g-next', 'Next issue', 'arrow') : ''}</div></section>
  <section class="block g-controls"><div class="row spread"><h2>Experiment</h2>${btn('g-reset', 'Reset', 'back', 'plain')}</div>
  <label>Stream scenario<select id="gs">${Object.entries(choices)
    .map(([k, v]) => `<option value="${k}" ${k === c.scenario ? 'selected' : ''}>${v}</option>`)
    .join('')}</select></label>
  <div class="row"><label>Seed<input id="gseed" type="number" min="1" max="999999" required value="${c.seed}"></label><label>Deadline (ms)<input id="gbudget" type="number" min="1" max="1000" required value="${c.budget}"></label></div>
  <div class="row spread"><b class="${ok ? 'good' : 'bad'}">${ok ? 'Pass' : s.missing ? 'Incomplete' : 'Over deadline'}</b>${btn('g-repair', c.repair ? 'Undo retries' : 'Retry missing', 'back', '', initial.missing ? '' : 'disabled')}</div>
  <p>${s.count} packets · <b>${s.accepted}/384</b> valid regions<br>${s.missing} missing · ${s.late} late · ${s.duplicates} duplicates</p>
  ${btn('g-run', busy ? 'Measuring…' : 'Run C relay', 'play', 'blue', busy ? 'disabled' : '')}
  <p class="tiny">The model simulates delivery deadlines. The C relay measures real round trips over local pipes.</p></section></div>
  <div id="g-result" aria-live="polite">${
    r
      ? `<div class="block g-result"><div class="row spread wrap"><h2>${r.target === 'host' ? 'POSIX pipes' : 'QNX messages'} · ${r.target}</h2>${btn('g-json', 'Download report', 'download')}</div><p>${record.source === 'import' ? 'Imported report · Runner identity unverified' : 'Local C run'} · All seven counters match the model.</p>
  <p><b>p50 ${ns(r.timing.p50Ns)} &nbsp; · &nbsp; p99 ${ns(r.timing.p99Ns)} &nbsp; · &nbsp; Max ${ns(r.timing.maxNs)}</b></p><p class="tiny">Simulation result · ${r.passed ? 'Pass' : 'Failed'} · ${summary(r.config)}</p></div>`
      : ''
  }</div>
  <section class="block g-foot"><div><h2>${c.repair ? initial.missing + ' recovered regions' : number(trace.lost) + ' bp in missing regions'}</h2>
  <p>${s.corrupt} checksum failures · ${s.reordered} arrivals out of order. ${number(trace.lateSpan)} reference bases fall in late regions. Each column shows 16 intervals normalized to one chromosome’s length. The bedGraph export omits gaps.</p>
  <div class="row wrap">${btn('g-track', 'Export bedGraph', 'download')}${btn('g-packets', 'Inspect packets', 'search')}</div></div>
  <div><h2>Connect to QNX Hub</h2><p>Scan the relay source for operating system checks, or install this experiment as a GitHub Action. Bring the report back to verify the counters.</p><div class="row wrap">${btn('relay-source', 'Match relay.c', 'match')}${btn('g-import', 'Import report', 'fileup')}</div></div></section></section>`;
    select(
      selected >= 0 ? selected : (tiles.find((t) => t.value === null)?.id ?? trace.flagged[0] ?? 0),
    );
    $('#g-map').onclick = (e) => {
      const i = e.target.dataset.index;
      if (i != null) select(+i);
    };
    $('#g-map').onkeydown = (e) => {
      const delta = { ArrowLeft: -16, ArrowRight: 16, ArrowUp: -1, ArrowDown: 1 }[e.key];
      if (delta) {
        e.preventDefault();
        select(Math.max(0, Math.min(383, selected + delta)), true);
      }
    };
    $('#gs').onchange = (e) => {
      change({ ...c, scenario: e.target.value, repair: false });
      mount();
    };
    for (const k of ['budget', 'seed'])
      $('#g' + k).onchange = (e) => {
        if (!e.target.checkValidity()) {
          e.target.value = c[k];
          return notify('Use a whole number from 1 to ' + e.target.max + '.');
        }
        change({ ...c, [k]: Number(e.target.value) });
        mount();
      };
  }

  async function history(box) {
    if (!box) return;
    records = await request('genome/history');
    if (!box.isConnected || !records.length) return;
    box.innerHTML = `<section class="block g-hist"><h2>Genome Lab</h2>${records.map(({ report: r }, i) => `<button data-act="g-open" data-i="${i}" class="result"><span><b>${summary(r.config)}</b><small>${r.target} · ${new Date(r.createdAt).toLocaleString()} · p99 ${ns(r.timing.p99Ns)}</small></span><strong class="${r.passed ? 'good' : 'bad'}">${r.passed ? 'Passed' : 'Failed'}</strong></button>`).join('')}</section>`;
  }
  async function loadReport(report) {
    const rec = await request('genome/import', { report });
    change(rec.report.config, rec);
    dlg.close();
    go('genome');
  }
  async function perform(el) {
    const c = sim.config;
    switch (el.dataset.act) {
      case 'g-tour':
        return modal(
          'Genome Lab codelab',
          `<h3>Can counting packets miss data loss?</h3><p>Start with 384 synthetic depth values mapped to 24 human reference chromosomes. No sequence or patient data is involved.</p>
      <ol><li>Load the example. The count looks right, but eight bad checksums and eight dropped regions leave 16 gaps. Duplicates disguise the losses.</li>
      <li>Run the C relay. Check the measured round trips and the seven counters.</li>
      <li>Choose Retry missing. Run the relay again. All 384 values arrive, but 24 miss the simulated 8 ms deadline.</li>
      <li>Switch to Clean stream at the same deadline. Compare the reports in Runs. Match relay.c to build the corresponding system checks.</li></ol>
      ${btn('g-start', 'Load example', 'play', 'blue')}`,
        );
      case 'g-start':
      case 'g-reset':
        change({});
        dlg.close();
        return go('genome');
      case 'g-open': {
        const rec = records[el.dataset.i];
        change(rec.report.config, rec);
        return go('genome');
      }
      case 'g-next':
        return select(trace.flagged.find((i) => i > selected) ?? trace.flagged[0]);
      case 'g-repair': {
        const previous = selected;
        change({ ...c, repair: !c.repair });
        selected = previous;
        return mount();
      }
      case 'g-track':
        return download(
          'synthetic-hg38-' + c.seed + '.bedGraph',
          new Blob([bedGraph(sim.tiles)], { type: 'text/plain' }),
        );
      case 'g-json':
        return jsonFile('genome-report.json', record.report);
      case 'g-import':
        return chooseFile('.json', async ([file]) => loadReport(await readJSON(file)));
      case 'g-packets':
        return modal(
          'Packet trace',
          `<p>${summary(c)} · Zero-based, end-exclusive intervals. Delays are simulated.</p><div class="scroll"><table><thead><tr><th>Interval</th><th>Packet number</th><th>Depth</th><th>Delay</th></tr></thead><tbody>${[
            ...sim.tiles,
          ]
            .sort((a, b) => Number(trace.flagged.includes(b.id)) - Number(trace.flagged.includes(a.id)))
            .map((t) => {
              const info = trace.notes[t.id];
              return `<tr><td>${info.chrom} &nbsp; ${info.start}–${info.end}</td><td>${info.frames.map((f) => f.index + (!f.valid ? ' rejected' : f.repeated ? ' duplicate' : '')).join(', ') || 'Missing'}${t.reordered ? ' ↶' : ''}</td><td>${t.value ?? '—'}</td><td>${t.delay === null ? '—' : t.delay + ' ms'}</td></tr>`;
            })
            .join('')}</tbody></table></div>`,
          true,
        );
      case 'g-run': {
        if (busy) return;
        const id = epoch;
        busy = true;
        mount();
        try {
          const rec = await request('genome/run', { config: c });
          if (epoch === id) record = rec;
          else notify('Replay saved to Runs.');
        } finally {
          busy = false;
          if ($('.glab')) mount();
        }
        if (epoch === id) $('#g-result').scrollIntoView({ block: 'nearest' });
        return;
      }
      case 'g-export': {
        modal(
          'Install Genome Lab',
          `<p>${summary(c)}</p><label class="field">Run on<select id="g-target"><option value="host">Ubuntu · POSIX pipes</option><option value="x86_64">QNX 8 · x86_64</option><option value="aarch64le">QNX 8 · aarch64le</option></select></label>
      <p>Review both hidden directories and commit them at the root of your repository. Run the workflow manually. QNX requires a private repository, a prepared Linux runner and a running guest or board.</p>
      <p class="tiny">${sim.summary.missing || sim.summary.late ? 'This scenario deliberately fails the workflow and preserves the report.' : 'This scenario meets the simulated deadline.'}</p>
      <div id="g-bundle"></div>`,
          true,
        );
        const selector = $('#g-target'),
          box = $('#g-bundle');
        const refresh = async () => {
          const target = selector.value;
          box.textContent = 'Compiling…';
          selector.disabled = true;
          try {
            const b = await request('genome/bundle', { config: c, target });
            box.innerHTML = `<div class="digest">Manifest SHA-256 <code>${h(b.digest)}</code></div>${btn('g-zip', 'Download ZIP', 'download', 'blue', 'data-target="' + target + '"')}<details><summary>Workflow YAML</summary><pre>${h(b.workflow)}</pre></details>`;
          } catch (e) {
            box.textContent = e.message;
          } finally {
            selector.disabled = false;
          }
        };
        selector.onchange = refresh;
        return refresh();
      }
      case 'g-zip': {
        const target = el.dataset.target;
        return download(
          'genome-lab-' + target + '.zip',
          await request('genome/zip', { config: c, target }),
        );
      }
    }
  }
  return { leave, mount, perform, history, loadReport };
}

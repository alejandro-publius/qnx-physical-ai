import { icon } from './icons.mjs';
import { DEFAULT_LINE, LINE, lineFrame, simulateLine, validateLine } from './line.mjs';

const policyNames = { fifo: 'Arrival order', tracked: 'Parcel ID' };
const routes = { A: 'A', B: 'B', H: 'Hold' };
const tint = { A: '#64ebc9', B: '#9bc6ff', H: '#ffcb76' };
const time = (ms) => (ms / 1000).toFixed(3) + ' s';
const parcelName = (p) => p.id + p.target;
const count = (n) => n.toLocaleString('en-US');
const lateScan = { ...DEFAULT_LINE, delayMs: LINE.gate - LINE.transport + 1 };

// This records a separate host run. Validate its shape and accounting before
// displaying it. The CLI checks each actual decision against the model.
export function studySummary(study) {
  const invalid = new Error('The recorded host study is missing or inconsistent.');
  if (
    study?.schema !== 'qnx-hub/sorter-study-v1' ||
    study.source !== 'host C' ||
    study.scenarios !== 845 ||
    study.decisions !== study.scenarios * LINE.manifest.length * 2 ||
    ![study.sourceSha256, study.vectorsSha256, study.traceSha256].every(
      (value) => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value),
    )
  )
    throw invalid;
  const { fifo, tracked } = study.totals ?? {};
  for (const row of [fifo, tracked]) {
    if (
      !row ||
      ![row.correct, row.wrong, row.held].every((n) => Number.isSafeInteger(n) && n >= 0) ||
      row.correct + row.wrong + row.held !== study.decisions / 2
    )
      throw invalid;
  }
  const fewerWrong = fifo.wrong - tracked.wrong;
  const moreHeld = tracked.held - fifo.held;
  if (fewerWrong <= 0 || moreHeld <= 0) throw invalid;
  return { fewerWrong, moreHeld };
}

async function showStudy(box, study, signal) {
  try {
    if (study === undefined) {
      const response = await fetch('/sorter-study.json', { signal });
      if (!response.ok) throw Error();
      study = await response.json();
    }
    const { fewerWrong, moreHeld } = studySummary(study);
    if (signal.aborted) return;
    box.innerHTML = `<div>
      <h2>Recorded host C study · ${count(study.scenarios)} scenarios</h2>
      <p>The C controller matched the browser model on ${count(study.decisions)} simulated decisions.
        Matching by ID sent <strong>${count(fewerWrong)} fewer parcels to the wrong bin</strong>
        and <strong>${count(moreHeld)} more to review</strong>.</p>
      <p class="tiny">These tests focus on timing boundaries. They do not measure equipment reliability.</p>
    </div>
    <table aria-label="Recorded routing decisions by policy">
      <thead><tr><th>Policy</th><th>Correct</th><th>Wrong</th><th>Held</th></tr></thead>
      <tbody>${Object.entries(policyNames)
        .map(([key, name]) => {
          const { correct, wrong, held } = study.totals[key];
          return `<tr><th scope="row">${name}</th><td>${count(correct)}</td><td>${count(wrong)}</td><td>${count(held)}</td></tr>`;
        })
        .join('')}</tbody>
    </table>`;
  } catch {
    if (!signal.aborted)
      box.textContent =
        'The recorded host C study is unavailable. You can still run a browser simulation.';
  }
}

function sensor(x, label, id) {
  return `<g transform="translate(${x} 0)">
    <text y="56" text-anchor="middle">${label}</text>
    <path d="M0 65V97" stroke="#7197b7" stroke-dasharray="4 4"/>
    <g id="twin-${id}" color="#88f2d7">
      <path d="M0 113V187" stroke="currentColor" stroke-width="3" stroke-dasharray="5 4"/>
      ${[108, 192]
        .map(
          (
            y,
          ) => `<rect x="-15" y="${y - 7}" width="30" height="14" rx="4" fill="#112333" stroke="#a9bed3" stroke-width="2"/>
        <rect x="-8" y="${y - 2}" width="16" height="4" rx="2" fill="currentColor"/>`,
        )
        .join('')}
    </g></g>`;
}

function conveyor() {
  const track = 'M18 150H684 M456 150L616 46H684 M456 150L616 254H684';
  return `<svg class="tw-line" viewBox="0 0 780 300" role="img" aria-label="Parcels travel from the scanner through the gate to bins A, B or Hold. Letters show intended bins.">
    <defs>
      <pattern id="tw-grid" width="24" height="24" patternUnits="userSpaceOnUse">
        <path d="M0 24V0H24" fill="none" stroke="#30445a" stroke-width="1"/>
      </pattern>
      <clipPath id="tw-entry"><rect x="16" width="720" height="300"/></clipPath>
    </defs>
    <rect width="780" height="300" fill="url(#tw-grid)"/>
    <g fill="none" stroke-linejoin="round">
      <path d="${track}" stroke="#081425" stroke-width="76" transform="translate(0 5)"/>
      <path d="${track}" stroke="#7992aa" stroke-width="70"/>
      <path d="${track}" stroke="#172b42" stroke-width="62"/>
      <path d="${track}" stroke="#354b63" stroke-width="54"/>
      <path id="twin-rollers" d="${track}" stroke="#22374c" stroke-width="52" stroke-dasharray="4 20"/>
      <path d="M55 141l10 9-10 9m14-18 10 9-10 9m200-18 10 9-10 9m14-18 10 9-10 9" stroke="#9fb9d3" stroke-width="4"/>
      <path id="twin-arm" d="M456 150h78" stroke="#ffcb76" stroke-width="12" stroke-linecap="round"/>
    </g>
    <circle cx="456" cy="150" r="11" fill="#192636" stroke="#ffd895" stroke-width="4"/>
    <path d="M456 198V229" stroke="#7197b7" stroke-dasharray="4 4"/>
    <text x="456" y="258" text-anchor="middle">Diverter</text>
    ${sensor(180, 'S1 · Scan', 'scanner')}${sensor(420, 'S2 · Gate', 'reader')}
    <g clip-path="url(#tw-entry)">
      ${Array.from(
        LINE.manifest,
        (target, i) => `<g id="twin-p${i + 1}">
        <rect x="-29" y="-25" width="58" height="50" rx="7" fill="#081623" stroke-width="4"/>
        <rect x="-25" y="-21" width="50" height="42" rx="4" fill="${tint[target]}"/>
        <path d="M-22 -18h44M-22 18h44" stroke="#071b38" stroke-opacity=".3" stroke-width="2"/>
        <text text-anchor="middle" y="8" fill="#0b2238">${i + 1}${target}</text>
      </g>`,
      ).join('')}
    </g>
    ${['A', 'H', 'B']
      .map(
        (
          route,
          i,
        ) => `<g transform="translate(719 ${46 + i * 104})" fill="${tint[route]}" text-anchor="middle">
      <rect x="-44" y="-37" width="88" height="74" rx="9" fill="#0b192c" stroke="${tint[route]}" stroke-width="3"/>
      <text y="-6">${routes[route]}</text>
      <text id="twin-bin-${route}" y="23" fill="white">0</text>
    </g>`,
      )
      .join('')}
  </svg>`;
}

// Positions follow the trace, never a second simulation or a CSS animation.
function place(node, p, at) {
  const incoming = at - p.scanAt;
  const progress = (at - p.divertAt) / (p.exitAt - p.divertAt);
  const x = progress <= 0 ? 180 + 0.12 * incoming : 456 + 228 * progress;
  const y = 150 + { A: -104, B: 104, H: 0 }[p.route] * Math.min(1, Math.max(0, (x - 456) / 160));
  const visible = x > -14 && at < p.exitAt;
  node.setAttribute('visibility', visible ? 'visible' : 'hidden');
  if (!visible) return;
  node.setAttribute('transform', `translate(${x} ${y})`);
  const ring = p.outcome === 'wrong' ? '#ff8078' : tint[p.route];
  node.firstElementChild.setAttribute('stroke', at >= p.gateAt ? ring : 'none');
}

function describe(event, parcels) {
  const p = parcels[event.id - 1];
  switch (event.kind) {
    case 'scan':
      return p.messageAt === null
        ? `Scanner missed parcel ${p.id}.`
        : `Scan ${parcelName(p)} sent.`;
    case 'receive':
      return `Scan ${parcelName(p)} ${event.expired ? 'expired and was discarded' : 'arrived'}.`;
    case 'gate':
      return p.source === null
        ? `Parcel ${p.id} has no eligible scan. Hold for review.`
        : `Parcel ${p.id} uses scan ${p.source} → ${p.route}${p.outcome === 'wrong' ? ', expected ' + p.target : ''}.`;
    case 'divert':
      return `Diverter sends parcel ${p.id} to ${routes[p.route]}.`;
    case 'exit':
      return `Parcel ${p.id} reached ${routes[p.route]}${p.outcome === 'wrong' ? ' in error' : ''}.`;
  }
}

function analysis(run) {
  const p = run.parcels[run.scenario.parcel - 1];
  const next = run.parcels[p.id];
  if (run.scenario.fault === 'none')
    return 'All eight scans arrive in order before their deadlines.';
  if (p.messageAt === null)
    return `No scan for parcel ${p.id}. ID matching holds this parcel and preserves the remaining sequence.`;
  if (p.messageAt > p.gateAt)
    return `Scan ${p.id} misses its deadline by ${p.messageAt - p.gateAt} ms. ID matching holds parcel ${p.id} and discards its late scan.`;
  if (next && next.messageAt < p.messageAt)
    return `Scan ${next.id} arrives at ${time(next.messageAt)}, ahead of scan ${p.id} at ${time(p.messageAt)}. Both meet the gate deadline at ${time(p.gateAt)}.`;
  return `Scan ${p.id} arrives in order at ${time(p.messageAt)} and meets its ${time(p.gateAt)} deadline.`;
}

function markup() {
  return `<div class="page-title">
    <div><div class="kicker">Digital twin · Browser simulation</div><h1>Conveyor sorter</h1>
      <p>Follow eight parcels through a diverter. See how one late scan can send two parcels to the wrong bin.</p></div>
    <div class="row wrap">
      <input id="twin-file" type="file" accept=".json,application/json" hidden>
      <button data-twin="import" type="button">${icon('fileup', 16)}Import JSON</button>
      <button data-twin="export" class="blue" type="button">${icon('download', 16)}Export scenario</button>
    </div>
  </div>
  <p id="twin-notice" role="status"></p>
  <div class="tw-main">
    <section class="tw-stage" aria-label="Sorting line" tabindex="-1">
      <div class="row spread wrap"><h2 id="twin-title"></h2><span id="twin-clock"></span></div>
      ${conveyor()}
      <div class="row wrap spread tw-key"><span>Label = ID + target bin</span><span id="twin-queue"></span></div>
      <div id="twin-event" aria-live="polite" aria-atomic="true"></div>
      <div class="tw-player">
        <input type="range" id="twin-seek" min="0" step="1" aria-label="Playback time in milliseconds">
        <div class="row spread wrap">
          <div class="row">
            <button type="button" data-twin="play">Play</button>
            <button type="button" data-twin="prev" aria-label="Previous event">${icon('left')}</button>
            <button type="button" data-twin="next" aria-label="Next event">${icon('left')}</button>
            <select id="twin-speed" aria-label="Playback speed">
              <option value="0.25">¼×</option><option value="0.5">½×</option>
              <option value="1" selected>1×</option><option value="2">2×</option>
            </select>
          </div>
          <button type="button" data-twin="issue">First issue</button>
        </div>
      </div>
    </section>
    <section class="block tw-config">
      <div class="row spread"><h2>Line setup</h2><button type="button" class="plain" data-twin="reset">Reset</button></div>
      <label>Match scans by<select id="twin-policy">
        <option value="fifo">Arrival order (FIFO)</option><option value="tracked">Parcel ID</option>
      </select></label>
      <div class="tw-pair">
        <label>Fault<select id="twin-fault">
          <option value="delay">Scan delay</option><option value="outage">Missed scan</option><option value="none">No fault</option>
        </select></label>
        <label>Parcel<select id="twin-parcel">
          ${Array.from(LINE.manifest, (v, i) => `<option value="${i + 1}">${i + 1} → ${v}</option>`).join('')}
        </select></label>
      </div>
      <label for="twin-delay">Extra delay <output id="twin-lag" for="twin-delay"></output>
        <input id="twin-delay" type="range" min="0" max="4000" step="1"></label>
      <label for="twin-spacing">Parcel spacing <output id="twin-gap" for="twin-spacing"></output>
        <input id="twin-spacing" type="range" min="800" max="1600" step="1"></label>
      <p class="tiny">Scans take 120 ms to arrive. The gate reads each parcel ID 2,000 ms after the scan.</p>
      <div class="tw-score">
        <span>Full run</span>
        <strong><span id="twin-correct"></span> correct</strong>
        <strong><span id="twin-wrong"></span> wrong</strong>
        <strong><span id="twin-held"></span> held</strong>
      </div>
    </section>
  </div>
  <section class="block tw-results">
    <h2>Compare routing policies</h2>
    <p id="twin-analysis"></p>
    <div id="twin-rows"></div>
    <p class="tiny">Select a parcel to inspect its gate decision. Each cell shows the intended bin and actual route. Hold sends the parcel for review.</p>
  </section>
  <section class="block tw-study" aria-label="Host C comparison and example">
    <div id="twin-study">Loading the recorded host C study…</div>
    <div class="row spread wrap">
      <div><strong>Try a scan that arrives 1 ms late</strong>
        <p>Load the same browser scenario at parcel 3’s gate decision.</p></div>
      <div class="row wrap">
        <button type="button" data-twin="wrong">FIFO · 2 wrong</button>
        <button type="button" data-twin="hold">Parcel ID · 1 held</button>
      </div>
    </div>
  </section>
  <details class="block tw-notes">
    <summary>How the model works</summary>
    <p>Arrival order takes the oldest waiting scan. Parcel ID uses only a matching scan and discards messages received after the deadline. A controller with no eligible scan sends the parcel to Hold.</p>
    <p>The parcel reaches the diverter 300 ms after the gate decision. Travel from the diverter to any bin takes 1,600 ms. Simultaneous deliveries keep scan order and precede gate decisions. Step buttons move through distinct event times.</p>
    <p>This deterministic model assumes a reliable ID sensor, constant belt speed and a working actuator. It simulates one delayed or missing scan. It makes no hardware measurements and runs no QNX code. Exported JSON contains only the scenario settings.</p>
  </details>`;
}

function comparison(run) {
  const { scenario, stats, parcels } = run;
  return `<div class="tw-row">
    <div><strong>${policyNames[scenario.policy]}</strong><p>${stats.correct} correct · ${stats.wrong} wrong · ${stats.held} held</p></div>
    <div class="tw-cells">${parcels
      .map(
        (
          p,
        ) => `<button type="button" data-policy="${scenario.policy}" data-parcel="${p.id}" data-outcome="${p.outcome}"
      aria-label="${policyNames[scenario.policy]}, parcel ${p.id}, expected ${p.target}, routed to ${routes[p.route]}, ${p.outcome}">
      <span>P${p.id}</span>${p.target}→${routes[p.route]}</button>`,
      )
      .join('')}</div>
  </div>`;
}

export function mountTwin({ main, scenario = DEFAULT_LINE, study }) {
  const root = document.createElement('section');
  root.className = 'twin';
  root.innerHTML = markup();
  main.replaceChildren(root);
  const field = (name) => root.querySelector('#twin-' + name);
  const action = (name) => root.querySelector(`[data-twin="${name}"]`);
  const boxes = Array.from(LINE.manifest, (_, i) => field('p' + (i + 1)));
  const seek = field('seek');
  const play = action('play');
  let run,
    at = 0,
    frameId,
    eventAt,
    issue;

  function draw(position) {
    at = Math.max(0, Math.min(run.duration, Math.round(position)));
    seek.value = at;
    field('clock').textContent = time(at) + ' / ' + time(run.duration);
    field('rollers').setAttribute('stroke-dashoffset', -0.12 * at);
    for (const p of run.parcels) place(boxes[p.id - 1], p, at);
    const frame = lineFrame(run, at);
    action('prev').disabled = at === 0;
    action('next').disabled = at === run.duration;
    if (eventAt === frame.events[0].at) return;
    eventAt = frame.events[0].at;
    for (const [route, count] of Object.entries(frame.bins))
      field('bin-' + route).textContent = count;
    const choice = frame.command?.route ?? 'H';
    field('arm').setAttribute('transform', `rotate(${{ A: -33, B: 33, H: 0 }[choice]} 456 150)`);
    field('arm').setAttribute(
      'stroke',
      frame.command?.outcome === 'wrong' ? '#ff8078' : tint[choice],
    );
    field('scanner').setAttribute(
      'color',
      frame.events.some((e) => e.kind === 'scan' && run.parcels[e.id - 1].messageAt === null)
        ? '#ff8078'
        : '#88f2d7',
    );
    field('queue').textContent =
      'Waiting scans · ' +
      (frame.queue.map((id) => parcelName(run.parcels[id - 1])).join('  ') || 'Empty');
    field('event').textContent = frame.events.map((e) => describe(e, run.parcels)).join(' ');
    field('event').dataset.outcome = frame.events.find((e) => e.kind === 'gate')
      ? frame.command.outcome
      : '';
    for (const cell of root.querySelectorAll('[data-parcel]')) {
      cell.setAttribute(
        'aria-current',
        String(
          cell.dataset.policy === run.scenario.policy &&
            Number(cell.dataset.parcel) === frame.command?.id,
        ),
      );
    }
  }

  function pause() {
    if (frameId != null) cancelAnimationFrame(frameId);
    frameId = null;
    play.textContent = 'Play';
    field('event').setAttribute('aria-live', 'polite');
  }

  function start() {
    if (at === run.duration) draw(0);
    let previous = performance.now(),
      clock = at;
    play.textContent = 'Pause';
    field('event').setAttribute('aria-live', 'off');
    function advance(now) {
      if (!root.isConnected) return pause();
      clock += Math.max(0, now - previous) * Number(field('speed').value);
      previous = now;
      draw(clock);
      if (at === run.duration) pause();
      else frameId = requestAnimationFrame(advance);
    }
    frameId = requestAnimationFrame(advance);
  }

  function load(input, position = 0) {
    const config = validateLine(input);
    pause();
    field('notice').textContent = '';
    const runs = Object.keys(policyNames).map((policy) => simulateLine({ ...config, policy }));
    run = runs.find((model) => model.scenario.policy === config.policy);
    field('rows').innerHTML = runs.map(comparison).join('');
    field('analysis').textContent = analysis(run);
    field('title').textContent = 'Line 01 · ' + policyNames[config.policy];
    field('policy').value = config.policy;
    field('fault').value = config.fault;
    field('parcel').value = config.parcel;
    field('parcel').disabled = config.fault === 'none';
    field('delay').value = config.delayMs;
    field('delay').disabled = config.fault !== 'delay';
    field('lag').textContent = config.fault === 'delay' ? config.delayMs + ' ms' : 'Off';
    field('spacing').value = config.spacingMs;
    field('gap').textContent = config.spacingMs + ' ms';
    for (const [key, value] of Object.entries(run.stats)) field(key).textContent = value;
    issue = run.parcels.find((p) => p.outcome !== 'correct');
    action('issue').disabled = !issue;
    action('issue').textContent = issue ? 'First issue · P' + issue.id : 'No issues';
    seek.max = run.duration;
    eventAt = null;
    draw(position);
  }

  for (const [name, key] of Object.entries({
    policy: 'policy',
    fault: 'fault',
    parcel: 'parcel',
    delay: 'delayMs',
    spacing: 'spacingMs',
  })) {
    const control = field(name);
    control.addEventListener(control.type === 'range' ? 'input' : 'change', () => {
      const value = typeof run.scenario[key] === 'number' ? Number(control.value) : control.value;
      load({ ...run.scenario, [key]: value }, at);
    });
  }
  seek.addEventListener('input', () => {
    pause();
    draw(Number(seek.value));
  });

  const file = field('file');
  file.addEventListener('change', async () => {
    const selected = file.files[0];
    if (!selected) return;
    file.value = '';
    try {
      if (selected.size > 32768) throw Error('Choose a scenario under 32 KiB.');
      const input = JSON.parse(await selected.text());
      load(input);
      field('notice').textContent = 'Scenario loaded. Both policies were simulated again.';
    } catch (error) {
      field('notice').textContent =
        error instanceof SyntaxError ? 'Invalid JSON. Check your scenario file.' : error.message;
    }
  });

  root.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button || button.disabled) return;
    const { twin, policy, parcel } = button.dataset;
    if (twin === 'play') return frameId == null ? start() : pause();
    pause();
    if (parcel) {
      load({ ...run.scenario, policy }, run.parcels[Number(parcel) - 1].gateAt);
      root.querySelector('.tw-stage').focus();
      return;
    }
    switch (twin) {
      case 'prev':
        return draw(run.events.findLast((e) => e.at < at)?.at ?? 0);
      case 'next':
        return draw(run.events.find((e) => e.at > at)?.at ?? run.duration);
      case 'issue':
        return draw(issue.gateAt);
      case 'wrong':
      case 'hold':
        load({ ...lateScan, policy: twin === 'hold' ? 'tracked' : 'fifo' });
        draw(run.parcels[lateScan.parcel - 1].gateAt);
        root.querySelector('.tw-stage').focus();
        return;
      case 'reset':
        return load(DEFAULT_LINE);
      case 'import':
        return file.click();
      case 'export': {
        const link = document.createElement('a');
        link.download = 'conveyor-scenario.json';
        link.href = URL.createObjectURL(
          new Blob([JSON.stringify(run.scenario, null, 2) + '\n'], { type: 'application/json' }),
        );
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 10000);
      }
    }
  });
  load(scenario);
  const controller = new AbortController();
  showStudy(field('study'), study, controller.signal);
  return () => {
    controller.abort();
    pause();
  };
}

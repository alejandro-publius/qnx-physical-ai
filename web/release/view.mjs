import { candidate, measure, recipe, study, timing } from './model.mjs';

const $ = id => document.getElementById(id);
const headers = { 'x-qnx-hub': document.querySelector('[name=hub-session]').content };
const view = $('view');
let data, page, small = false, current = 4, boot = 0, budget = 100, mode = 1;
let device = 'monitor', scenario = 'incident';

async function load(path) {
  const response = await fetch('/api/replay' + path, { headers });
  if (!response.ok) throw Error('The recorded inputs could not be verified. Check the source files and reload.');
  return response;
}
function download(file, blob) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = file;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 3000);
}
$('kit').onclick = async () => {
  try {
    download('QNX-Release-Replay.zip', await (await load('/kit')).blob());
    $('status').textContent = 'Unzip the kit and open README.md to repeat the tests.';
  } catch (e) { $('status').textContent = e.message; }
};

function title(label, heading, body) {
  return '<div class="intro"><div class="kicker">' + label + '</div><h1>' + heading +
    '</h1><p>' + body + '</p></div>';
}
function note(label, title, text, action = '') {
  return '<div class="note"><strong>' + label + '</strong><h2>' + title + '</h2><p>' + text + '</p>' + action + '</div>';
}
function pill(key, value, label, selected) {
  return '<button data-' + key + '="' + value + '" aria-pressed="' + selected + '">' + label + '</button>';
}
function bootChoice() {
  return '<div class="choices">' + data.boots.map((_, i) => pill('boot', i, 'Boot ' + (i+1), boot === i)).join('') + '</div>';
}
function citation() {
  return '<p class="source">QNX 8.0.0 · x86_64 · QEMU &nbsp; / &nbsp; Recorded Dec 11, 2026 PT &nbsp; / &nbsp; SHA-256 <code>' +
    data.boots[boot].digest.slice(0,12) + '…</code> &nbsp; / &nbsp; Full logs in the test kit.</p>';
}
function sign() {
  const run = data.boots[boot];
  const { shortest, masked, failing } = study(run.events);
  const indices = small ? shortest.indices : run.events.map((_, i) => i);
  const old = small ? shortest.legacy : run.legacy;
  const fixed = small ? shortest.fixed : run.fixed;
  if (!indices.includes(current)) current = 4;
  const index = indices.indexOf(current);
  const [epoch, seq, value] = run.events[current];
  const bad = old[index] !== fixed[index];
  const board = (name, num, label, error) => '<section class="sign' + (error ? ' error' : '') +
    '"><div><span class="signname">' + name + '</span><span class="station">Platform</span><span class="signal">' +
    label + '</span></div><b>' + String(num).padStart(2,'0') + '</b></section>';
  let message = bad ? 'A delayed message from generation 1 arrived after generation 2. The old receiver let it replace a newer assignment.' :
    current === 6 ? 'This update reuses the same generation and sequence with a different value. Both receivers keep 13.' :
    current === 7 ? 'Both signs show 14. A test of the final platform alone would miss the incorrect instruction at message 5.' :
    current === 5 ? 'The next current message repairs the display, hiding the earlier problem from a final-value test.' :
    'Both receivers accept this update. Select message 5 to inspect the delayed assignment.';
  const steps = indices.map((i, j) => '<button class="tick' + (old[j] !== fixed[j] ? ' fault' : '') +
    '" data-step="' + i + '" aria-label="Message ' + (i+1) + ', original ' + old[j] + ', corrected ' + fixed[j] +
    '" aria-pressed="' + (i === current) + '"><span>' + (i+1) + '</span><b>' + old[j] +
    '</b><b>' + fixed[j] + '</b></button>').join('');
  view.innerHTML = title('Mobility &nbsp; / &nbsp; Recorded QNX messages', 'Both signs finish at 14.',
    'Only one showed the right platform throughout the trip. Step through the replies and keep the smallest test that catches the error.') +
    '<div class="layout"><div class="panel"><div class="rail"><h2>' + (small ? 'Three-message replay' : 'Station display') +
    '</h2>' + (small ? '<span class="tag">Host model</span>' : bootChoice()) +
    '</div><div class="boards">' +
    board('Original', old[index], bad ? 'Stale assignment' : 'Matches reference', bad) +
    board('Corrected', fixed[index], bad ? 'Held last valid sign' : 'Matches reference', false) +
    '</div><div class="timeline"><div class="labels"><span>Message</span><b>Original</b><b>Corrected</b></div>' + steps +
    '</div><div class="rail bottom"><button id="reduce">' + (small ? 'Restore full recording' : 'Reduce to 3 messages') +
    '</button><button id="fault">Jump to fault ↗</button></div></div><aside>' +
    note('Message ' + (current+1) + ' &nbsp; / &nbsp; Input ' + value, 'Generation ' + epoch + ' · Update ' + seq, message) +
    note('Host analysis', masked + ' failures end correctly',
      'The original fails ' + failing + ' of 255 ways to keep messages in order. Looking at the final answer catches only ' +
      (failing-masked) + '. The corrected receiver passes all 255.') +
    '<p><button id="guard">Download 3-message test</button></p>' +
    '<p><a href="/receiver.html">Test six more receiver faults →</a></p>' +
    '<p><a href="/#workflow/mailbox-pair/1.0.0">Inspect the QNX mailbox release →</a></p>' +
    '</aside></div>' + (small ? '<p class="source">Derived from messages 4–6. Only the full eight-message trace ran on the recorded guest.</p>' : citation()) +
    '<details><summary>Check another receiver’s eight replies</summary><p>Paste one platform number per line, or separate them with spaces. This compares values only. No program is uploaded.</p>' +
    '<div class="entry"><input id="answers" aria-label="Receiver replies" value="' + run.legacy.join(' ') + '" maxlength="128">' +
    '<button id="verify">Check replies</button><button id="use">Try corrected</button></div><p id="result" role="status"></p></details>';
  $('guard').onclick = async () => {
    const response = await fetch('/api/guard',{headers});
    if (!response.ok) { $('status').textContent='Reload the page to download the test.'; return; }
    download('guard.mjs',await response.blob());
  };
  $('fault').onclick = () => { current = 4; render('fault'); };
  $('reduce').onclick = () => { small = !small; current = 4; render('reduce'); };
  $('verify').onclick = () => {
    try {
      const r = candidate($('answers').value.trim().split(/\s+/).join('\n') + '\n', run.fixed);
      $('result').textContent = r.passed ? 'Pass · All eight replies match.' :
        'Fail · Reply ' + r.reply + ' returned ' + r.observed + '. Expected ' + r.expected + '.';
    } catch { $('result').textContent = 'Enter exactly eight numbers from 0 through 99.'; }
  };
  $('use').onclick = () => { $('answers').value = run.fixed.join(' '); $('verify').click(); };
}

function monitor() {
  const { held, sample } = data.twins[device][scenario];
  const bad = held.filter(Boolean).length;
  const labels = {monitor: 'Bedside monitor', robot: 'Lab robot', scanner: 'Scanner', sequencer: 'Sequencer'};
  view.innerHTML = title('Medical &amp; life sciences &nbsp; / &nbsp; Synthetic playback', 'Would you trust this update?',
    'A familiar number can arrive from the wrong connection. Check the source and sequence before displaying it.') +
    '<div class="layout"><div class="panel"><div class="rail"><select aria-label="Instrument" id="device">' +
    Object.entries(labels).map(([id,text]) => '<option value="' + id + '"' + (device === id ? ' selected' : '') + '>' + text + '</option>').join('') +
    '</select><div class="choices">' + ['clean','incident','burst'].map((s,i) =>
      pill('scenario',s,['Clean','Fault','Burst'][i],scenario === s)).join('') +
    '</div><div class="counter"><b>' + (120-bad) + '<small> / 120</small></b><span>Updates accepted</span></div>' +
    '<div class="dots" aria-hidden="true">' + held.map(withheld => '<i class="' + (withheld?'hold':'') + '"></i>').join('') +
    '</div><div class="rail bottom"><b>' + bad + ' withheld</b><a href="/twins.html#' + device + '">Open 3D twin ↗</a></div></div>' +
    '<aside>' + note('Frame ' + sample.expectedSeq, labels[device], sample.detail) +
    note('Receiver rule', 'Check identity first', 'Expected ' + sample.expectedSource + ' / ' + sample.expectedSeq +
      '. Received ' + (sample.observedSource ? sample.observedSource + ' / ' + sample.observedSeq : 'nothing') +
      '. The test kit independently verifies the replay in C.') + '</aside></div>' +
    '<p class="source">Fictional display stream · Seed 42 · No device, patient or biological inputs. Held frames are shown in orange.</p>';
  $('device').onchange = e => { device = e.target.value; render('device'); };
}

function light() {
  const trace = data.light[mode], reading = measure(trace);
  const hex = values => values.map(v => v.toString(16).toUpperCase().padStart(2, '0')).join(' ');
  view.innerHTML = title('Sensor interface &nbsp; / &nbsp; Recorded chip data', 'The setting changes the reading.',
    'Switch between two public light sensor captures. The same conversion rule cannot be applied to both.') +
    '<div class="layout"><div class="panel"><div class="rail"><h2>BH1750</h2><div class="choices">' +
    pill('mode',0,'H / 69',mode===0) + pill('mode',1,'H2 / 254',mode===1) +
    '</div></div><div class="boards">' +
    '<div class="meter"><span>Fixed scale</span><b>' + reading.original + '</b>whole lux</div>' +
    '<div class="meter correct"><span>Recorded settings</span><b>' + reading.corrected.toFixed(2) + '</b>nominal lux</div></div>' +
    '<div class="code"><span>Configuration bytes</span><code>' + hex(trace.writes) + '</code><span>Reading</span><code>' +
    hex(trace.bytes) + ' &nbsp; / &nbsp; ' + reading.count + ' counts</code></div></div><aside>' +
    note('Compatibility', reading.compatible ? 'Default scale applies' : 'Different mode detected',
      reading.compatible ? 'Both results agree at whole-lux precision.' :
      'The recording uses H2 mode and a longer measurement time. Applying the default scale here overstates the light level.') +
    note('Reproduce', 'Check the raw capture', 'The kit includes decoded bytes. The full checkout also verifies the original capture hashes.',
      '<a href="https://github.com/sigrokproject/sigrok-dumps/tree/0ad13477abc959d37fc9a5acbd23901c371c9c76/i2c/rohm_bh1750" target="_blank" rel="noreferrer">See source recordings ↗</a>') +
    '</aside></div><p class="source">Public sigrok traces · Offline conversion only · No calibration or board test.</p>';
}

function ipc() {
  const run = data.boots[boot];
  const rows = run.report.results.map((r,i) => {
    const result = timing(r,budget*1000);
    const range = result.min === result.max ? result.min : result.min + '–' + result.max;
    const line = (name,v) => '<div class="stat"><span>' + name + '</span><meter min="0" max="260" value="' + (v/1000) +
      '" class="' + (v>budget*1000?'over':'') + '"></meter><b>' + (v/1000).toFixed(3) + ' µs</b></div>';
    return '<div class="timing"><div class="rail"><b>' + (i?'One-way pulse':'Message round trip') + '</b><span>' + range +
      ' over limit</span></div>' + line('p99',r.p99_ns) + line('Max',r.max_ns) + '</div>';
  });
  view.innerHTML = title('QNX native IPC &nbsp; / &nbsp; Recorded timing', 'When a passing p99 hides a miss.',
    'Test a budget against 500 message round trips and 500 pulse deliveries per boot. Each operation has its own timing distribution.') +
    '<div class="layout"><div class="panel"><div class="rail"><h2>Mailbox timing</h2>' + bootChoice() +
    '</div><div class="limit"><label for="limit">Budget <b>' + budget + ' µs</b></label><input type="range" id="limit" min="5" max="260" step="1" value="' + budget +
    '"></div>' + rows.join('') + '</div><aside>' + note('Read the evidence','How many were late?',
      'The 99th percentile is sample 495 in sorted order. If it passes but the maximum fails, between one and five samples were late. Only summary statistics were saved.') +
    note('Use in Hub', 'Keep this p99 budget', 'Export a recipe for a fresh QNX 8 runner. The budget applies to p99 only.',
      '<button id="recipe">Save recipe</button>') + '</aside></div>' + citation();
  $('limit').oninput = e => {
    budget = Number(e.target.value);
    const panel = view.querySelectorAll('.timing');
    // Keep the active slider in place so a drag continues uninterrupted.
    const values = run.report.results;
    view.querySelector('.limit b').textContent = budget + ' µs';
    panel.forEach((node,i) => {
      const r = values[i], result = timing(r, budget*1000);
      node.querySelector('.rail span').textContent = (result.min === result.max ? result.min : result.min + '–' + result.max) + ' over limit';
      node.querySelectorAll('meter').forEach(el => el.classList.toggle('over', el.value > budget));
    });
  };
  $('recipe').onclick = () => download('replay-' + budget + 'us.json',
    new Blob([JSON.stringify(recipe(budget*1000), null, 2) + '\n'], {type:'application/json'}));
}
const pages = {sign, monitor, light, ipc};
function render(focus) {
  const id = location.hash.slice(1);
  page = Object.hasOwn(pages, id) ? id : 'sign';
  document.querySelectorAll('nav a').forEach(a => {
    if (a.hash === '#' + page) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  pages[page]();
  if (focus) $(focus)?.focus({preventScroll:true});
}
view.addEventListener('click', e => {
  const button = e.target.closest('button');
  if (!button) return;
  const d = button.dataset;
  if ('boot' in d) boot = Number(d.boot);
  else if ('step' in d) current = Number(d.step);
  else if ('scenario' in d) scenario = d.scenario;
  else if ('mode' in d) mode = Number(d.mode);
  else return;
  const key = Object.keys(d)[0];
  render();
  view.querySelector('[data-' + key + '][aria-pressed=true]')?.focus({preventScroll:true});
});
try {
  data = await (await load('')).json();
  $('status').textContent = '';
  render();
  window.addEventListener('hashchange', () => render());
} catch (e) { $('status').textContent = e.message; }

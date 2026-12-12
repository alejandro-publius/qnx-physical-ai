import { compareAudits } from './audit.mjs';
import { compareTraces } from './traces.mjs';
import { icon } from './icons.mjs';
import { inspectResults } from './results.mjs';

const esc = (text) =>
  String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
const hex = (n) => '0x' + n.toString(16).padStart(2, '0').toUpperCase();
const names = ['Reset channels', 'Set mode 2', 'Set mode 1', 'Read mode 1', 'Wake channels'];
const source =
  'https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/blob/4d3db29046f3a732508f976bcb94970326838aba/pca9685-servo-controller/c/lib/pca9685.c';
const publicLink = (line, title) =>
  `<a href="${source}#L${line}" rel="noreferrer" target="_blank">${title} ${icon('external', 13)}</a>`;
const fmt = (n) => n.toLocaleString('en-US');
const link = (page, label) => `<a class="rv-link" href="#${page}">${label} ${icon('arrow', 15)}</a>`;

export function projectInputs(data) {
  return {
    demo: false,
    before: { name: data.refs?.[0].slice(0, 12) || 'Before', report: data.before },
    after: { name: data.refs?.[1].slice(0, 12) || 'After', report: data.after },
  };
}
function busPanel(bus) {
  return `<section class="rv-bench">
    <div class="rv-intro"><div><h2>What happens when a bus transfer fails?</h2>
    <p>We compiled the unchanged PCA9685 driver against a virtual I²C bus. Choose which startup transfer the bus rejected. Each selection replays a recorded host run.</p></div>
    <button id="review-export">${icon('download', 16)} Save six traces</button></div>
    <div class="rv-console">
      <div class="rv-cap"><strong>Startup sequence</strong><span>Host C · Virtual bus 1 · Address 0x40</span></div>
      <div class="rv-picks" role="group" aria-label="Rejected bus transfer">
      <button data-run="0">No fault</button>${names.map((label, i) => `<button data-run="${i + 1}">${i + 1}. ${label}</button>`).join('')}</div>
      <ol class="rv-wire" aria-label="Recorded bus operations"></ol>
      <div class="rv-metrics" role="status"></div>
    </div>
    <div id="review-observation"></div>
    <details><summary>What was tested?</summary>
      <p>The C driver returned an I/O error in all five injected cases. Rejecting transfer 1 returns early. Rejecting transfers 2–5 reaches a shared cleanup path. This shows a difference in the calls observed by the test double. It cannot establish a resource leak or the state of a physical bus.</p>
      <p>A separate sweep recorded ${fmt(bus.sweep.channelChecks)} channel checks. Each of the 16 channels received 4,096 pairs of complementary 12-bit values, both accepted and refused. Another ${bus.sweep.rejectedIndices} out-of-range indices were rejected before reaching the bus.</p>
      <p>Sleep calls are counted without delaying the program. This run used a host compiler, a byte register map and no physical board. ${publicLink(61, 'Read the upstream code')}</p>
    </details>
  </section>`;
}

function wireBus(root, bus, jsonFile) {
  const keys = root.querySelectorAll('[data-run]');
  function play(i) {
    const run = bus.runs[i];
    for (const button of keys)
      button.setAttribute('aria-pressed', String(Number(button.dataset.run) === i));
    root.querySelector('.rv-wire').innerHTML = names
      .map((label, k) => {
        const tx = run.transfers[k],
          state = !tx ? 'Skipped' : tx.ok ? 'Accepted' : 'Rejected';
        const value = tx?.bytes.map(hex).join(' ') || 'No data';
        return `<li data-state="${state}"><span>${k + 1}. ${label}</span>
       <b>${state}</b><code>${tx ? esc(tx.op) + ' ' + hex(tx.reg) : '—'}</code>
       <small>${value}</small></li>`;
      })
      .join('');
    root.querySelector('.rv-metrics').innerHTML = [
      ['Return value', esc(run.result)],
      ['Transfers', run.transfers.length + ' / 5'],
      ['Cleanup calls', run.cleanupCalls],
      ['Bus field', run.busField],
    ]
      .map(([label, value]) => `<div>${label}<strong>${value}</strong></div>`)
      .join('');
    root.querySelector('#review-observation').innerHTML =
      i === 0
        ? `<h3>All five transfers succeeded.</h3><p>Initialization returned OK and retained bus 1. Compare a failed first transfer with a failed second transfer.</p>`
        : i === 1
          ? `<h3>The first error ends initialization immediately.</h3><p>The driver returns EIO before the remaining four transfers. It leaves the bus field at 1 and the test double sees no cleanup call. ${publicLink(74, 'Inspect lines 74–77')}</p>`
          : `<h3>The driver reaches the shared cleanup path.</h3><p>The bus rejected transfer ${i}. The driver attempted all five transfers, called cleanup once and set the bus field to −1. ${i === 4 ? 'The unsuccessful read supplied no data. The final write used 0x00. ' : ''}${publicLink(101, 'Inspect lines 101–105')}</p>`;
  }
  for (const button of keys) button.onclick = () => play(Number(button.dataset.run));
  root.querySelector('#review-export').onclick = () => jsonFile('pca9685-host-traces.json', bus);
  play(1);
}

export function campaignNote({ summary, reports }) {
  const ready = summary.preflight.status === 'pass';
  const who =
    summary.target === 'host'
      ? 'Host only'
      : (ready ? 'Reported QNX ' : 'Requested QNX ') + summary.target;
  const count = Object.keys(reports).length;
  return `${who} · ${ready ? summary.status : 'preflight incomplete'} · ${count} of ${summary.checks.length} reports present. ${ready ? 'Checked the manifest and available reports. The machine is unauthenticated.' : 'No execution confirmed.'}`;
}

export function evidence(data) {
  const extra = [];
  if (data.logs) {
    const { new: added, repeated, missing } = data.logs.delta;
    const partial = data.logs.before.skipped + data.logs.after.skipped > 0;
    extra.push(`<section><h3>Build diagnostics</h3>
      ${partial ? `<p><strong>Partial comparison.</strong> Long lines skipped before and after · ${data.logs.before.skipped} and ${data.logs.after.skipped}. A skipped line may contain a missing diagnostic.</p>` : ''}
      <p>${added} new · ${repeated} repeated · ${missing} no longer seen. Raw logs and paths were omitted. The build outcome is unknown.</p>
      <button id="review-diagnostics">Download redacted findings</button></section>`);
  }
  if (data.pair) {
    const { before, after } = compareTraces(data.pair.before, data.pair.after);
    extra.push(
      `<section><h3>Recorded display values</h3><p>${before.mismatches.length} mismatches before and ${after.mismatches.length} after across ${before.actual.length} identical inputs. CSV observations are supplied by the reviewer.</p><button id="review-events">Inspect event values</button></section>`,
    );
  }
  if (data.campaign)
    extra.push(
      `<section><h3>Included test run</h3><p id="review-verified" role="status">Checking reports…</p>${link('results', 'Inspect each check')}</section>`,
    );
  return extra.length
    ? `<h2>Additional evidence</h2><p>These files accompany the review. Their connection to a particular commit is supplied by the author.</p><div class="rv-extra">${extra.join('')}</div>`
    : '';
}

export function mountReview({
  main,
  project,
  bus,
  example,
  jsonFile,
  openBuilder,
  openAudit,
  openTraces,
  pins,
}) {
  const { before, after, refs, title } = project;
  const delta = compareAudits(before, after);
  const rows = delta.added.slice(0, 5);
  const deps = delta.dependencies;
  const root = document.createElement('div');
  root.className = 'rv';
  root.innerHTML = `<div class="page-title"><div><h1>${esc(title)}</h1>
    <p>${example ? 'Public source comparison' : 'Project review'} · ${refs ? esc(refs[0].slice(0, 12)) + ' → ' + esc(refs[1].slice(0, 12)) : 'Two source folders'}</p></div>
    <div class="row wrap"><button id="review-audit" class="blue">Inspect source changes ${icon('arrow', 15)}</button>
    ${after.recipe ? '<button id="review-builder">Build suggested workflow</button>' : ''}</div></div>
    <section class="rv-summary">
      <div><strong>${before.summary.files} → ${after.summary.files}</strong>Files scanned</div>
      <div><strong>${delta.added.length} new</strong>${delta.retained} retained · ${delta.removed.length} gone</div>
      <div><strong>${deps.changed.length} changed</strong>Dependency constraints</div>
      <div><strong>${delta.incomplete ? 'Partial' : 'Static'}</strong>Target compatibility unknown</div>
    </section>
    ${delta.incomplete ? '<p class="alert">One or both scans are incomplete. Inspect skipped paths and limits before interpreting this comparison.</p>' : ''}
    <section class="rv-findings"><h2>${example ? 'A new hardware dependency' : 'New findings'}</h2>
    ${
      rows
        .map(
          (f) => `<div><div><code>${esc(f.path)}:${f.line}</code>
    <p>${example ? 'The controller uses rpi_i2c.h. A source match identifies where to test. The experiment below shows what this driver did on a virtual bus.' : esc(f.detail)}</p></div>
    ${example ? publicLink(47, 'Open line 47') : `<b>${esc(f.label)}</b>`}</div>`,
        )
        .join('') ||
      '<p>No new findings in the scanned files. A build and a target run can reveal behavior outside the static checks.</p>'
    }
    ${delta.added.length > rows.length ? `<p>Open the full comparison to see ${delta.added.length - rows.length} more.</p>` : ''}
    </section>
    ${example ? busPanel(bus) : evidence(project)}
    <div class="rv-next"><h2>Continue the review</h2><p>${example ? 'Bring your own project as a folder or GitHub source ZIP. Test a recorded output against an expected sequence, or check the digests and verdicts in a run.' : 'Your project data is embedded in this file. Review names, relative paths, package details and any attached observations before sharing. Other Hub examples are separate from your results.'}</p>
    <div class="row wrap">${link('studio', 'Open Hardware lab')}${link('audit', 'Check a project')}${link('build', 'Read a build log')}${link('traces', 'Compare traces')}${link('results', 'Check a test run')}</div>
    <details><summary>Review files and revision IDs</summary>
      ${refs ? `<code>${esc(refs[0])}<br>${esc(refs[1])}</code>` : ''}
      <button id="review-download">Download source comparison</button>
      <p>To generate a standalone review from a Hub checkout, run</p>
      <pre>node scripts/demo.mjs --before old --after new --out review.html</pre>
    </details></div>`;
  main.replaceChildren(root);
  const $ = (s) => root.querySelector(s);
  $('#review-audit').onclick = openAudit;
  if (after.recipe) $('#review-builder').onclick = () => openBuilder(after.recipe);
  $('#review-download').onclick = () => jsonFile('project-diff.json', { refs, before, after, delta });
  if (example) wireBus(root, bus, jsonFile);
  if (project.pair) $('#review-events').onclick = openTraces;
  if (project.logs)
    $('#review-diagnostics').onclick = () => jsonFile('build-checks.json', project.logs);
  if (project.campaign) {
    const note = $('#review-verified');
    inspectResults(project.campaign, pins)
      .then((run) => {
        note.textContent = campaignNote(run);
      })
      .catch(() => {
        note.textContent = 'The attached reports failed verification. Open the test run for details.';
      });
  }
}

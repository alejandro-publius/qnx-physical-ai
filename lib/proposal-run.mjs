// A proposal is untrusted data. Verify both snapshots and any independently
// supplied starting pack before handing canonical JSON to the host runner.
import { impact, replayCoverage } from '../web/impact.mjs';
import { verifyPack } from '../web/pack.mjs';
import { diffPacks, verifyProposal } from '../web/proposal.mjs';
import { referenceRun } from './studio.mjs';
import { runPack } from './run-pack.mjs';

const hostKinds = new Set(['recipe', 'cases', 'replay']);

function checkRecipe(before, after, block) {
  if (after.samples < before.samples)
    block(`reduced samples from ${before.samples} to ${after.samples}`);
  for (const id of before.steps) {
    const limit = before.budgetNs[id],
      next = after.budgetNs[id];
    if (!after.steps.includes(id)) block(`removed the ${id} probe`);
    else if (limit !== undefined && next === undefined) block(`removed the ${id} p99 budget`);
    else if (next > limit) block(`relaxed the ${id} p99 budget from ${limit} to ${next} ns`);
  }
}

function checkCoverage({ before, after, kind, from }, blockers) {
  if (!before || before.sha256 === after?.sha256) return;
  const block = (message) => blockers.push(`Base ${kind} #${from + 1} — ${message}.`);
  if (!after) return block('removed this input and its coverage');
  if (kind === 'recipe') return checkRecipe(before.data, after.data, block);
  if (kind === 'replay' || kind === 'cases') {
    const stream = (item) => (kind === 'cases' ? item.data.release.scenario : item.data);
    const a = replayCoverage(stream(before)),
      b = replayCoverage(stream(after));
    for (const key of Object.keys(a)) {
      if (b[key] < a[key]) block(`reduced ${key} from ${a[key]} to ${b[key]}`);
    }
  }
}

async function runChecks(pack, side, blockers) {
  const report = await runPack(JSON.stringify(pack), pack.sha256);
  for (const row of report.results) {
    if (row.status === 'incomplete' || row.status === 'fail')
      blockers.push(`${side} #${row.index} (${row.name}) — ${row.message}`);
  }
  return report;
}

function checkReproducers({ base, head, changes, blockers }) {
  for (const { from, to } of changes) {
    const before = base.results[from],
      after = head.results[to];
    if (!before?.pairs || !after?.pairs) continue;
    for (const [consumer, pair] of Object.entries(before.pairs)) {
      if (!pair.legacy.passed && after.pairs[consumer].legacy.passed)
        blockers.push(
          `Head #${to + 1} (${after.name}) lost the legacy ${consumer} mismatch seen at base event ${pair.legacy.firstMismatch}.`,
        );
    }
  }
}

export async function reviewProposal(input, { run = false, base } = {}) {
  const proposal = await verifyProposal(input);
  if (base !== undefined && (await verifyPack(base)).sha256 !== proposal.base.sha256)
    throw Error(
      'The trusted base pack does not match this proposal. Review a merge against the current pack.',
    );
  const rows = diffPacks(proposal.base, proposal.head);
  const studio = rows.some((row) => row.kind === 'device') ? referenceRun() : undefined;
  const blockers = [],
    warnings = [];
  if (base === undefined)
    warnings.push('Both snapshots came from the proposal. Verify the base independently.');
  if (rows.some((row) => !hostKinds.has(row.kind)))
    warnings.push(
      'Review models and device recordings separately. Host checks cannot validate those observations.',
    );
  const changes = rows.map((row) => {
    checkCoverage(row, blockers);
    const { kind, change, from, to, before, after } = row;
    return { kind, change, from, to, impact: impact(before, after, studio) };
  });
  const metadata = ['title', 'author', 'notes']
    .filter((field) => proposal.base[field] !== proposal.head[field])
    .map((field) => ({ field, before: proposal.base[field], after: proposal.head[field] }));
  const report = {
    schema: 'qnx-hub/proposal-review-v1',
    proposalSha256: proposal.sha256,
    baseSha256: proposal.base.sha256,
    headSha256: proposal.head.sha256,
    basePinned: base !== undefined,
    summary: proposal.summary,
    author: proposal.author,
    scope: run
      ? 'Host C checks only. Models and recordings are observations. No QNX target or physical devices.'
      : 'Dry review of inputs, models and recordings only. No host C or QNX checks ran.',
    status: 'dry-run',
    blockers,
    warnings,
    metadata,
    changes,
    base: null,
    head: null,
  };
  if (!run) return report;

  // Run sequentially to avoid competing for CPU during timing probes. Only
  // declared budgets gate timings. A single p99 difference is descriptive.
  report.base = await runChecks(proposal.base, 'Base', blockers);
  report.head = await runChecks(proposal.head, 'Head', blockers);
  checkReproducers(report);
  if (report.base.counts.incomplete || report.head.counts.incomplete) report.status = 'incomplete';
  else if (blockers.length) report.status = 'fail';
  else if (report.head.counts.pass) report.status = 'pass';
  else report.status = 'observed';
  return report;
}

// Keep contributor text inside literal spans, even if it includes Markdown
// headings, links, backticks, table delimiters or several lines.
function literal(value) {
  const content = String(value).replaceAll('\n', ' ↵ ').replaceAll('|', '\\|');
  const ticks = '`'.repeat(1 + Math.max(0, ...(content.match(/`+/g) ?? []).map((run) => run.length)));
  return ticks + ' ' + content + ' ' + ticks;
}

function evidence(row) {
  if (!row) return '—';
  let detail = row.message;
  if (row.report) {
    const timings = row.report.results.map(
      (probe) =>
        `${probe.id} ${probe.p99_ns}` + (probe.budgetNs === null ? '' : ` (limit ${probe.budgetNs})`),
    );
    detail = `${row.report.samples} samples, p99 in ns · ${timings.join(', ')}. ${detail}`;
  }
  return `**${row.status}** · ${row.source} · ${literal(row.name)} ${literal(detail)}`;
}

export function markdown(report) {
  const verdict = {
    'dry-run': 'Dry review',
    pass: 'Host checks passed',
    fail: 'Checks blocked',
    incomplete: 'Incomplete evidence',
    observed: 'Observations only · review required',
  }[report.status];
  const lines = [
    `# QNX Hub proposal · ${verdict}`,
    '',
    report.scope,
    '',
    `${literal(report.summary)} by ${literal(report.author)}`,
    '',
    `- Proposal SHA-256 ${literal(report.proposalSha256)}`,
    `- Base SHA-256 ${literal(report.baseSha256)} (${report.basePinned ? 'pinned' : 'unconfirmed'})`,
    `- Head SHA-256 ${literal(report.headSha256)}`,
  ];
  for (const [label, items] of [
    ['Blockers', report.blockers],
    ['Review notes', report.warnings],
  ]) {
    if (items.length) lines.push('', '## ' + label, '', ...items.map((item) => '- ' + literal(item)));
  }
  for (const { field, before, after } of report.metadata)
    lines.push('', `**Pack ${field}** ${literal(before)} → ${literal(after)}`);
  lines.push('', '## Changed inputs');
  for (const { kind, change, from, to, impact } of report.changes) {
    if (change === 'unchanged') continue;
    const index = (i) => (i === null ? '—' : '#' + (i + 1));
    lines.push(
      '',
      `### ${kind} · ${change} · ${index(from)} → ${index(to)}`,
      '',
      `${literal(impact.title)} · ${literal(impact.source)}`,
      '',
      literal(impact.summary),
    );
    if (impact.metrics.length)
      lines.push('', '| Metric | Base | Head | Trend |', '|---|---|---|---|');
    for (const metric of impact.metrics)
      lines.push(
        `| ${literal(metric.label)} | ${literal(metric.before)} | ${literal(metric.after)} | ${metric.trend} |`,
      );
    if (impact.concerns.length)
      lines.push('', ...impact.concerns.map((text) => '- ' + literal(text)));
  }
  if (report.head) {
    lines.push('', '## Evidence by input', '', '| Input | Base | Head |', '|---|---|---|');
    for (const { kind, from, to } of report.changes)
      lines.push(
        `| ${kind} | ${evidence(report.base.results[from])} | ${evidence(report.head.results[to])} |`,
      );
  }
  return lines.join('\n');
}

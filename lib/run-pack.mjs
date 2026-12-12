// Exchange supplies validated data, never commands, executable paths or target
// selections. Keep model observations separate from host pass/fail decisions.
import { buildPack, makeItem, PACK_SCHEMA, readPayload } from '../web/pack.mjs';
import { deviceSample } from './studio.mjs';
import { deviceObservation } from '../web/studio-case.mjs';
import { devices } from '../web/studio-sources.mjs';
import { runHost } from './engine.mjs';
import { listVersions, STEPS } from './registry.mjs';
import { runReplay, verifyReplay } from '../replay/evidence.mjs';
import { starterRows } from '../replay/casebook.mjs';
import { DEFAULT_CASE, runBench } from '../lab/bench.mjs';
import { preset, simulate } from '../web/scheduler.mjs';
import { DEFAULT_LINE, simulateLine } from '../web/line.mjs';

export async function examplePack() {
  const starters = (await starterRows()).map(row => row.bundle);
  const replay = starters.find(row => row.release.scenario.id === 'after-reconnect').release.scenario;
  const release = starters.find(row => row.release.scenario.id === 'late-platform');
  const recipe = listVersions('posix-baseline').find(row => row.version === '1.0.0');
  const inputs = [recipe, replay, release, DEFAULT_CASE, preset('inversion'), DEFAULT_LINE];
  return buildPack({
    title: 'When a delayed update changes the result',
    author: 'QNX Hub contributors',
    notes: 'Check both displays after a reconnect. The old score falls from 12 to 9. ' +
      'The station sign switches from platform 4 back to 8. Compare these host examples with ' +
      'the simulated segment fault, missed deadline and two misrouted parcels.',
    items: await Promise.all(inputs.map(makeItem)),
  });
}

async function probes(recipe) {
  const native = recipe.steps.filter(id => STEPS[id].native);
  if (native.length) return {
    source: 'unsupported', status: 'incomplete', reason: 'requires-qnx',
    message: 'This recipe requires QNX for ' + native.join(', ') + '. No probes were run.',
  };
  const report = await runHost(recipe);
  const failed = report.results.filter(row => !row.passed).map(row => row.id);
  return {
    source: 'host-c', status: report.passed ? 'pass' : 'fail', report,
    message: report.passed ? 'All host probes met their checks and budgets.' :
      'Failed probe checks or budgets for ' + failed.join(', ') + '.',
  };
}

async function replay(scenario) {
  const pairs = {};
  const legacy = [], failed = [];
  for (const consumer of ['scoreboard', 'platform']) {
    const pair = {};
    for (const mode of ['legacy', 'fixed']) {
      pair[mode] = verifyReplay(await runReplay(scenario, consumer, mode, 'host'));
    }
    pairs[consumer] = pair;
    if (pair.legacy.firstMismatch !== null) legacy.push(consumer + ' at event ' + pair.legacy.firstMismatch);
    if (!pair.fixed.passed) failed.push(consumer + ' at event ' + pair.fixed.firstMismatch);
  }
  const control = legacy.length ? 'Legacy mismatch on ' + legacy.join(', ') + '.' : 'Legacy outputs matched.';
  const verdict = failed.length ? 'Fixed mismatch on ' + failed.join(', ') + '.' : 'Both fixed outputs matched.';
  return { source: 'host-c', status: failed.length ? 'fail' : 'pass', message: control + ' ' + verdict, pairs };
}

function bench(input) {
  const { trace, summary } = runBench(input);
  return {
    message: `Modeled segment fault. ${summary.wrong} wrong, ${summary.unreadable} unreadable. No GPIO measurements.`,
    summary, firstDifference: trace[summary.firstMismatch] ?? null,
  };
}

function scheduler(input) {
  function policy(after) {
    const { tasks } = simulate(input, after);
    return { tasks, missed: tasks.filter(task => task.slack < 0).map(task => task.name) };
  }
  const baseline = policy(false), changed = policy(true);
  const change = input.experiment === 'inversion' ? 'Enable priority inheritance' : 'Raise the first task priority';
  return {
    message: `Single CPU model. ${change}. Missed deadlines changed from ${baseline.missed.length} to ${changed.missed.length}. No OS trace.`,
    change, baseline, changed,
  };
}

function twin(input) {
  function run(policy) {
    const { stats, parcels } = simulateLine({ ...input, policy });
    return { stats, exceptions: parcels.filter(parcel => parcel.outcome !== 'correct') };
  }
  const fifo = run('fifo'), tracked = run('tracked');
  return {
    message: `Modeled conveyor. FIFO misrouted ${fifo.stats.wrong}, tracked misrouted ${tracked.stats.wrong}. No hardware measurements.`,
    selected: input.policy, fifo, tracked,
  };
}

async function execute({ kind, data }) {
  if (kind === 'recipe') return probes(data);
  if (kind === 'replay') return replay(data);
  if (kind === 'cases') return replay(data.release.scenario);
  if (kind === 'device') {
    const entry = deviceSample(data.device);
    const { message, summary } = deviceObservation(entry,data);
    const modeled=data.device==='light';
    return {source:modeled?'model-and-host-recording':'host-recording', status:'observed',
      message:(modeled?'Modeled light response and host C sweep · ':'Virtual hardware · ') + message,
      summary, input:data.input, revision:entry.revision, hashes:entry.hashes};
  }
  const observe = { bench, scheduler, twin }[kind];
  return { source: 'model', status: 'observed', ...observe(data) };
}

function name({ kind, data }) {
  if (kind === 'recipe') return data.id + '@' + data.version;
  if (kind === 'cases') return data.release.scenario.id + '@' + data.release.version;
  if (kind === 'replay') return data.id;
  if (kind === 'bench') return 'segment ' + data.segment + ' stuck ' + data.stuck;
  if (kind === 'scheduler') return data.experiment;
  if (kind === 'device') return devices[data.device].name;
  return 'scanner ' + data.fault;
}

export async function runPack(text, expected) {
  const pack = await readPayload(text);
  if (pack.schema !== PACK_SCHEMA) throw new Error('Expected an Exchange pack. Export the whole project.');
  if (expected !== undefined && expected !== pack.sha256) throw new Error('Expected pack SHA-256 does not match.');
  const results = [];
  const counts = { pass: 0, fail: 0, observed: 0, incomplete: 0 };
  for (const item of pack.items) {
    const { kind, sha256 } = item;
    let result;
    try {
      result = await execute(item);
    } catch {
      // A compiler or transport failure must not hide other independent checks.
      // Exclude tool diagnostics and local paths from the shared CI report.
      const model = ['scheduler', 'twin', 'bench'].includes(kind);
      result = {
        source: kind==='device'?'host-recording':model ? 'model' : 'host-c', status: 'incomplete', reason: 'execution-error',
        message: kind==='device'?'The device recording could not be verified.':model ? 'Model evaluation failed.' : 'Incomplete host run. Check Bash, cc and temporary directory access.',
      };
    }
    counts[result.status]++;
    results.push({ index: results.length + 1, kind, name: name(item), sha256, ...result });
  }
  const status = counts.incomplete ? 'incomplete' : counts.fail ? 'fail' : counts.pass ? 'pass' : 'observed';
  return {
    schema: 'qnx-hub/pack-run-v1', title: pack.title, packSha256: pack.sha256, status, counts,
    scope: 'Host C checks and model observations only. No QNX target or physical devices.',
    results,
  };
}

const xml = value => String(value).replace(/[\ufffe\uffff]/gu, '\ufffd')
  .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;').replaceAll("'", '&apos;');

// One case per item. Observations have no pass criterion, so CI sees them as
// skipped. An unexecuted required native recipe instead counts as an error.
export function junit(report) {
  const { title, results, counts, packSha256 } = report;
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<testsuite name="${xml(title)}" tests="${results.length}" failures="${counts.fail}" errors="${counts.incomplete}" skipped="${counts.observed}">`,
    `  <properties><property name="packSha256" value="${packSha256}"/></properties>`,
  ];
  for (const row of results) {
    const label = `${row.index}. ${row.name}`;
    lines.push(`  <testcase classname="hub.${row.kind}" name="${xml(label)}">`);
    const tag = { fail: 'failure', incomplete: 'error', observed: 'skipped' }[row.status];
    if (tag) lines.push(`    <${tag} message="${xml(row.message)}"/>`);
    lines.push(`    <system-out>${xml(JSON.stringify(row))}</system-out>`, '  </testcase>');
  }
  return [...lines, '</testsuite>'].join('\n');
}

import { pathToFileURL } from 'node:url';
import { readSmall } from '../lib/files.mjs';
import { compareTraces, TRACE_BYTES } from '../web/traces.mjs';

const usage = 'Usage: node scripts/traces.mjs before.csv after.csv [--json]';

function printRun(side, run) {
  if (run.passed) return console.log(side + ' matches every expected value.');
  const i = run.firstMismatch - 1;
  const n = run.mismatches.length;
  console.log(`${side} · ${n} mismatch${n === 1 ? '' : 'es'}. First mismatch at event ${i + 1}, expected ${run.expected[i]}, observed ${run.actual[i]}.`);
  console.log(run.firstRecovery ? '  First recovery at event ' + run.firstRecovery + '.' : '  No recovery recorded.');
}

export function runTraces(args) {
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) {
    console.log(usage);
    return 0;
  }
  const files = args.filter(arg => arg !== '--json');
  if (files.length !== 2 || args.length > 3 || files.some(file => file.startsWith('-'))) throw Error(usage);
  const report = compareTraces(...files.map(file => readSmall(file, TRACE_BYTES)));
  if (args.includes('--json')) console.log(JSON.stringify(report, null, 2));
  else {
    console.log(report.scenario.events.length + ' shared inputs · Recorded display values only');
    printRun('Before', report.before);
    printRun('After', report.after);
    const { resolved, introduced, persistent } = report.delta;
    console.log(`${resolved.length} resolved · ${introduced.length} introduced · ${persistent.length} persistent`);
  }
  return report.after.passed ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = runTraces(process.argv.slice(2));
  } catch (error) {
    console.error('QNX Hub traces — ' + error.message);
    process.exitCode = 2;
  }
}

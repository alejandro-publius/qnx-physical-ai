#!/usr/bin/env node
import { runExperiment, verifyExperimentFile } from './evidence.mjs';

const usage = `QNX Hub • synthetic counter relay
  node ${process.argv[1].split('/').slice(-2).join('/')} run [scenario [target [seed [budget]]]] [--repair]
  node ${process.argv[1].split('/').slice(-2).join('/')} verify <report.json>

Scenarios   mixed (default), clean, drop, corrupt, duplicate, late, reorder
Targets     host (default), x86_64, aarch64le
Seed        1 to 999999, default 42
Budget      1 to 1000 virtual milliseconds, default 8
Repair      Retry missing counters once. Disabled by default.

Run emits one JSON report. Verify replays the seeded model and checks local
source hashes offline. Neither command authenticates the recorded timings.
Exit 0 for complete and on time, 1 for a policy miss, 2 for an error.`;

function decimal(text, label) {
  if (!/^[1-9][0-9]{0,5}$/.test(text)) throw new Error(`Expected a positive integer for ${label}.`);
  return Number(text);
}

async function main([command, ...args]) {
  if (!command || ['help', '--help', '-h'].includes(command)) {
    console.log(usage);
    return;
  }
  let report;
  if (command === 'run') {
    const repair = args.at(-1) === '--repair';
    if (repair) args.pop();
    if (args.length > 4) throw new Error(usage);
    const [scenario = 'mixed', target = 'host', seed = '42', budget = '8'] = args;
    report = await runExperiment({
      scenario, seed: decimal(seed, 'seed'), budget: decimal(budget, 'budget'), repair,
    }, target);
  } else if (command === 'verify' && args.length === 1) {
    report = verifyExperimentFile(args[0]);
  } else throw new Error(usage);
  console.log(JSON.stringify(report));
  process.exitCode = report.passed ? 0 : 1;
}

main(process.argv.slice(2)).catch(error => {
  console.error(error.message);
  process.exitCode = 2;
});

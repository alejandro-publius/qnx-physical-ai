#!/usr/bin/env node
import { evaluate } from './model.mjs';
import { readJSON, runReplay, verifyReplay } from './evidence.mjs';

const cli = process.argv[1].split('/').slice(-2).join('/');
const usage = `QNX Hub replay
  node ${cli} run <case.json> <scoreboard|platform> <legacy|fixed> [host|x86_64|aarch64le]
  node ${cli} verify <report.json>
  node ${cli} check <case.json> <observations.json>

Run defaults to a local C build. QNX targets need a prepared runner and target.
Verify rechecks the verdict and local sources. It cannot attest the remote system.
Check accepts a JSON array of observed integers, one per event, from another application.
Exit 0 for a match, 1 for a mismatch or 2 for invalid inputs or an execution error.`;

async function main([command, ...args]) {
  if (!command || ['--help', '-h', 'help'].includes(command)) {
    console.log(usage);
    return;
  }
  let result;
  if (command === 'run' && (args.length === 3 || args.length === 4)) {
    result = await runReplay(readJSON(args[0]), args[1], args[2], args[3]);
  } else if (command === 'verify' && args.length === 1) {
    result = verifyReplay(readJSON(args[0]));
  } else if (command === 'check' && args.length === 2) {
    result = evaluate(readJSON(args[0]), readJSON(args[1]));
  } else throw new Error(usage);
  console.log(JSON.stringify(result));
  process.exitCode = result.passed ? 0 : 1;
}

main(process.argv.slice(2)).catch(error => {
  console.error(error.message);
  process.exitCode = 2;
});

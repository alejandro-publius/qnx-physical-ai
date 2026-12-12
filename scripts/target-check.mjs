import { tmpdir } from 'node:os';
import { resolve } from 'node:path';

const usage = `node scripts/target-check.mjs run NEW_DIR [--qnx x86_64|aarch64le]
node scripts/target-check.mjs verify DIR [--expect host|x86_64|aarch64le] [--sha256 DIGEST]
Omit --qnx to run only on this host. Verification is offline.`;

async function main([operation, dir, ...args]) {
  if (!dir || dir.startsWith('-')) throw new Error(usage);
  // Import inside the setup error boundary. A missing source or case is
  // an incomplete run, never a measured failure.
  const { runTargetCheck, verifyTargetCheck } = await import('../lib/target-check.mjs');
  if (operation === 'run') {
    // The compiler and launchers change working directory during execution.
    process.env.TMPDIR = resolve(tmpdir());
    if (args.length === 0) return runTargetCheck(dir);
    if (args.length === 2 && args[0] === '--qnx' && ['x86_64', 'aarch64le'].includes(args[1])) {
      return runTargetCheck(dir, args[1]);
    }
  } else if (operation === 'verify') {
    const options = {};
    while (args.length) {
      const [flag, value] = args.splice(0, 2);
      if (flag === '--expect' && !options.expect && ['host', 'x86_64', 'aarch64le'].includes(value)) {
        options.expect = value;
      } else if (flag === '--sha256' && !options.sha256 && /^[0-9a-f]{64}$/.test(value)) {
        options.sha256 = value;
      } else throw new Error(usage);
    }
    return verifyTargetCheck(dir, options);
  }
  throw new Error(usage);
}

const args = process.argv.slice(2);
if (args.length === 1 && args[0] === '--help') console.log(usage);
else {
  try {
    const result = await main(args);
    console.log(JSON.stringify(result, null, 2));
    process.exitCode = { pass: 0, fail: 1, incomplete: 2 }[result.status];
    const missing = result.checks.find(job => job.status === 'incomplete');
    if (missing) console.error('No complete report for ' + missing.file + '. See docs/target-check.md.');
    if (result.preflight.status !== 'pass') console.error(result.preflight.detail);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}

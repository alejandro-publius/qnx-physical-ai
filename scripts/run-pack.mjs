import { tmpdir } from 'node:os';
import { resolve } from 'node:path';

const usage = `node scripts/run-pack.mjs PACK.json [--sha256 PACK_DIGEST] [--junit]
node scripts/run-pack.mjs --example
JSON or JUnit XML goes to stdout. Host C and models only. No QNX transport.`;

async function main(args) {
  if (args.length === 1 && args[0] === '--help') return usage;
  const { readText } = await import('../lib/installed-run.mjs');
  const { examplePack, junit, runPack } = await import('../lib/run-pack.mjs');
  if (args.length === 1 && args[0] === '--example') return JSON.stringify(await examplePack(), null, 2);
  let file, digest, asXML = false;
  while (args.length) {
    const arg = args.shift();
    if (arg === '--junit' && !asXML) asXML = true;
    else if (arg === '--sha256' && !digest && /^[a-f0-9]{64}$/.test(args[0])) digest = args.shift();
    else if (!file && arg && !arg.startsWith('-')) file = arg;
    else throw new Error(usage);
  }
  if (!file) throw new Error(usage);
  // Retain the caller's temporary directory after child processes change cwd.
  process.env.TMPDIR = resolve(tmpdir());
  const report = await runPack(readText(file), digest);
  process.exitCode = { pass: 0, observed: 0, fail: 1, incomplete: 2 }[report.status];
  return asXML ? junit(report) : JSON.stringify(report, null, 2);
}

try {
  console.log(await main(process.argv.slice(2)));
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}

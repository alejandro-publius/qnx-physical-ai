import { writeFileSync } from 'node:fs';

const usage = `node scripts/field-kit.mjs TARGET NEW.zip
node scripts/field-kit.mjs check TARGET ZIP_SHA256
node scripts/field-kit.mjs build TARGET NEW_DIR ZIP_SHA256
node scripts/field-kit.mjs verify TARGET RESULTS_DIR BUILD_SHA256 [RESULTS_SHA256]
TARGET is host, x86_64 or aarch64le. See docs/field-kit.md.`;

async function main(args) {
  const { fieldKit, checkKit, buildKit, verifyResults } = await import('../lib/field-kit.mjs');
  const [op, target, path, digest, results] = args;
  if (args.length === 2 && target.endsWith('.zip') && !target.startsWith('-')) {
    const kit = fieldKit(op);
    writeFileSync(target, kit.archive, { flag: 'wx', mode: 0o600 });
    return { target: op, zipSha256: kit.zipSha256 };
  }
  if (op === 'check' && args.length === 3) {
    const kit = checkKit(target, path);
    return { target, zipSha256: kit.zipSha256 };
  }
  if (path && !path.startsWith('-')) {
    if (op === 'build' && args.length === 4) return buildKit(target, path, digest);
    if (op === 'verify' && [4, 5].includes(args.length)) return verifyResults(target, path, digest, results);
  }
  throw new Error(usage);
}

const args = process.argv.slice(2);
if (args.length === 1 && args[0] === '--help') console.log(usage);
else {
  try {
    const report = await main(args);
    console.log(JSON.stringify(report, null, 2));
    if (report.status === 'fail') process.exitCode = 1;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}

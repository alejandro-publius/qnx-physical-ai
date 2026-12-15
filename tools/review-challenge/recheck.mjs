// Distributed at the root of the seven-sample kit. Run only in a trusted kit.
// Treat the three exported review files as bytes, never as executable inputs.
import {closeSync, constants, fstatSync, lstatSync, openSync, readSync} from 'node:fs';

function check(ok, message) {
  if (!ok) throw Error(message);
}

function readExport(name, limit) {
  const path = new URL(name, import.meta.url);
  const message = 'Expected a bounded regular file for ' + name + '.';
  check(lstatSync(path).isFile(), message);
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    check(stat.isFile() && stat.size > 0 && stat.size <= limit, message);
    const bytes = Buffer.alloc(stat.size + 1);
    let used = 0;
    while (used < bytes.length) {
      const count = readSync(fd, bytes, used, bytes.length - used, null);
      if (!count) break;
      used += count;
    }
    check(used === stat.size, name + ' changed during the read.');
    return bytes.subarray(0, used);
  } finally { closeSync(fd); }
}

async function main() {
  check(process.argv.length === 2, 'Use node recheck.mjs inside the extracted kit.');
  const pair = readExport('pair.json', 64);
  const {before, after} = JSON.parse(pair.toString('utf8'));
  const valid = n => Number.isInteger(n) && n >= 33 && n <= 63 && (n & 33) === 33;
  check(valid(before) && valid(after) && before !== after &&
    pair.equals(Buffer.from(JSON.stringify({before,after}) + '\n')),
    'Expected an exact pair.json with distinct sets containing both library edits.');
  const patch = readExport('preserve.patch', 65536);
  const note = readExport('Review.md', 65536);

  // Import inside the error boundary so a missing kit file also exits 2.
  const {samples} = await import('./matrix.mjs');
  const {names} = await import('./selection/plan.mjs');
  const {recorded} = await import('./selection/verify.mjs');
  const {diff} = await import('./recovery/apps.mjs');
  const {restartEvidence} = await import('./recovery/verify.mjs');
  const {recoveryComparison,recoveryNote} = await import('./recovery/compare.mjs');
  const recovery = restartEvidence(recorded().table);
  check(recovery.matching === 45, 'The two guest builds disagree.');
  const result = recoveryComparison(recovery.table, before, after);
  check(patch.equals(Buffer.from(diff(result.best))), 'preserve.patch differs from the smallest recorded repair.');
  check(note.equals(Buffer.from(recoveryNote({recovery,samples,names}, result))),
    'Review.md differs from the recorded comparison.');

  const list = predicate => samples.filter((_,i) => predicate(i)).map(s => s.name).join(', ') || 'none';
  console.log('Verified comparison · QNX 8.0.0 x86_64 · recorded service exit');
  console.log('Set ' + before + ' (' + result.beforePass + '/7) → set ' + after + ' (' + result.afterPass + '/7)');
  console.log('Lost · ' + list(i => result.changed[i].lost.length));
  console.log('Gained · ' + list(i => result.changed[i].gained.length));
  console.log('Smallest repair · set ' + result.best + ' · ' + result.bestPass + '/7' +
    (result.best === after ? ' · no added edits needed' : ''));
  console.log('Remaining failures · ' + list(i => !result.repaired[i].report || !result.repaired[i].read));
  console.log('This checks recorded evidence only. No patch was applied to your checkout. Release readiness requires separate review.');
}

main().catch(error => {
  console.error('Recheck failed. ' + (error.code || error instanceof SyntaxError ?
    'Check the kit and its three exported files.' : error.message));
  process.exitCode = 2;
});

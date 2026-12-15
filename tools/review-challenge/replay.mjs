import {readEvidence} from './evidence.mjs';
import {createReview} from './engine.mjs';
import {audit} from './audit.mjs';

import {openSync,closeSync,constants,fstatSync,readSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {kitSource,makeKit} from './kit.mjs';

async function verifyKit(review, c, path) {
  const {blob} = makeKit(review,kitSource(),c);
  const expected = Buffer.from(await blob.arrayBuffer());
  const fd = openSync(path,constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = fstatSync(fd);
    const changed = () => Error('Review ZIP differs from the kit for these two sets. Check the pair and the release.');
    if (!info.isFile() || info.size !== expected.length) throw changed();
    const actual = Buffer.alloc(expected.length+1);
    let used = 0;
    while (used < actual.length) {
      const n = readSync(fd,actual,used,actual.length-used,null);
      if (!n) break;
      used += n;
    }
    if (!actual.subarray(0,used).equals(expected)) throw changed();
  } finally { closeSync(fd); }
  const sha = createHash('sha256').update(expected).digest('hex');
  console.log('Verified whole ZIP · SHA-256 ' + sha);
  console.log('Sets ' + c.before + ' → ' + c.after + ' · preserved set ' + c.best + ' · ' + c.bestPass + '/7');
  console.log('Compared offline without extracting the ZIP or running its contents.');
}

async function replay(args) {
  let kit;
  if (args.length === 4 && args[2] === '--verify-kit' && args[3]) {
    kit = args[3];
    args.length = 2;
  }
  const json = args.at(-1) === '--json';
  if (json) args.pop();
  const all = args.length === 1 && args[0] === '--audit';
  if (!all && !(args.length === 2 && args.every(s => /^\d\d$/.test(s))))
    throw Error('Use node tools/review-challenge/replay.mjs 35 37 [--json | --verify-kit FILE.zip] or --audit [--json].');
  const data = readEvidence();
  const review = createReview(data);
  const {target,path,sha256,stats} = review;
  const c = all ? null : review.compare(...args.map(Number));
  audit(data,review);
  if (kit) return verifyKit(review,c,kit);
  if (json) {
    const result = c ? {comparison:c} : {ties:review.ties};
    console.log(JSON.stringify({target,path,sha256,stats,...result},null,2));
    return;
  }
  console.log(target + ' · Recorded QEMU guest · Virtual I²C · Offline replay');
  if (all) {
    console.log(stats.pairs + ' unordered pairs with both library edits, checked in both directions.');
    console.log(stats.ties + ' equal totals, ' + stats.trades + ' with different passing programs.');
    console.log(stats.clean + ' clean controls passed. All seven follow-up reads worked in ' +
      stats.recovered + '/' + stats.sets + ' edit sets.');
    console.log('Checking only follow-up reads would falsely accept ' + stats.falseAccepts +
      ' of those ' + stats.recovered + ' sets. At least one program hid a failed close.');
    console.log('Tied sets · ' + review.ties.map(p => p.before + '/' + p.after).join(' '));
  } else {
    console.log('Set ' + c.before + ' (' + c.beforePass + '/7) → set ' + c.after + ' (' + c.afterPass + '/7)');
    console.log(c.lost.length ? 'Request changes. Lost ' + c.lost.join(', ') + '.' : 'No previous passes lost.');
    if (c.gained.length) console.log('Gained ' + c.gained.join(', ') + '.');
    if (c.added.length) console.log('Smallest repair · Keep set ' + c.after + ' and add ' + c.added.join(', ') +
      ' → set ' + c.best + ' (' + c.bestPass + '/7).');
    console.log('After a failed close, exit 1 reports the error. The test also requires a new read of 73.');
    for (const row of c.rows.filter(r => r.before !== r.after)) {
      console.log(row.name);
      for (const key of c.best === c.after ? ['before','after'] : ['before','after','best'])
        console.log('  L' + row[key+'Line'] + '  ' + row[key+'Raw']);
    }
  }
  console.log('Verified against ' + stats.repeats + ' separate compact boots, 88 observations each, 45 matching executable digests.');
  console.log(path + ' · SHA-256 ' + sha256);
}

try { await replay(process.argv.slice(2)); }
catch (error) {
  console.error('Review failed. ' + error.message);
  process.exitCode = 2;
}

// The browser and the trusted local verifier build the same ZIP byte for byte.
import {readFileSync} from 'node:fs';
import {selectionData} from '../../lib/selection.mjs';
import {appendFiles} from '../../web/append.mjs';
import {recoveryComparison, recoveryNote, recoveryPatch} from '../../twins/bench/i2c/recovery/compare.mjs';

export function kitSource() {
  const {model, kit} = selectionData();
  const {samples, names, edits, recovery} = model;
  return {
    zip:kit.toString('base64'),
    check:readFileSync(new URL('recheck.mjs',import.meta.url),'utf8'),
    samples,names,edits,pair:recovery.pair
  };
}

// Inlined by build.mjs. The review and all files come from fixed local inputs.
// No visitor identity, selections, or personal data go into an exported kit.
export function makeKit(review, source, {before,after}) {
  const c = review.compare(before,after);
  const d = recoveryComparison(review.table,before,after);
  const model = {
    samples:source.samples, names:source.names, edits:source.edits,
    recovery:{pair:source.pair, table:review.table}
  };
  const name = 'QNX-Review-' + before + '-' + after + '.zip';
  const instructions = [
    '# Review sets ' + before + ' and ' + after,
    '',
    'Open [Review.md](Review.md) to compare the programs and their recorded QNX results.',
    'The patch preserves every pass from both sets. Its ' + c.bestPass + '/7 result applies to set ' + c.best + '.',
    c.bestPass < 7 ? 'Some programs still fail. This change is incomplete.' : 'All seven passed the two recorded checks.',
    '',
    '## Check a copy from another developer',
    '',
    'Before running downloaded code, use a trusted copy of the same Hub release to compare the unopened ZIP.',
    'From the trusted source root, substitute the actual file path and run',
    '',
    '~~~sh',
    'node tools/review-challenge/replay.mjs ' + before + ' ' + after + ' --verify-kit /path/to/' + name,
    '~~~',
    '',
    'Extract the verified ZIP. Run the following command in its folder with Node.js 22.14+ and Git on macOS or Linux.',
    '',
    '~~~sh',
    'node recheck.mjs',
    '~~~',
    '',
    'A successful recheck means the recorded comparison, report and patch agree.',
    'It does not approve the whole change or identify who ran the guest.',
    'The check runs offline and leaves your checkout alone.',
    '',
    '## Check the remaining failures',
    '',
    'Run the strict check on this patch. A partial repair blocks with exit 1.',
    '',
    '~~~sh',
    'node scripts/review-patch.mjs preserve.patch --brief --strict',
    '~~~',
    '',
    ...(c.bestPass === 7 ? [] : [
      'To see the complete caller changes, use a fresh output folder and compare with set 63.',
      'Both patch files start at the original revision. The second command should report 7/7.',
      '',
      '~~~sh',
      'node recovery/pairs.mjs ' + c.best + ' 63 complete',
      'node scripts/review-patch.mjs complete/preserve.patch --base preserve.patch --brief --strict',
      '~~~',
      ''
    ]),
    '## Review the source',
    '',
    'Inspect [preserve.patch](preserve.patch) against qnx/Raspberry-Pi-Hardware-Component-Samples at 4d3db29046f3a732508f976bcb94970326838aba.',
    'The patch includes both library changes. Use the original source as its base.',
    'For the next edit see [the patch guide](patch-ci.md) and [source credits](checkout/NOTICE.md).',
    'See [the raw log](recovery/apps.txt) for the recorded QEMU guest with simulated I²C.',
    ''
  ].join('\n');
  const original = Uint8Array.from(atob(source.zip),ch=>ch.charCodeAt(0));
  const blob = appendFiles(original, [
    ['START-HERE.md',instructions],
    ['Review.md',recoveryNote(model,d)],
    ['preserve.patch',recoveryPatch(model,c.best)],
    ['pair.json',JSON.stringify({before,after})+'\n'],
    ['recheck.mjs',source.check]
  ]);
  return {name,blob};
}

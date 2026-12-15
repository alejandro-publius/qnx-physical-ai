// Replay the same recorded programs under two review rules. Each direction
// has its own baseline. Edit masks identify combinations, not a chronology.
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readEvidence} from '../review-challenge/evidence.mjs';
import {createReview} from '../review-challenge/engine.mjs';
import {audit} from '../review-challenge/audit.mjs';

function summarize(reviews) {
  return {
    count: reviews.length,
    regressions: reviews.filter(r => r.lost.length > 0).length,
    lostPasses: reviews.reduce((n,r) => n + r.lost.length, 0),
    allPassing: reviews.filter(r => r.allPassing).length
  };
}

// Compare two candidates with the same baseline and the same higher score.
// Keep the control next to each fault so the exit can be checked by hand.
function example(review) {
  const control = review.compare(35,59);
  const change = review.compare(35,61);
  assert.equal(control.afterPass,change.afterPass);
  assert.ok(control.afterPass > control.beforePass && !control.lost.length && change.lost.length);
  const program = change.lost[0];
  const index = change.rows.findIndex(r => r.name === program);
  function evidence(pair,side) {
    const set = pair[side];
    const row = review.table[set].rows[index];
    return {set, passed:pair[side+'Pass'], cleanLine:row.line-1, clean:row.raw[0],
      line:row.line, fault:row.raw[1], exit:row.failure, cleanup:row.error, read:row.next};
  }
  return {program, baseline:evidence(change,'before'), control:evidence(control,'after'),
    candidate:evidence(change,'after'), repair:evidence(change,'best'), added:change.added};
}

export function decisionAudit(read) {
  const data = readEvidence(read);
  const review = createReview(data);
  // Independently reconstruct the sweep from each compact boot. This checks
  // every comparison, its exact lost/gained programs and its smallest repair.
  const stats = audit(data,review);
  const {target,path,sha256,sets} = review;
  const programs = data.samples.length;
  const decisions = [];
  for (const before of sets) for (const after of sets) {
    if (before === after) continue;
    const {beforePass,afterPass,lost,gained,best,bestPass} = review.compare(before,after);
    decisions.push({before,after,beforePass,afterPass,lost,gained,best,bestPass,
      nondecreasing:afterPass >= beforePass, preserves:lost.length === 0,
      allPassing:afterPass === programs});
  }
  const tied = decisions.filter(r => r.beforePass === r.afterPass);
  const higher = decisions.filter(r => r.afterPass > r.beforePass);
  const equalPairs = tied.filter(r => r.before < r.after);
  assert.equal(decisions.length,2*stats.pairs);
  assert.equal(equalPairs.length,stats.ties);
  assert.equal(higher.length,stats.pairs-stats.ties);
  return {
    target,path,sha256,programs,variants:sets.length,
    scope:'Caller comparisons hold both library edits fixed. Directions reuse QEMU recordings with virtual I²C. No new runs or chronological sequence.',
    recordings:{cleanControls:stats.clean, compactBoots:data.runs.map(r => r.name)},
    recoveryOnly:{sets:stats.sets,accepted:stats.recovered,missedFailures:stats.falseAccepts},
    unordered:{pairs:stats.pairs,ties:stats.ties,trades:stats.trades,
      oneSwapped:equalPairs.filter(r => r.lost.length === 1).length,
      twoSwapped:equalPairs.filter(r => r.lost.length === 2).length},
    ordered:summarize(decisions), tied:summarize(tied), higher:summarize(higher),
    higherByTwo:summarize(higher.filter(r => r.afterPass-r.beforePass === 2)),
    lower:summarize(decisions.filter(r => !r.nondecreasing)),
    nondecreasing:summarize(decisions.filter(r => r.nondecreasing)),
    preservation:summarize(decisions.filter(r => r.preserves)),
    allPassingSets:[...new Set(decisions.filter(r => r.allPassing).map(r => r.after))],
    example:example(review), decisions
  };
}

export function describe(result) {
  const {target,variants,programs,unordered:u,ordered:d,tied,higher,
    nondecreasing:n,preservation:p,example:e,recoveryOnly:reads} = result;
  const row = (label,r) => label.padEnd(11) + 'set ' + r.set + '   ' + r.passed + '/' + programs +
    '   exit ' + r.exit + '   read ' + r.read + '   L' + r.line;
  return [
    'Recorded '+target+' · QEMU · virtual I²C',
    variants+' caller variants with both library edits · '+u.pairs+' pairs · '+d.count+' directions',
    u.trades+'/'+u.ties+' tied pairs change who passes ('+u.oneSwapped+' swap one, '+u.twoSwapped+' swap two).',
    'Of '+higher.count+' higher scores, '+higher.regressions+' lose a prior pass, including '+result.higherByTwo.regressions+' with a net gain of two.',
    'Accept equal or higher totals → '+n.count+' accepted, '+n.regressions+' regressions',
    '  '+tied.regressions+' tied directions + '+higher.regressions+' improvements · '+n.lostPasses+' lost program passes',
    'Keep every prior pass → '+p.count+' accepted, '+(d.count-p.count)+' blocked.',
    'All '+programs+' pass in '+p.allPassing+' of those '+p.count+' reviews, each time with set '+result.allPassingSets.join(', ')+'.',
    '',
    e.program+' · failed close · cleanup '+e.baseline.cleanup+' · '+result.path,
    row('Baseline',e.baseline), row('No loss',e.control),
    row('Regression',e.candidate), row('Repaired',e.repair),
    'Keep set '+e.candidate.set+' and add the '+e.added.join(', ')+' edit to get set '+e.repair.set+'.',
    'Exit 1 reports the failure. Each preceding clean control exits 0.',
    '',
    'Across all '+reads.sets+' edit sets, checking only follow-up reads accepts '+reads.accepted+'.',
    reads.missedFailures+' of those still hide a failed close in at least one program.',
    'Checked against '+result.recordings.compactBoots.length+' compact boots. Both directions reuse recorded cases.',
    'No new guest runs. Set numbers carry no time order.'
  ].join('\n');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    if (args.length && !(args.length === 1 && args[0] === '--json'))
      throw Error('Use node tools/guest-proof/decision-audit.mjs [--json]');
    const result = decisionAudit();
    console.log(args.length ? JSON.stringify(result,null,2) : describe(result));
  } catch (error) {
    console.error('Decision audit failed. '+error.message);
    process.exitCode = 2;
  }
}

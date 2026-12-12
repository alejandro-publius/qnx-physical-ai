import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { examples, checkedReport } from '../web/fork-examples.mjs';
import { reviewProposal } from '../lib/proposal-run.mjs';
import { verifyReplay } from '../replay/evidence.mjs';

const read = (name) => JSON.parse(readFileSync(new URL('../' + name, import.meta.url), 'utf8'));
const base =
  process.argv[2] === '--record' ? read('packs/warehouse.json') : read('web/fork-study.json').base;
const samples = await examples(base);
const study = { base };
for (const [key, fault] of [
  ['lost', null],
  ['kept', 2],
  ['added', 3],
  ['silent', null],
  ['route', 3],
  ['deadline', 3],
]) {
  const proposal = samples[key];
  const report = checkedReport(proposal, await reviewProposal(proposal, { run: true, base }));
  assert.equal(report.basePinned, true);
  for (const [side, mismatch] of [
    ['base', 3],
    ['head', fault],
  ]) {
    assert.equal(report[side].status, 'pass');
    for (const pair of Object.values(report[side].results[0].pairs)) {
      assert.equal(verifyReplay(pair.legacy).firstMismatch, mismatch);
      assert.equal(verifyReplay(pair.fixed).passed, true);
    }
  }
  if (key === 'added') {
    for (const pair of Object.values(report.head.results.at(-1).pairs)) {
      assert.equal(verifyReplay(pair.legacy).firstMismatch, 2);
      assert.equal(verifyReplay(pair.fixed).passed, true);
    }
  }
  const isBlocked = ['lost', 'kept', 'silent'].includes(key);
  assert.equal(report.status, isBlocked ? 'fail' : 'pass', JSON.stringify(report.blockers));
  study[key] = report;
}
if (process.argv[2] === '--record') console.log(JSON.stringify(study));
else {
  assert.deepEqual(study, read('web/fork-study.json'));
  console.log(
    'Six proposals · 52 host C runs · three blocked edits · two additional model comparisons.',
  );
}

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_CASE, rawPair, runBench, sample } from '../lab/bench.mjs';

const data = JSON.parse(readFileSync(new URL('../web/bench-study.json', import.meta.url)));
const hash = (b) => createHash('sha256').update(b).digest('hex');

test('all 70 complete browser predictions match the hashes of compiled GPIO traces', () => {
  const seen = new Set();
  assert.equal(data.target, 'host');
  const totals = { cases: 0, counts: 0, wrong: 0, unreadable: 0, silent: 0 };
  for (const { digits, controlSha256, campaign } of data.displays) {
    assert.equal(campaign.length, digits * 14);
    for (const trial of campaign) {
      const { position, segment, stuck } = trial;
      const config = {
        ...DEFAULT_CASE,
        digits,
        position,
        segment,
        stuck,
        start: 0,
        end: 10 ** digits - 1,
      };
      const { control, observed } = rawPair(config);
      const label = JSON.stringify(config);
      assert.equal(hash(control), controlSha256, label);
      assert.equal(hash(observed), trial.traceSha256, label);
      assert.ok(!seen.has(label));
      seen.add(label);
      const { summary } = runBench(config);
      assert.equal(trial.firstMismatch, summary.firstMismatch);
      for (const field of ['wrong', 'unreadable', 'silent']) {
        assert.equal(summary[field], trial[field]);
        totals[field] += summary[field];
      }
      totals.cases++;
      totals.counts += summary.values;
    }
  }
  assert.equal(seen.size, 70);
  assert.deepEqual(totals, data.totals);
});

test('a stuck upper right bar changes exactly 5 and 6, with no malformed reading', () => {
  const fault = { ...DEFAULT_CASE, start: 0, end: 9999, segment: 'b', stuck: 'on' };
  for (let i = 0; i <= 9999; i++) {
    const last = i % 10;
    const expected = last === 5 ? i + 4 : last === 6 ? i + 2 : i;
    assert.equal(sample(fault, i).observed, String(expected).padStart(4, '0'));
  }
});

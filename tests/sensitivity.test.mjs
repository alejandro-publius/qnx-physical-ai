import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { simulatePair } from '../replay/reduce.mjs';
import { exploreSensitivity } from '../web/sensitivity.mjs';

const read = (name) => JSON.parse(readFileSync(new URL('../web/' + name, import.meta.url), 'utf8'));
const { base } = read('fork-study.json');
const study = read('fork-sensitivity.json');

test('the warehouse study covers each deletion and every other count exactly once', () => {
  const original = structuredClone({ base, study });
  const rows = exploreSensitivity(base, study);
  assert.deepEqual({ base, study }, original);
  assert.equal(rows.length, 400);
  assert.equal(new Set(rows.map((r) => r.event + '/' + r.after)).size, 400);
  const input = base.items[0].data;
  for (const { event, before, after, scenario, legacy, fixed, blocked } of rows) {
    assert.ok(Number.isInteger(event) && event >= 1 && event <= 4);
    assert.equal(before, input.events[event - 1].value);
    assert.notEqual(after, before);
    const expected = structuredClone(input);
    if (after === null) expected.events.splice(event - 1, 1);
    else expected.events[event - 1].value = after;
    assert.deepEqual(scenario, expected);
    assert.deepEqual({ legacy, fixed }, simulatePair(expected));
    assert.equal(fixed.passed, true);
    assert.equal(blocked, after === null || legacy.passed);
  }
  assert.equal(rows.filter((r) => r.after === null).length, 4);
  assert.equal(rows.filter((r) => r.legacy.passed).length, 4);
  assert.equal(rows.filter((r) => r.blocked).length, 6);
});

test('changing event 3 from 9 to 5 hides the bug even with all four events present', () => {
  const rows = exploreSensitivity(base, study);
  const masked = rows.find((r) => r.event === 3 && r.after === 5);
  assert.equal(masked.before, 9);
  assert.deepEqual(masked.legacy.actual, [8, 5, 5, 6]);
  assert.deepEqual(masked.fixed.actual, masked.legacy.actual);
  assert.equal(masked.legacy.firstMismatch, null);
  assert.equal(masked.blocked, true);
  assert.equal(rows.find((r) => r.event === 3 && r.after === 6).blocked, false);
});

test('the explorer rejects mismatched pack identity, counts, loss details and host run totals', () => {
  const other = '0'.repeat(64);
  assert.throws(() => exploreSensitivity({ ...base, sha256: other }, study));
  for (const edit of [
    (s) => {
      s.packSha256 = other;
    },
    (s) => {
      s.scenarioId = 'different-case';
    },
    (s) => {
      s.total.blocked--;
    },
    (s) => {
      s.deletions.fixedPass--;
    },
    (s) => {
      s.substitutions.legacyLost++;
    },
    (s) => {
      s.losses[0].event = 1;
    },
    (s) => {
      s.losses.pop();
    },
    (s) => {
      s.host.runs--;
    },
    (s) => {
      s.host.gateProposalSha256 = other;
    },
  ]) {
    const altered = structuredClone(study);
    edit(altered);
    assert.throws(() => exploreSensitivity(base, altered), String(edit));
  }
});

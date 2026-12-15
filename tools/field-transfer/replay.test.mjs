import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {calculate, extract, select, verify} from './replay.mjs';

const report = JSON.parse(readFileSync(new URL('receipt.json', import.meta.url)));
const {facts, hub} = report;

test('the saved facts reproduce two guest rows and the static history', () => {
  const result = verify(report);
  assert.deepEqual(result.hub.lcd.logs.map(x => x.line), [8, 99]);
  assert.deepEqual(result.rows.map(r => r.blockedDemoSites), [0, 0, 4, 4, 0, 0]);
  assert.deepEqual(result.rows.map(r => r.outcomes.LCD),
    ['allows 2', 'allows 2', 'blocked', 'blocked', 'allows 2', 'allows 2']);
  assert.deepEqual(result.rows[0].outcomes, result.rows[1].outcomes);
  for (const {outcomes} of result.rows) {
    assert.equal(outcomes.BH1750, 'allows 1');
    assert.equal(outcomes.SHT3x, 'allows 2');
    assert.equal(outcomes.PCA9685, 'allows 5');
  }
});

test('the first three revisions single out one request, independent of later sites', () => {
  const prefix = facts.drivers.slice(0, 3);
  assert.equal(select(prefix, hub.probes.toReversed()).sample, 'LCD');
  assert.throws(() => select(prefix, hub.probes.filter(p => p.sample !== 'LCD')), /one distinguishing/);
  const hypothetical = structuredClone(facts);
  hypothetical.demo.forEach(site => { site.payload = 2; });
  const altered = calculate(hypothetical);
  assert.equal(altered.selected.sample, 'LCD');
  assert.equal(altered.matchingDemoSites, 0);
  assert.ok(altered.rows.every(r => r.blockedDemoSites === 0));
});

test('restoring the old threshold would fail the later check', () => {
  const altered = structuredClone(facts);
  altered.drivers[4].register.minimum = 2;
  assert.equal(calculate(altered).rows[4].blockedDemoSites, 4);
  assert.throws(() => verify(report, altered), /differs/);
});

test('a one-byte minimum also passes the nonempty probes', () => {
  const narrower = structuredClone(facts);
  narrower.drivers[4].register.minimum = 1;
  narrower.drivers[4].direct.minimum = 1;
  assert.deepEqual(calculate(narrower).rows, report.rows);
});

test('reject altered conclusions, rewritten facts and unpinned files', () => {
  const changed = structuredClone(report);
  changed.rows[2].outcomes.LCD = 'allows 2';
  assert.throws(() => verify(changed), /differs/);
  changed.facts.drivers[2].register.guardLine += 1;
  assert.throws(() => verify(calculate(changed.facts)), /observations changed/);
  assert.throws(() => extract(() => Buffer.from('unreviewed')), /Wrong source/);
});

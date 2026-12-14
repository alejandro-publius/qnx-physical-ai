import test from 'node:test';
import assert from 'node:assert/strict';
import { createHub, readSmall } from '../lib/hub.mjs';

const saved = (name) =>
  JSON.parse(readSmall(new URL('../docs/evidence/' + name + '.json', import.meta.url)));
const hub = createHub();

test('recorded Ubuntu and macOS host results bind the same bundle and cannot be compared as one machine', async () => {
  const mac = await hub.check(saved('macos-arm64'));
  const linux = await hub.check(saved('ubuntu-x86_64'));
  assert.equal(mac.report.passed, true);
  assert.equal(linux.report.passed, true);
  assert.equal(mac.report.digest, linux.report.digest);
  assert.equal(mac.report.target, 'host');
  await assert.rejects(hub.compare(mac, linux), /different system/);
});

test('recorded deliberate failure verifies without granting a pass', async () => {
  const { report } = await hub.check(saved('pipe-failure'), saved('pipe-recipe'));
  assert.equal(report.results[0].status, 'pass');
  assert.equal(report.results[0].withinBudget, false);
  assert.equal(report.passed, false);
});

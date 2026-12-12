import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createReplays } from '../lib/replays.mjs';
import { runReplay } from '../replay/evidence.mjs';

const scenario = {
  schema: 'qnx-hub/replay-v1', id: 'old-update',
  events: [
    { generation: 1, sequence: 1, value: 5 },
    { generation: 2, sequence: 1, value: 9 },
    { generation: 1, sequence: 2, value: 3 },
  ],
};
const request = { scenario, consumer: 'scoreboard' };

function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), 'replay api-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const data = join(dir, 'records');
  return { dir, data, api: createReplays({ data }) };
}

test('host replay saves both outcomes together and reopens them as one checked pair', async t => {
  const { api, data } = workspace(t);
  assert.deepEqual(await api.history(), []);
  assert.equal(existsSync(data), false);
  const input = structuredClone(request);
  const running = api.run(input);
  await assert.rejects(api.run(request), /already running/);
  input.scenario.events[2].value = 88;
  const record = await running;
  const { legacy, fixed } = record;
  assert.equal(record.source, 'preview');
  assert.equal(legacy.firstMismatch, 3);
  assert.deepEqual(legacy.actual, [5, 9, 3]);
  assert.deepEqual(fixed.actual, [5, 9, 9]);
  assert.equal(fixed.passed, true);
  assert.equal(legacy.caseSha256, fixed.caseSha256);
  assert.deepEqual(await createReplays({ data }).history(), [record]);

  const sameTime = Date.now() + 1;
  t.mock.method(Date, 'now', () => sameTime);
  const copies = await Promise.all(Array.from({ length: 3 }, () => api.ingest({ legacy, fixed })));
  assert.equal(new Set(copies.map(r => r.key)).size, 3);
  assert.ok(copies.every(r => r.source === 'import'));
  assert.deepEqual(await api.history(), [...copies].reverse().concat(record));
  const files = readdirSync(data);
  assert.equal(files.length, 4);
  for (const file of files) {
    assert.match(file, /^replay-.*\.json$/);
    assert.equal(statSync(join(data, file)).mode & 0o077, 0);
  }
});

test('replay API rejects target overrides and data outside the contract before creating history', async t => {
  const { api, data } = workspace(t);
  for (const body of [
    { ...request, target: 'x86_64' }, { ...request, mode: 'fixed' }, { ...request, consumer: null },
    { ...request, consumer: '../scoreboard' }, { consumer: 'scoreboard' },
    { ...request, scenario: { ...scenario, command: 'ignored' } },
  ]) {
    await assert.rejects(api.run(body));
    assert.throws(() => api.bundle(body));
  }
  const exported = api.bundle(request);
  assert.deepEqual(JSON.parse(exported.files['.qnx-replay/case.json']), scenario);
  assert.equal(existsSync(data), false);
});

test('imports reject swapped roles, mixed consumers or cases, and inconsistent reports', async t => {
  const { api, data } = workspace(t);
  const { legacy, fixed } = await api.run(request);
  const platform = await runReplay(scenario, 'platform', 'fixed');
  const other = await runReplay({ ...scenario, id: 'other-case' }, 'scoreboard', 'fixed');
  for (const body of [
    { legacy: fixed, fixed: legacy }, { legacy, fixed: platform }, { legacy, fixed: other },
    { legacy, fixed, source: 'preview' }, { legacy, fixed: { ...fixed, target: 'aarch64le' } },
    { legacy: { ...legacy, passed: true }, fixed }, { legacy, fixed: { ...fixed, actual: [5] } },
  ]) await assert.rejects(api.ingest(body));
  assert.equal(readdirSync(data).length, 1);
});

test('history skips unsafe, stale or inconsistent records before applying the 30-record limit', async t => {
  const { api, dir, data } = workspace(t);
  const entry = await api.run(request);
  const now = Date.now();
  function add(offset, changes = {}, asLink = false) {
    const key = randomUUID();
    const path = join(data, 'replay-' + (now + offset) + '-00000000000000000000-' + key + '.json');
    const item = { ...entry, savedAt: new Date(now + offset).toISOString(), key, ...changes };
    if (asLink) {
      const out = join(dir, 'other.json');
      writeFileSync(out, JSON.stringify(item));
      symlinkSync(out, path);
    } else writeFileSync(path, JSON.stringify(item));
    return key;
  }
  const keys = Array.from({ length: 31 }, (_, i) => add(i + 1));
  add(32, { key: randomUUID() });
  add(33, { source: 'other' });
  add(34, { savedAt: entry.savedAt });
  add(35, { fixed: { ...entry.fixed, runtimeSha256: '0'.repeat(64) } });
  add(36, { legacy: entry.fixed });
  add(37, {}, true);
  writeFileSync(join(data, 'run-other.json'), '{}');
  assert.deepEqual((await api.history()).map(r => r.key), keys.reverse().slice(0, 30));
});

test('a symlinked history is refused and a failed save releases the replay lock', async t => {
  const { api, dir, data } = workspace(t);
  const outside = join(dir, 'elsewhere');
  mkdirSync(outside);
  symlinkSync(outside, data, 'dir');
  await assert.rejects(api.history(), /directory/);
  await assert.rejects(api.run(request), /directory/);
  assert.deepEqual(readdirSync(outside), []);
  rmSync(data);
  const clean = await api.run({ scenario: { ...scenario, events: scenario.events.slice(0, 2) }, consumer: 'platform' });
  assert.equal(clean.legacy.passed && clean.fixed.passed, true);
});

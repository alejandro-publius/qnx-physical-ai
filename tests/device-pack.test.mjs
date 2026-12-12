import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { junit, runPack } from '../lib/run-pack.mjs';
import { buildPack, makeItem, readPayload } from '../web/pack.mjs';
import { deviceCase, deviceObservation, validateDeviceCase } from '../web/studio-case.mjs';
import { deviceIds, devices, revision } from '../web/studio-sources.mjs';

const path = fileURLToPath(new URL('../packs/virtual-hardware.json', import.meta.url));
const text = readFileSync(path, 'utf8');
const pack = JSON.parse(text);
const recording = id => JSON.parse(readFileSync(new URL('../web/studio-' + id + '.json', import.meta.url)));
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const reverse = obj => Object.fromEntries(Object.entries(obj).reverse());

test('Exchange canonicalizes loose device cases and preserves the four pinned examples', async () => {
  assert.deepEqual(await readPayload(text), pack);
  assert.deepEqual(pack.items.map(item => item.data.device), deviceIds);
  for (const [i, id] of deviceIds.entries()) {
    const data = deviceCase(id);
    assert.deepEqual(data, { schema: 'qnx-hub/device-case-v1', device: id, revision, input: devices[id].initial });
    const reordered = reverse({ ...data, input: reverse(data.input) });
    assert.deepEqual(validateDeviceCase(reordered), data);
    const item = { kind: 'device', data, sha256: digest({ kind: 'device', data }) };
    assert.deepEqual(await makeItem(reordered), item);
    assert.deepEqual(await readPayload(JSON.stringify(reordered)), item);
    assert.deepEqual(pack.items[i], item);
  }
});

test('device cases reject stale pins, injected outcomes and malformed device parameters', async () => {
  const base = deviceCase('climate');
  for (const patch of [
    { schema: 'qnx-hub/device-case-v2' }, { revision: '0'.repeat(40) },
    { device: 'constructor' }, { device: 'matrix' }, { summary: { observed: 0 } },
    { input: null }, { input: { ...base.input, command: 'unused' } },
    { input: { mode: 'flip', bit: 48 } }, { input: { mode: 'flip', bit: '4' } },
    { device: 'matrix', input: { fault: 1, step: 30 } },
    { device: 'keypad', input: { mode: 'pair', key: '5', second: '5' } },
    { device: 'light', input: { ...devices.light.initial, count: 65536 } },
  ]) {
    const invalid = { ...base, ...patch };
    assert.throws(() => validateDeviceCase(invalid));
    await assert.rejects(makeItem(invalid));
    await assert.rejects(readPayload(JSON.stringify(invalid)));
  }
  assert.throws(() => deviceCase('light', { ...devices.light.initial, previous: -0 }));
  let called = false;
  const accessor = { mode: 'flip', get bit() { called = true; return 4; } };
  assert.throws(() => deviceCase('climate', accessor));
  assert.equal(called, false);
});

test('pack verification checks inputs even when the sender recomputes both digests', async () => {
  const changed = structuredClone(pack);
  const item = changed.items[2];
  item.data.input.key = '8';
  await assert.rejects(readPayload(JSON.stringify(changed)), /Item 3 failed its checksum/);
  item.sha256 = digest({ kind: item.kind, data: item.data });
  await assert.rejects(runPack(JSON.stringify(changed)), /Pack checksum mismatch/);
  item.data.revision = '0'.repeat(40);
  item.sha256 = digest({ kind: item.kind, data: item.data });
  delete changed.sha256;
  changed.sha256 = digest(changed);
  await assert.rejects(runPack(JSON.stringify(changed)), /revision/);
  await assert.rejects(runPack(text, '0'.repeat(64)), /Expected pack SHA-256/);
  await assert.rejects(runPack(JSON.stringify(deviceCase('keypad'))), /whole project/);
});

test('observations require the matching recorded source and validated study', () => {
  const data = deviceCase('keypad');
  for (const alter of [
    entry => { entry.id = 'light'; },
    entry => { entry.source = devices.light.source; },
    entry => { entry.revision = '0'.repeat(40); },
    entry => { entry.hashes['sample.c'] = '0'.repeat(64); },
    entry => { delete entry.hashes['rpi_gpio.h']; },
    entry => { entry.study.runs[0].scans[0].key = '5'; },
  ]) {
    const entry = recording('keypad');
    alter(entry);
    assert.throws(() => deviceObservation(entry, data));
  }
});

test('the host runner reports recording evidence and marks every device observation skipped in JUnit', async () => {
  const report = await runPack(text, pack.sha256);
  assert.equal(report.status, 'observed');
  assert.equal(report.packSha256, pack.sha256);
  assert.deepEqual(report.counts, { pass: 0, fail: 0, observed: 4, incomplete: 0 });
  assert.deepEqual(report.results.map(row => [row.summary.observed, row.summary.cases]), [
    [48, 48], [16, 30], [8, 16], [65280, 65536],
  ]);
  const messages = [/temperature checksum/, /row 4 stayed lit/, /returned 5 again/, /0 lx/];
  for (const [i, row] of report.results.entries()) {
    const { data, sha256 } = pack.items[i];
    assert.equal(row.kind, 'device');
    assert.equal(row.source, data.device==='light'?'model-and-host-recording':'host-recording');
    assert.equal(row.status, 'observed');
    assert.equal(row.name, devices[data.device].name);
    assert.equal(row.sha256, sha256);
    assert.equal(row.revision, revision);
    assert.deepEqual(row.input, data.input);
    assert.deepEqual(row.hashes, recording(data.device).hashes);
    assert.match(row.message, messages[i]);
  }
  const xml = junit(report);
  assert.match(xml, /tests="4" failures="0" errors="0" skipped="4"/);
  assert.equal(xml.match(/<testcase classname="hub.device"/g).length, 4);
  assert.equal(xml.match(/<skipped message=/g).length, 4);
  assert.doesNotMatch(xml, /<(failure|error)\b/);
  // A recording-only run has no compiler or target dependency.
  const cli = fileURLToPath(new URL('../scripts/run-pack.mjs', import.meta.url));
  const actual = execFileSync(process.execPath, [cli, path, '--sha256', pack.sha256, '--junit'], {
    encoding: 'utf8', env: { PATH: '' }, timeout: 15_000,
  });
  assert.equal(actual.trimEnd(), xml);
});

test('two keypad settings remain distinct and select different observations from one recording', async () => {
  const fault = deviceCase('keypad');
  const clean = deviceCase('keypad', { ...fault.input, mode: 'clean' });
  const items = await Promise.all([fault, clean].map(makeItem));
  const draft = { title: 'Compare key 5', author: 'Lab', notes: '', items };
  await assert.rejects(buildPack({ ...draft, items: [...items, items[0]] }), /Duplicate/);
  const pair = await buildPack(draft);
  const { results: [repeated, single] } = await runPack(JSON.stringify(pair));
  assert.notEqual(repeated.sha256, single.sha256);
  assert.deepEqual(repeated.hashes, single.hashes);
  assert.deepEqual(repeated.summary, single.summary);
  assert.match(repeated.message, /returned 5 again/);
  assert.match(single.message, /returned 5 once/);
});

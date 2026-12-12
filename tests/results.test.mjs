import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createReport } from '../lib/evidence.mjs';
import { verifyTargetCheck } from '../lib/target-check.mjs';
import { evaluate } from '../replay/model.mjs';
import { resultPins } from '../scripts/results-data.mjs';
import { compareResults, inspectResults, readResultFiles, resultPlan } from '../web/results.mjs';

const { study, pins } = JSON.parse(readFileSync(new URL('../web/results-data.json', import.meta.url)));
const hash = raw => createHash('sha256').update(raw).digest('hex');
const json = data => JSON.stringify(data, null, 2) + '\n';
const manifest = 'manifest.json';
const pair = 'scoreboard-pair.json';
const clock = 'clock-check.json';

async function parity(t, files) {
  const dir = mkdtempSync(join(tmpdir(), 'results-'));
  t.after(() => rmSync(dir, { recursive: true }));
  for (const [name, raw] of Object.entries(files)) writeFileSync(join(dir, name), raw);
  const sha256 = hash(files[manifest]);
  const actual = await inspectResults(files, pins, { sha256 });
  assert.deepEqual({ ...actual.summary, manifestSha256: actual.manifestSha256 },
    await verifyTargetCheck(dir, { sha256 }));
  assert.equal(actual.pinned, true);
  return actual;
}

function mutate(file, change, source = study) {
  const files = { ...source };
  const summary = JSON.parse(files[manifest]);
  const data = JSON.parse(files[file]);
  const job = summary.checks.find(item => item.file === file);
  change(data, job, summary);
  files[file] = json(data);
  job.sha256 = hash(files[file]);
  files[manifest] = json(summary);
  return files;
}

// Build data only. No compiler, device or SSH connection is involved.
function synthetic(target) {
  const files = {};
  const checks = resultPlan(target).map(job => {
    const { file, ref, consumer } = job;
    let verdict;
    if (ref) {
      const { samples, steps } = pins.recipes[ref];
      const results = steps.map(id => ({ id, status: 'pass', p50_ns: 1, p99_ns: 2, max_ns: 3 }));
      files[file] = json(createReport({ schema: 1, target, system: 'QNX', arch: target, samples, results },
        pins.recipes[ref], pins.bundles[target][ref]));
      verdict = { failedProbes: [] };
    } else {
      const data = JSON.parse(study[file]);
      for (const mode of ['legacy', 'fixed']) {
        const hashes = Object.fromEntries(['model.mjs', 'run.sh', 'transport.h', consumer + '.c']
          .map(name => [name, pins.hashes[name]]));
        data[mode].target = target;
        data[mode].runtimeSha256 = hash(JSON.stringify({ consumer, mode, target, hashes }));
      }
      files[file] = json(data);
      verdict = { reproduced: true, fixedFirstMismatch: null };
    }
    return { ...job, status: 'pass', ...verdict, sha256: hash(files[file]) };
  });
  const processor = target === 'x86_64' ? 'amd64' : 'arm64';
  files[manifest] = json({
    schema: 'qnx-hub/target-check-v1', target,
    scope: 'QNX target reported by runner. Runner and observations unauthenticated.',
    status: 'pass', preflight: { status: 'pass', system: 'QNX', release: '8.0.0', processor }, checks,
  });
  return files;
}

test('the included host recording and source pins agree with the CLI', async t => {
  assert.deepEqual(await resultPins(), pins);
  const result = await parity(t, study);
  assert.equal(result.summary.target, 'host');
  assert.equal(result.summary.checks.length, 7);
  assert.equal(result.reports[pair].legacy.firstMismatch, 5);
  assert.equal(result.reports[pair].fixed.firstMismatch, null);
  assert.equal((await inspectResults(study, pins)).pinned, false);
  await assert.rejects(inspectResults(study, pins, { expect: 'x86_64' }), /required target/);
  await assert.rejects(inspectResults(study, pins, { sha256: 'xyz' }), /64 hexadecimal/);
  await assert.rejects(inspectResults(study, pins, { sha256: 'f'.repeat(64) }), /required digest/);
});

test('both synthetic QNX labels use pinned workflows, runtimes and an exact plan', async t => {
  const reference = await inspectResults(study, pins);
  for (const target of ['aarch64le', 'x86_64']) {
    const current = await parity(t, synthetic(target));
    assert.equal(current.summary.checks.length, 11);
    const diff = compareResults(reference, current);
    assert.equal(diff.shared.length, 7);
    assert.equal(diff.unpaired.length, 4);
    assert.deepEqual(diff.changes, []);
  }
});

test('incomplete preflight and interrupted suffixes remain incomplete', async t => {
  const files = synthetic('x86_64');
  const summary = JSON.parse(files[manifest]);
  summary.status = 'incomplete';
  const partial = { [clock]: files[clock], 'posix-baseline.json': files['posix-baseline.json'] };
  summary.checks = summary.checks.slice(0, 2).concat(resultPlan('x86_64').slice(2)
    .map((job, i) => ({ ...job, status: i === 0 ? 'incomplete' : 'skipped' })));
  partial[manifest] = json(summary);
  assert.equal((await parity(t, partial)).summary.status, 'incomplete');
  await assert.rejects(inspectResults({ ...partial, [pair]: files[pair] }, pins), /after an incomplete/);
  summary.preflight = { status: 'incomplete', reason: 'environment',
    detail: 'Source QNX SDP 8 and set QNXHUB_SSH to a trusted SSH alias or user@host.' };
  summary.checks = resultPlan('x86_64').map(job => ({ ...job, status: 'skipped' }));
  const result = await parity(t, { [manifest]: json(summary) });
  assert.equal(compareResults(result, await inspectResults(study, pins)).shared.length, 0);
  summary.preflight.detail = 'different text';
  await assert.rejects(inspectResults({ [manifest]: json(summary) }, pins), /preflight/);
});

test('wrong hashes, gaps, extra files, reordered checks and forged verdicts are rejected', async () => {
  await assert.rejects(inspectResults({ ...study, [clock]: study[clock] + '\n' }, pins), /SHA-256 mismatch/);
  await assert.rejects(inspectResults({ ...study, 'extra.json': '{}' }, pins), /Unexpected file/);
  // JSON.parse accepts duplicate keys. Rehashing those bytes must not make them canonical.
  const duplicate = study[clock].replace('"schema": 1,', '"schema": 0, "schema": 1,');
  const updated = JSON.parse(study[manifest]);
  updated.checks.find(job => job.file === clock).sha256 = hash(duplicate);
  await assert.rejects(inspectResults({ ...study, [clock]: duplicate, [manifest]: json(updated) }, pins),
    /original JSON formatting/);
  const missing = { ...study };
  delete missing[clock];
  await assert.rejects(inspectResults(missing, pins), /Missing report/);
  for (const alter of [
    s => s.checks.reverse(), s => s.checks.pop(), s => s.status = 'fail',
    s => s.preflight.system = 'QNX', s => s.checks[0].file = '../other.json',
    s => s.checks[0].extra = true,
  ]) {
    const summary = JSON.parse(study[manifest]);
    alter(summary);
    await assert.rejects(inspectResults({ ...study, [manifest]: json(summary) }, pins));
  }
  for (const alter of [
    r => r.passed = false, r => r.samples++, r => r.arch += 'x', r => r.digest = 'a'.repeat(64),
    r => r.results[0].budgetNs++, r => r.results[0].p99_ns = -1, r => r.other = true,
  ]) await assert.rejects(inspectResults(mutate(clock, alter), pins));
  for (const alter of [
    r => r.legacy.firstMismatch = null, r => r.fixed.actual[4] = 9,
    r => r.fixed.consumer = 'platform', r => r.fixed.mode = 'legacy', r => r.fixed.target = 'x86_64',
    r => r.fixed.scenario.events[0].value++, r => r.fixed.runtimeSha256 = 'a'.repeat(64),
    r => r.legacy.expected[0]++, r => r.legacy.caseSha256 = 'b'.repeat(64), r => r.extra = true,
  ]) await assert.rejects(inspectResults(mutate(pair, alter), pins));
});

test('measured failures agree with CLI and comparisons exclude timings and budget verdicts', async t => {
  const reference = await inspectResults(study, pins);
  const failed = mutate(clock, (r, job, summary) => {
    const row = r.results[0];
    row.max_ns = row.p99_ns = row.budgetNs + 1;
    r.passed = row.passed = row.withinBudget = false;
    job.status = summary.status = 'fail';
    job.failedProbes = ['clock'];
  });
  assert.deepEqual(compareResults(reference, await parity(t, failed)).changes, []);
  const changed = mutate(pair, (r, job) => {
    r.fixed.actual[4] = 9;
    Object.assign(r.fixed, evaluate(r.fixed.scenario, r.fixed.actual));
    job.status = 'fail';
    job.fixedFirstMismatch = 5;
  }, mutate(clock, r => r.results[0].status = 'fail', failed));
  assert.deepEqual(compareResults(reference, await parity(t, changed)).changes, [
    { file: clock, probe: 'clock', before: 'pass', after: 'fail' },
    { file: pair, mode: 'fixed', event: 5, before: 12, after: 9 },
  ]);
  assert.throws(() => compareResults(reference, { ...reference, sourceSha256: 'other' }), /same Hub/);
});

test('folder and batch reads reject ambiguous or oversized selections before reading any bytes', async () => {
  const list = Object.entries(study).map(([name, text]) => new File([text], name));
  assert.deepEqual({ ...await readResultFiles(list) }, study);
  for (const file of list) Object.defineProperty(file, 'webkitRelativePath', { value: 'run/' + file.name });
  assert.deepEqual({ ...await readResultFiles(list) }, study);
  const first = { name: manifest, size: 1, arrayBuffer() { assert.fail('unexpected read'); } };
  await assert.rejects(readResultFiles([first, first]), /Duplicate/);
  await assert.rejects(readResultFiles([first, { name: pair, size: 65537 }]), /64 KiB/);
  await assert.rejects(readResultFiles([{ ...first, webkitRelativePath: 'run/sub/manifest.json' }]), /nested/);
  await assert.rejects(readResultFiles([first, { name: 'other.json', size: 1 }]), /Unexpected/);
  const oversized = [first, ...resultPlan('host').slice(0, 4).map(job => ({ name: job.file, size: 65536 }))];
  await assert.rejects(readResultFiles(oversized), /256 KiB/);
  await assert.rejects(readResultFiles(new Array(13)), /1 to 12/);
  await assert.rejects(readResultFiles([new File([Uint8Array.of(255)], manifest)]), /UTF-8/);
  const bom = [new File(['\uFEFF' + study[manifest]], manifest), ...Object.entries(study)
    .filter(([name]) => name !== manifest).map(([name, text]) => new File([text], name))];
  await assert.rejects(inspectResults(await readResultFiles(bom), pins), /Invalid JSON/);
});

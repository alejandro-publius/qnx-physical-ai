import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  appendFileSync, copyFileSync, mkdtempSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { runExperiment, verifyExperiment } from '../genome/evidence.mjs';
import { encodePackets, simulate } from '../genome/model.mjs';

const source = fileURLToPath(new URL('../genome/', import.meta.url));
const sha256 = value => createHash('sha256').update(value).digest('hex');

function temporary(t, standalone = false) {
  const dir = mkdtempSync(join(tmpdir(), 'synthetic relay '));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  if (standalone) {
    for (const name of ['model.mjs', 'cli.mjs', 'evidence.mjs', 'run.sh', 'relay.c']) {
      copyFileSync(join(source, name), join(dir, name));
    }
  }
  return dir;
}

function cli(dir, ...args) {
  const result = spawnSync(process.execPath, [join(dir, 'cli.mjs'), ...args], {
    encoding: 'utf8', timeout: 65_000, env: { ...process.env, QNXHUB_SSH: '' },
  });
  assert.ifError(result.error);
  return result;
}

function fails(result) {
  assert.equal(result.status, 2, result.stderr);
  assert.equal(result.stdout, '');
  assert.ok(result.stderr.trim());
}

test('real host relay measures the default stream and matches every model counter', async () => {
  const report = await runExperiment();
  const sim = simulate();
  assert.equal(report.schema, 'qnx-hub/genome-v1');
  assert.deepEqual(report.config, { scenario: 'mixed', seed: 42, budget: 8, repair: false });
  assert.equal(report.target, 'host');
  assert.equal(report.transport, 'posix-pipe');
  assert.equal(report.streamSha256, sha256(encodePackets(sim)));
  assert.match(report.runtimeSha256, /^[a-f0-9]{64}$/);
  assert.deepEqual(report.summary, sim.summary);
  assert.deepEqual([report.complete, report.onTime, report.passed], [false, false, false]);
  const { p50Ns, p99Ns, maxNs } = report.timing;
  assert.ok([p50Ns, p99Ns, maxNs].every(Number.isSafeInteger));
  assert.ok(0 <= p50Ns && p50Ns <= p99Ns && p99Ns <= maxNs);
  assert.equal(verifyExperiment(report), report);
  assert.ok(!('packets' in report) && !('tiles' in report));
});

test('completeness and virtual deadlines are independent of relay timings', async () => {
  for (const [config, complete, onTime] of [
    [{ scenario: 'drop', budget: 1000 }, false, true],
    [{ scenario: 'mixed', repair: true }, true, false],
    [{ scenario: 'mixed', repair: true, budget: 60 }, true, true],
  ]) {
    const report = verifyExperiment(await runExperiment(config));
    assert.deepEqual(report.summary, simulate(config).summary);
    assert.deepEqual([report.complete, report.onTime, report.passed], [complete, onTime, complete && onTime]);
  }
});

test('verification rejects changed inputs, verdicts, counters and malformed fields', async () => {
  const report = await runExperiment({ scenario: 'clean' });
  const invalid = [
    { ...report, schema: 'other' },
    { ...report, createdAt: '2025-11-31T00:00:00.000Z' },
    { ...report, target: 'aarch64le', transport: 'qnx-msg' },
    { ...report, transport: 'qnx-msg' },
    { ...report, streamSha256: '0'.repeat(64) },
    { ...report, runtimeSha256: '0'.repeat(64) },
    { ...report, config: { ...report.config, repair: true } }, // Same packet bytes, different config.
    { ...report, config: { scenario: 'clean' } },
    { ...report, config: { ...report.config, seed: 0 } },
    { ...report, data: [] },
    { ...report, timing: { ...report.timing, extra: 0 } },
    { ...report, timing: { p50Ns: 2, p99Ns: 1, maxNs: 3 } },
    { ...report, timing: { ...report.timing, p50Ns: -1 } },
    { ...report, timing: { ...report.timing, maxNs: Number.MAX_SAFE_INTEGER + 1 } },
    { ...report, timing: { ...report.timing, maxNs: 10.2 } },
    { ...report, timing: null },
    { ...report, summary: { ...report.summary, extra: 0 } },
    null, [], {},
  ];
  for (const key of Object.keys(report.summary)) {
    invalid.push({ ...report, summary: { ...report.summary, [key]: report.summary[key] + 1 } });
  }
  for (const key of ['complete', 'onTime', 'passed']) invalid.push({ ...report, [key]: false });
  for (const bad of invalid) assert.throws(() => verifyExperiment(bad));
  let accessed = false;
  const getter = Object.defineProperty({ ...report }, 'config', {
    enumerable: true, get() { accessed = true; return report.config; },
  });
  assert.throws(() => verifyExperiment(getter));
  assert.equal(accessed, false);
});

test('invalid configs and targets stop before the relay, and unconfigured native runs never fall back', async () => {
  for (const invalid of [{ scenario: 'custom' }, { budget: 0 }, { seed: 1.25 }, { repair: 1 }, { packets: [] }]) {
    await assert.rejects(runExperiment(invalid));
  }
  await assert.rejects(runExperiment({}, 'host; exit 0'), /target/i);
  for (const target of ['x86_64', 'aarch64le']) {
    const result = cli(source, 'run', 'clean', target);
    fails(result);
    assert.match(result.stderr, /QNXHUB_SSH/);
  }
});

test('standalone CLI emits compact JSON on pass or policy miss and verifies it offline', t => {
  const dir = temporary(t, true);
  const path = join(dir, 'relay report.json');
  for (const [status, args] of [[1, []], [0, ['mixed', 'host', '42', '60', '--repair']]]) {
    const result = cli(dir, 'run', ...args);
    assert.equal(result.status, status, result.stderr);
    assert.equal(result.stdout.trim().split('\n').length, 1);
    const report = verifyExperiment(JSON.parse(result.stdout));
    assert.equal(report.passed, status === 0);
    assert.equal(report.config.repair, status === 0);
    writeFileSync(path, result.stdout);
    const checked = cli(dir, 'verify', path);
    assert.equal(checked.status, status, checked.stderr);
    assert.deepEqual(JSON.parse(checked.stdout), report);
  }
  for (const name of ['model.mjs', 'run.sh', 'relay.c']) {
    appendFileSync(join(dir, name), '\n');
    const changed = cli(dir, 'verify', path);
    fails(changed);
    assert.match(changed.stderr, /runtimeSha256/);
    copyFileSync(join(source, name), join(dir, name));
  }
});

test('CLI distinguishes malformed arguments and unsafe or oversized input files from policy misses', t => {
  const dir = temporary(t);
  const help = cli(source, '--help');
  assert.equal(help.status, 0);
  assert.match(help.stdout, /--repair/);
  for (const args of [
    ['run', 'mixed', 'host', '1e2'], ['run', 'clean', 'host', '10', '1001'],
    ['run', 'clean', 'host', '42', '8', '--extra'], ['verify'], ['unknown'],
  ]) fails(cli(source, ...args));
  const path = join(dir, 'report.json');
  writeFileSync(path, 'bad json');
  fails(cli(source, 'verify', path));
  writeFileSync(path, ' '.repeat(17 * 1024));
  const large = cli(source, 'verify', path);
  fails(large);
  assert.match(large.stderr, /regular file/);
  symlinkSync(path, path + '.link');
  fails(cli(source, 'verify', path + '.link'));
  fails(cli(source, 'verify', dir));
});

test('a faulty relay cannot return an extra field, incorrect counter, wrong transport or oversized output', t => {
  const dir = temporary(t, true);
  const baseline = cli(dir, 'run', 'clean');
  assert.equal(baseline.status, 0, baseline.stderr);
  const { transport, summary, timing } = JSON.parse(baseline.stdout);
  const raw = { transport, ...summary, ...timing };
  for (const [output, message] of [
    [JSON.stringify({ ...raw, extra: true }), /fields/],
    [JSON.stringify({ ...raw, accepted: 0 }), /accepted/],
    [JSON.stringify({ ...raw, transport: 'qnx-msg' }), /transport/],
    [JSON.stringify({ ...raw, p99Ns: -1 }), /timings/],
    ['x'.repeat(4097), /limit/],
  ]) {
    // Reject-only fixtures in a private copy, never the project's runner.
    writeFileSync(join(dir, 'run.sh'), `cat >/dev/null\nprintf '%s' '${output}'\n`);
    const result = cli(dir, 'run', 'clean');
    fails(result);
    assert.match(result.stderr, message);
  }
});

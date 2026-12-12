import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { before } from 'node:test';
import { fileURLToPath } from 'node:url';
import { runReplay } from '../replay/evidence.mjs';
import { evaluate } from '../replay/model.mjs';

const cli = fileURLToPath(new URL('../scripts/compare-targets.mjs', import.meta.url));
const source = name => readFileSync(new URL('../replay/' + name, import.meta.url));
const scenario = JSON.parse(source('late-score.json'));
async function runHost() {
  const legacy = await runReplay(scenario, 'scoreboard', 'legacy');
  const fixed = await runReplay(scenario, 'scoreboard', 'fixed');
  return { legacy, fixed };
}
let baseline, repeat;
before(async () => { [baseline, repeat] = await Promise.all([runHost(), runHost()]); });

function compare(t, ...pairs) {
  const dir = mkdtempSync(join(tmpdir(), 'compare reports-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const files = pairs.map((pair, i) => {
    const path = join(dir, i + '.json');
    writeFileSync(path, typeof pair === 'string' ? pair : JSON.stringify(pair));
    return path;
  });
  const result = spawnSync(process.execPath, [cli, ...files], { cwd: dir, encoding: 'utf8', timeout: 10_000 });
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  return { ...result, data: result.stdout ? JSON.parse(result.stdout) : null };
}

// Synthetic labels demonstrate why validity alone cannot establish execution
// on a particular machine. Only runHost above executes the real C programs.
function fixture(target, consumer = 'scoreboard', input = scenario) {
  const digest = data => createHash('sha256').update(data).digest('hex');
  const hashes = {};
  for (const file of ['model.mjs', 'run.sh', 'transport.h', consumer + '.c']) hashes[file] = digest(source(file));
  function report(mode) {
    return {
      ...baseline[mode], target, consumer, scenario: input, caseSha256: digest(JSON.stringify(input)),
      runtimeSha256: digest(JSON.stringify({ consumer, mode, target, hashes })),
    };
  }
  return { legacy: report('legacy'), fixed: report('fixed') };
}

test('two host C runs agree despite the shared legacy failure', t => {
  const { status, data, stderr } = compare(t, baseline, repeat);
  assert.equal(status, 0, stderr);
  assert.equal(data.comparison, 'host-repeat');
  assert.equal(data.identical, true);
  assert.equal(data.legacy.firstDifference, null);
  assert.deepEqual(data.legacy.host, {
    firstMismatch: 5, mismatches: [{ event: 5, actual: 9, expected: 12 }], recovery: 6,
  });
  assert.deepEqual(data.legacy.host, data.legacy.other);
  assert.deepEqual(data.fixed.other, { firstMismatch: null, mismatches: [], recovery: null });
});

test('synthetic target labels are recognized and provenance stays unverified', t => {
  for (const target of ['x86_64', 'aarch64le']) {
    const { status, data, stderr } = compare(t, baseline, fixture(target));
    assert.equal(status, 0, stderr);
    assert.equal(data.comparison, 'host-to-qnx');
    assert.equal(data.target, target);
    assert.match(data.scope, /unverified/);
  }
});

test('different outputs identify the first divergence per mode and all policy errors', t => {
  const other = fixture('x86_64');
  Object.assign(other.legacy, evaluate(scenario, other.fixed.actual));
  // Event 7 is a duplicate. A return to the expected value there is inconclusive.
  Object.assign(other.fixed, evaluate(scenario, [7, 8, 10, 12, 12, 0, 13, 1]));
  const { status, data, stderr } = compare(t, baseline, other);
  assert.equal(status, 1, stderr);
  assert.equal(data.identical, false);
  assert.deepEqual(data.legacy.firstDifference, { event: 5, host: 9, other: 12 });
  assert.deepEqual(data.fixed.firstDifference, { event: 6, host: 13, other: 0 });
  assert.deepEqual(data.fixed.other.mismatches, [
    { event: 6, actual: 0, expected: 13 }, { event: 8, actual: 1, expected: 14 },
  ]);
  assert.equal(data.fixed.other.recovery, null);
});

test('bad reports, mismatched pairs and a non-host baseline fail without a comparison', t => {
  const x86 = fixture('x86_64'), platform = fixture('host', 'platform');
  const renamed = fixture('host', 'scoreboard', { ...scenario, id: 'other-case' });
  const { legacy, fixed } = baseline;
  const invalid = [
    [], [baseline], [baseline, '{'], [baseline, { ...repeat, extra: true }],
    [x86, baseline], [baseline, { legacy: fixed, fixed: legacy }],
    [baseline, { legacy, fixed: x86.fixed }], [baseline, { legacy, fixed: platform.fixed }],
    [baseline, { legacy, fixed: renamed.fixed }], [baseline, renamed], [baseline, platform],
    [{ legacy: { ...legacy, passed: true }, fixed }, repeat],
    [baseline, { legacy, fixed: { ...fixed, actual: [1] } }],
    [baseline, { legacy: { ...legacy, target: 'x86_64' }, fixed: x86.fixed }],
  ];
  for (const args of invalid) {
    const result = compare(t, ...args);
    assert.equal(result.status, 2, result.stderr);
    assert.equal(result.stdout, '');
    assert.ok(result.stderr);
  }
});

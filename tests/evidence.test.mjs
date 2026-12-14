import assert from 'node:assert/strict';
import test from 'node:test';
import { compareReports, createReport, verifyReport } from '../lib/evidence.mjs';

// Synthetic readings exercise the report format without requiring an SDP or target.
const digest = '0123456789abcdef'.repeat(4);
const recipe = {
  id: 'timing-check', name: 'Timing check', version: '1.0.0', author: 'Tests',
  description: 'Test fixture', category: 'Timing', steps: ['clock', 'pipe'],
  samples: 200, budgetNs: { clock: 100 },
};

function reading(id, ns = 100, status = 'pass') {
  return { id, status, p50_ns: Math.floor(ns / 2), p99_ns: ns, max_ns: ns + 50 };
}

function run(overrides = {}) {
  return {
    schema: 1, target: 'host', system: 'Linux', arch: 'x86_64', samples: 200,
    results: [reading('clock'), reading('pipe')], ...overrides,
  };
}

const report = () => createReport(run(), recipe, digest);
const verify = value => verifyReport(value, recipe, 'host', digest);

test('a report round trips through JSON and uses the inclusive p99 budget, ignoring max', () => {
  const raw = run();
  const created = createReport(raw, recipe, digest);
  assert.deepEqual(created, {
    ...raw, recipeId: recipe.id, version: recipe.version, digest,
    createdAt: new Date(created.createdAt).toISOString(), passed: true,
    results: [
      { ...reading('clock'), budgetNs: 100, withinBudget: true, passed: true },
      { ...reading('pipe'), budgetNs: null, withinBudget: true, passed: true },
    ],
  });
  const parsed = JSON.parse(JSON.stringify(created));
  const verified = verify(parsed);
  assert.deepEqual(verified, created);
  assert.deepEqual(raw, run());
  raw.results[0].p99_ns = 1;
  parsed.results[0].p99_ns = 2;
  assert.equal(created.results[0].p99_ns, 100);
  assert.equal(verified.results[0].p99_ns, 100);
});

test('a missed budget and a failed probe independently fail the run and remain verifiable', () => {
  for (const results of [
    [reading('clock', 101), reading('pipe')],
    [reading('clock'), reading('pipe', 0, 'fail')],
  ]) {
    const created = createReport(run({ results }), recipe, digest);
    assert.equal(created.passed, false);
    assert.equal(created.results[0].withinBudget, results[0].p99_ns === 100);
    assert.equal(created.results[0].status, 'pass');
    assert.equal(created.results[0].passed, created.results[0].withinBudget);
    assert.equal(created.results[1].withinBudget, true);
    assert.equal(created.results[1].passed, results[1].status === 'pass');
    assert.deepEqual(verify(created), created);
  }
});

test('both QNX architectures support all six steps at the sample and timing bounds', () => {
  const steps = ['ipc', 'pulse', 'clock', 'shm', 'mutex', 'pipe'];
  for (const [target, samples] of [['x86_64', 20], ['aarch64le', 5000]]) {
    const native = { ...recipe, samples, steps, budgetNs: { pulse: 10_000_000_000, ipc: 1 } };
    const results = steps.map(id => reading(id, 0));
    results[0].max_ns = 0;
    results[1].p99_ns = 10_000_000_000;
    results[1].max_ns = Number.MAX_SAFE_INTEGER;
    const raw = run({ target, system: 'QNX', arch: target, samples, results });
    const created = createReport(raw, native, digest);
    assert.equal(verifyReport(created, native, target, digest).passed, true);
    assert.throws(() => verifyReport(created, native, 'host', digest), /target/);
  }
});

test('host previews cannot carry native steps or claim a QNX platform', () => {
  const darwin = run({ system: 'Darwin', arch: 'arm64' });
  assert.equal(verify(createReport(darwin, recipe, digest)).target, 'host');
  for (const id of ['ipc', 'pulse', 'custom']) {
    const raw = run({ results: [reading('clock'), reading(id)] });
    assert.throws(() => createReport(raw, { ...recipe, steps: ['clock', id] }, digest), /step/);
  }
  for (const platform of [
    { system: 'QNX' }, { arch: '' }, { arch: 'x86\n64' }, { target: 'linux' },
    { target: 'x86_64' }, { target: 'aarch64le', system: 'QNX', arch: 'arm64' },
    { target: 'x86_64', system: 'QNX', arch: 'aarch64le' },
  ]) {
    assert.throws(() => createReport(run(platform), recipe, digest), /host|target|QNX/);
    assert.throws(() => verify({ ...report(), ...platform }), /host|target|QNX/);
  }
});

test('malformed run structure, steps, statuses and quantiles are rejected', () => {
  for (const patch of [
    { schema: '1' }, { schema: 2 }, { samples: 19 }, { samples: 5001 },
    { samples: 20.5 }, { samples: '200' }, { passed: true }, { results: null },
    { results: [] }, { results: Array(2) }, { results: [reading('clock')] },
    { results: [reading('clock'), reading('clock')] }, { results: run().results.reverse() },
  ]) {
    assert.throws(() => createReport(run(patch), recipe, digest));
  }
  for (const patch of [
    { status: true }, { status: 'skipped' }, { budgetNs: 3 }, { p99_ns: '75' },
    { p50_ns: -1 }, { p99_ns: 100.1 }, { p50_ns: NaN }, { max_ns: Infinity },
    { max_ns: Number.MAX_SAFE_INTEGER + 1 }, { p50_ns: 101 }, { max_ns: 99 },
  ]) {
    const raw = run();
    Object.assign(raw.results[0], patch);
    assert.throws(() => createReport(raw, recipe, digest));
  }
});

test('omitted recipe options use defaults and invalid explicit values never disable gates', () => {
  const { samples, budgetNs, ...minimal } = recipe;
  const created = createReport(run(), minimal, digest);
  assert.equal(created.samples, 200);
  assert.deepEqual(created.results.map(row => row.budgetNs), [null, null]);
  for (const value of [null, [], 1, { mutex: 1 }, { clock: null }, { clock: 0 },
    { clock: 10_000_000_001 }, { clock: 1.1 }, { clock: '100' }, { clock: undefined }]) {
    assert.throws(() => createReport(run(), { ...recipe, budgetNs: value }, digest), /budget/);
  }
  for (const patch of [
    { samples: null }, { samples: 201 }, { id: 'Bad' }, { id: 'a'.repeat(65) },
    { version: '1.02.3' }, { version: '9007199254740992.0.0' }, { steps: ['pipe', 'clock'] },
  ]) {
    assert.throws(() => createReport(run(), { ...recipe, ...patch }, digest));
  }
  for (const bad of [undefined, digest.toUpperCase(), digest.slice(1), 'z'.repeat(64)]) {
    assert.throws(() => createReport(run(), recipe, bad), /digest/);
  }
});

test('verification checks run identity and recipe limits against independent inputs', () => {
  const created = report();
  for (const patch of [
    { recipeId: 'other' }, { version: '1.0.1' }, { samples: 201 }, { digest: 'b'.repeat(64) },
    { results: [...created.results].reverse() },
  ]) {
    assert.throws(() => verify({ ...created, ...patch }));
  }
  assert.throws(() => verifyReport(created, recipe, 'x86_64', digest), /target/);
  assert.throws(() => verifyReport(created, recipe, 'host', 'b'.repeat(64)), /digest/);
  for (const limit of [null, 101]) {
    const changed = report();
    changed.results[0].budgetNs = limit;
    assert.throws(() => verify(changed), /budget/);
  }
});

test('verification and comparison recompute both verdicts and reject malformed envelopes', () => {
  for (const mutate of [
    r => { r.results[0].p99_ns++; }, r => { r.results[1].status = 'fail'; },
    r => { r.results[0].withinBudget = false; }, r => { r.results[0].passed = 1; },
    r => { r.passed = false; }, r => { delete r.results[1].budgetNs; },
    r => { r.results[1].budgetNs = 0; }, r => { r.results[0].max_ns = -1; },
    r => { r.createdAt = '2026-02-29T00:00:00.000Z'; }, r => { r.createdAt = 'now'; },
    r => { r.digest = 'no'; }, r => { r.signature = 'trusted'; }, r => { r.results[0].extra = 0; },
    r => { r.results[0].id = r.results[1].id; }, r => { delete r.passed; },
  ]) {
    const changed = report();
    mutate(changed);
    assert.throws(() => verify(changed));
    assert.throws(() => compareReports(changed, report()));
    assert.throws(() => compareReports(report(), changed));
  }
});

test('unexpected fields, inherited values and accessors cannot supply evidence', () => {
  const inherited = Object.create(report());
  const extra = JSON.parse('{"__proto__":{"passed":true}}');
  assert.throws(() => verify(inherited));
  assert.throws(() => verify({ ...report(), ...extra }));
  const altered = report();
  Object.setPrototypeOf(altered.results, { entries() { return []; } });
  assert.throws(() => verify(altered), /results array/);
  const changed = report();
  let read = false;
  Object.defineProperty(changed.results[0], 'passed', { get() { read = true; return true; } });
  assert.throws(() => verify(changed));
  assert.equal(read, false);
});

test('p99 deltas match IDs across versions, order and budgets, with ties unchanged', () => {
  const before = report();
  const after = createReport(run({ results: [reading('pipe', 80), reading('clock', 102)] }),
    { ...recipe, steps: ['pipe', 'clock'], version: '1.1.0', budgetNs: { pipe: 75 } },
    'b'.repeat(64));
  assert.deepEqual(compareReports(before, after), [
    { id: 'clock', beforeNs: 100, afterNs: 102, deltaNs: 2, regressed: true },
    { id: 'pipe', beforeNs: 100, afterNs: 80, deltaNs: -20, regressed: false },
  ]);
  assert.ok(compareReports(before, before).every(row => !row.regressed && row.deltaNs === 0));
});

test('comparison refuses different recipes, platforms, sample counts or step sets', () => {
  const before = report();
  for (const patch of [
    { recipeId: 'other' }, { target: 'x86_64', system: 'QNX' }, { system: 'Darwin' },
    { arch: 'arm64' }, { samples: 201 }, { results: before.results.slice(1) },
    { results: [before.results[0], { ...before.results[1], id: 'mutex' }] },
  ]) {
    assert.throws(() => compareReports(before, { ...before, ...patch }), /Cannot compare/);
  }
});

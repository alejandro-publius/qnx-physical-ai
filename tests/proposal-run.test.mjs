import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { markdown, reviewProposal } from '../lib/proposal-run.mjs';
import { listVersions } from '../lib/registry.mjs';
import { buildPack, makeItem, readPayload } from '../web/pack.mjs';
import { propose, readProposal } from '../web/proposal.mjs';
import { deviceCase } from '../web/studio-case.mjs';

const cli = fileURLToPath(new URL('../scripts/proposal.mjs', import.meta.url));
const automation = await readPayload(
  readFileSync(new URL('../packs/automation.json', import.meta.url), 'utf8'),
);
const [twin, release, bench] = automation.items.map((row) => row.data);
const tracked = { ...twin, policy: 'tracked' };
const replay = { ...release.release.scenario, id: 'second-shift' };
const pipe = listVersions('pipe-check')[0];
const pack = async (data, notes = '') =>
  buildPack({
    title: 'Regression checks',
    author: 'Maintainer',
    notes,
    items: await Promise.all(data.map(makeItem)),
  });
const proposal = async (before, after) =>
  propose({
    base: await pack(before),
    head: await pack(after),
    summary: 'Check receiver behavior',
    author: 'A contributor',
  });

function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), 'hub proposals-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = (name) => join(dir, name);
  const save = (name, value) => writeFileSync(file(name), JSON.stringify(value));
  function stub(name, body = 'echo called >> "$LAB/called"; exit 1') {
    writeFileSync(file(name), '#!/bin/sh\nset -eu\n' + body, { mode: 0o700 });
  }
  stub('ssh');
  stub('qcc');
  function run(code, ...args) {
    const result = spawnSync(process.execPath, [cli, ...args], {
      cwd: dir,
      timeout: 90_000,
      encoding: 'utf8',
      env: { PATH: dir + ':' + process.env.PATH, LAB: dir, TMPDIR: '.', QNXHUB_SSH: 'unused' },
    });
    assert.ifError(result.error);
    assert.equal(result.signal, null);
    assert.equal(result.status, code, result.stderr || result.stdout.slice(0, 1000));
    return result;
  }
  return { file, save, run, stub };
}

test('CLI creates a verifiable proposal and reruns both packs with host C and a separate model change', async (t) => {
  const { file, save, run } = workspace(t);
  const head = await pack([tracked, release, bench, replay], 'Retain a copy of the restart stream.');
  save('base', automation);
  save('head', head);
  const summary = 'Track IDs | `late scans`\n## Unsafe heading\n$(touch "$LAB/called")';
  const create = run(0, 'create', 'base', 'head', '--summary', summary, '--author', 'Reviewer');
  const value = await readProposal(create.stdout);
  assert.deepEqual(value, await propose({ base: automation, head, summary, author: 'Reviewer' }));
  save('change', value);
  const dry = run(0, 'review', 'change', '--base', 'base');
  assert.match(dry.stdout, /Dry review/);
  assert.doesNotMatch(dry.stdout, /^## Unsafe heading/m);
  assert.match(dry.stdout, /Conveyor model/);
  const result = JSON.parse(run(0, 'review', 'change', '--run', '--json', '--base', 'base').stdout);
  assert.equal(result.status, 'pass');
  assert.equal(result.basePinned, true);
  assert.equal(result.proposalSha256, value.sha256);
  assert.equal(result.base.packSha256, automation.sha256);
  assert.equal(result.head.packSha256, head.sha256);
  assert.equal(result.base.counts.pass, 1);
  assert.equal(result.head.counts.pass, 2);
  assert.equal(result.head.counts.observed, 2);
  assert.deepEqual(
    result.changes.map((item) => item.change),
    ['modified', 'unchanged', 'unchanged', 'added'],
  );
  assert.equal(result.changes[0].impact.metrics.find((m) => m.label === 'Wrong bin').trend, 'better');
  assert.equal(result.head.results[0].selected, 'tracked');
  assert.deepEqual(result.blockers, []);
  assert.match(result.warnings.join(), /models/);
  assert.match(markdown(result), /Evidence by input/);
  for (const row of [result.base.results[1], result.head.results[1], result.head.results[3]]) {
    assert.equal(row.source, 'host-c');
    for (const pair of Object.values(row.pairs)) {
      assert.equal(pair.fixed.passed, true);
      assert.equal(pair.legacy.firstMismatch, 3);
    }
  }
  assert.equal(existsSync(file('called')), false);
});

test('dry review, incorrect pins and rejected data never launch compilers or target tools', async (t) => {
  const { file, save, run, stub } = workspace(t);
  stub('cc');
  const value = await proposal([pipe], [pipe, replay]);
  save('proposal', value);
  save('base', value.head);
  save('loose', replay);
  save('altered', { ...value, summary: 'Unverified text' });
  save('supplied', { ...value, status: 'pass', command: 'touch called' });
  symlinkSync('proposal', file('link'));
  const report = JSON.parse(run(0, 'review', 'proposal', '--json').stdout);
  assert.equal(report.status, 'dry-run');
  assert.equal(report.basePinned, false);
  assert.equal(report.base, null);
  assert.equal(report.head, null);
  for (const args of [
    ['review', 'proposal', '--run', '--base', 'base'],
    ['review', 'altered', '--run'],
    ['review', 'supplied', '--run'],
    ['review', 'link', '--run'],
    ['review', 'proposal', '--run', '--run'],
    ['review', 'proposal', '--target', 'x86_64'],
    ['merge', 'proposal', 'loose'],
    ['create', 'base', 'loose', '--author', 'A', '--summary', 'Bad input'],
  ]) {
    const result = run(2, ...args);
    assert.equal(result.stdout, '');
    assert.ok(result.stderr);
  }
  assert.equal(existsSync(file('called')), false);
});

test('a version bump cannot hide reduced sampling, dropped probes or relaxed or missing budgets', async () => {
  const a = { ...pipe, steps: ['clock', 'mutex', 'pipe'], budgetNs: { clock: 1e9, pipe: 1e9 } };
  const b = {
    ...a,
    version: '2.0.0',
    steps: ['clock', 'pipe'],
    samples: 20,
    budgetNs: { pipe: 2e9 },
  };
  const value = await proposal([a, bench], [b, twin]);
  const dry = await reviewProposal(value);
  const report = await reviewProposal(value, { run: true });
  assert.equal(report.status, 'fail');
  assert.equal(report.base.status, 'pass');
  assert.equal(report.head.status, 'pass');
  assert.deepEqual(dry.blockers, report.blockers);
  for (const reason of [
    /reduced samples/,
    /removed the mutex probe/,
    /removed the clock p99/,
    /relaxed the pipe p99/,
    /removed this input/,
  ])
    assert.match(report.blockers.join(), reason);
  assert.match(markdown(report), /p99 in ns/);
});

test('a retained case must still expose the legacy bug on each display after reordering', async (t) => {
  const { save, run } = workspace(t);
  const changed = structuredClone(replay);
  changed.events[2].value = changed.events[1].value;
  save('proposal', await proposal([replay, twin], [twin, changed]));
  const report = JSON.parse(run(1, 'review', 'proposal', '--run', '--json').stdout);
  assert.equal(report.status, 'fail');
  assert.equal(report.base.status, 'pass');
  assert.equal(report.head.status, 'pass');
  assert.equal(report.blockers.length, 2);
  assert.match(report.blockers.join(), /lost the legacy scoreboard mismatch/);
  assert.match(report.blockers.join(), /lost the legacy platform mismatch/);
});

test('extra fresh events cannot replace coverage of reconnects, old generations, repeats or late events', async () => {
  const event = (sequence) => ({ generation: 2, sequence, value: sequence });
  const a = { ...replay, events: [...replay.events, event(2), event(1)] };
  const b = { ...replay, events: [1, 2, 3, 4, 5].map(event) };
  const report = await reviewProposal(await proposal([a], [b]));
  for (const key of ['events', 'stale generations', 'reconnects', 'duplicates', 'late sequences'])
    assert.ok(
      report.blockers.some((reason) => reason.includes(key)),
      key,
    );
});

test('models and device recordings alone require review, while native and broken host runs are incomplete', async (t) => {
  const { save, run, stub, file } = workspace(t);
  stub('cc');
  const device = deviceCase('matrix');
  const native = listVersions('mailbox-pair')[0];
  for (const [input, status, reason] of [
    [device, 'observed', undefined],
    [native, 'incomplete', 'requires-qnx'],
    [pipe, 'incomplete', 'execution-error'],
  ]) {
    save('change', await proposal([input, twin], [input, tracked]));
    const report = JSON.parse(run(2, 'review', 'change', '--run', '--json').stdout);
    assert.equal(report.status, status);
    assert.equal(report.head.results[0].reason, reason);
    assert.equal(report.head.counts.pass, 0);
    assert.equal(report.head.results[1].status, 'observed');
    if (input === device) {
      assert.equal(report.head.results[0].source, 'host-recording');
      assert.match(report.changes[0].impact.source, /recording/);
    }
    assert.equal(existsSync(file('called')), input === pipe);
  }
});

test('a fixed receiver mismatch fails the gate even when the baseline passed', async (t) => {
  const { save, run, stub } = workspace(t);
  const one = (value) => ({ ...replay, events: [{ generation: 1, sequence: 1, value }] });
  save('change', await proposal([one(5)], [one(6)]));
  // Controlled output still goes through the runner's real schema and oracle.
  stub(
    'cc',
    `
    while [ "$1" != -o ]; do shift; done
    printf '#!/bin/sh\ncat >/dev/null\necho 5\n' > "$2"
    chmod 700 "$2"
  `,
  );
  const report = JSON.parse(run(1, 'review', 'change', '--run', '--json').stdout);
  assert.equal(report.base.status, 'pass');
  assert.equal(report.head.status, 'fail');
  assert.match(report.blockers.join(), /Fixed mismatch/);
});

test('offline three-way merge preserves independent local edits and writes no candidate on conflict', async (t) => {
  const { file, save, run, stub } = workspace(t);
  stub('cc');
  const value = await proposal([twin, pipe], [tracked, pipe]);
  save('change', value);
  const current = await pack([twin, pipe], 'Keep my note.');
  save('current', current);
  assert.deepEqual(
    await readPayload(run(0, 'merge', 'change', 'current').stdout),
    await pack([tracked, pipe], current.notes),
  );
  assert.deepEqual(JSON.parse(readFileSync(file('current'))), current);
  save('current', await pack([{ ...twin, parcel: 4 }, pipe]));
  const result = run(1, 'merge', 'change', 'current');
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /Merge conflict/);
  assert.equal(existsSync(file('called')), false);
});

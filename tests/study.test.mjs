import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { analyzeStudy } from '../replay/study.mjs';
import { DEFAULT_CASE } from '../lab/bench.mjs';

const raw = JSON.parse(readFileSync(new URL('../web/demo-study.json', import.meta.url)));
function gap(...indices) {
  const copy = structuredClone(raw);
  for (const n of indices) Object.assign(copy.commits[n], { actual: null, reason: 'No snapshot.' });
  return copy;
}

test('a pass after a regression does not hide earlier faults or later recurrences', () => {
  const r = analyzeStudy(raw);
  assert.deepEqual(r.counts, { pass: 3, fail: 3, unknown: 0 });
  assert.equal(r.firstFailure, 2);
  assert.equal(r.commits[2].firstMismatch, 5);
  assert.equal(r.expected[4], 12);
  assert.equal(r.exact, true);
  assert.deepEqual(
    r.transitions.map((t) => [t.type, t.from, t.to, t.exact]),
    [
      ['regression', 1, 2, true],
      ['recovery', 3, 4, true],
      ['regression', 4, 5, true],
    ],
  );
  r.commits[2].actual[4] = 12;
  assert.equal(raw.commits[2].actual[4], 9);
});

test('a recording gap bounds the regression and cannot count as success', () => {
  const r = analyzeStudy(gap(1, 3));
  assert.equal(r.firstFailure, 2);
  assert.equal(r.lastPassBeforeFailure, 0);
  assert.equal(r.exact, false);
  assert.deepEqual(
    r.transitions.map((t) => t.exact),
    [false, false, true],
  );
  const earlier = gap(1);
  earlier.commits[2].actual = raw.commits[0].actual;
  const test = analyzeStudy(earlier);
  assert.equal(test.exact, false);
  assert.equal(test.transitions[0].exact, true);
  const unconfirmed = analyzeStudy(gap(2, 3, 5));
  assert.equal(unconfirmed.firstFailure, null);
  assert.equal(unconfirmed.counts.unknown, 3);
});

test('titles, verdicts, missing baselines, duplicates and malformed recordings fail closed', () => {
  for (const change of [
    (c) => (c[1].id = c[0].id),
    (c) => (c[1].subject = '\u202etest'),
    (c) => (c[0].actual = c[2].actual),
    (c) => (c[2].status = 'pass'),
    (c) => c[2].actual.pop(),
    (c) => (c[2].actual[1] = 333),
    (c) => (c[2].reason = 'contradiction'),
  ]) {
    const sample = structuredClone(raw);
    change(sample.commits);
    assert.throws(() => analyzeStudy(sample));
  }
  assert.throws(() => analyzeStudy(gap(0)));
  assert.throws(() => analyzeStudy({ ...raw, commits: Array(65) }));
});

test('CLI roundtrip distinguishes mismatch, clean, and incomplete, and writes runnable reduced input', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'hub-study-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  function write(name, value) {
    const path = join(dir, name + '.json');
    writeFileSync(path, JSON.stringify(value));
    return path;
  }
  function cli(status, ...args) {
    const r = spawnSync(
      process.execPath,
      [fileURLToPath(new URL('../hub.mjs', import.meta.url)), ...args],
      { cwd: dir, encoding: 'utf8', timeout: 10000 },
    );
    assert.equal(r.status, status, r.stderr);
    return JSON.parse(r.stdout);
  }
  const scenario = write('sample', raw.scenario);
  assert.equal(cli(0, 'reduce', scenario).events.length, 3);
  const actual = raw.commits[2].actual;
  assert.deepEqual(cli(0, 'snapshot', scenario, write('actual', actual)), {
    scenario: raw.scenario,
    actual,
  });
  assert.equal(cli(1, 'diagnose', write('data', raw)).firstFailure, 2);
  assert.equal(
    cli(0, 'diagnose', write('clean', { ...raw, commits: raw.commits.slice(0, 2) })).counts.pass,
    2,
  );
  assert.equal(cli(2, 'diagnose', write('gaps', gap(2, 3, 5))).counts.unknown, 3);
  assert.equal(cli(0, 'bench', write('config', DEFAULT_CASE)).sweep.length, 14);
});

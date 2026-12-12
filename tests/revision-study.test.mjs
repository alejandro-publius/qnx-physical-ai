import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { readStudy } from '../lib/revision-study.mjs';
import { analyzeStudy } from '../replay/study.mjs';

const scenario = {
  schema: 'qnx-hub/replay-v1', id: 'test',
  events: [{ generation: 1, sequence: 1, value: 5 }],
};
const ok = { scenario, actual: [5] };
const miss = { scenario, actual: [2] };

function temp(t) {
  const root = mkdtempSync(join(tmpdir(), 'hub study '));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function history(t, format = 'sha1') {
  const repo = temp(t);
  const path = '.capture/test readings.json';
  const file = join(repo, path);
  mkdirSync(join(repo, '.capture'));
  function git(...args) {
    return execFileSync('git', ['-C', repo, '-c', 'core.hooksPath=/dev/null',
      '-c', 'user.name=Hub test', '-c', 'user.email=hub@example.invalid', ...args], {
      encoding: 'utf8', stdio: 'pipe', timeout: 8000,
      env: { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' },
    }).trim();
  }
  git('init', '--quiet', '--template=', '--initial-branch=main', '--object-format=' + format);
  function commit(value, subject = 'Sample') {
    rmSync(file, { force: true });
    if (value === 'symlink') symlinkSync(JSON.stringify(ok), file);
    else if (value !== undefined) writeFileSync(file, Buffer.isBuffer(value) ? value : JSON.stringify(value));
    git('add', '-A');
    git('commit', '--quiet', '--allow-empty', '-m', subject);
    return git('rev-parse', 'HEAD');
  }
  return { repo, path, file, git, commit };
}

test('study reads exact refs and committed bytes without touching a dirty worktree or invoking filters', async t => {
  const { repo, path, file, git, commit } = history(t);
  const first = commit(ok, 'Baseline');
  git('tag', 'base');
  const last = commit(miss, 'Fault\u202e' + 'x'.repeat(200));
  const dirty = 'Uncommitted content';
  writeFileSync(file, dirty);
  writeFileSync(join(repo, '.gitattributes'), '*.json filter=test');
  git('config', 'filter.test.smudge', 'touch CALLED');
  git('config', 'filter.test.clean', 'touch CALLED');
  git('config', 'core.fsmonitor', 'touch CALLED');
  const input = { repo, path, good: 'refs/tags/base', bad: 'refs/heads/main' };
  const result = await readStudy(input);
  assert.deepEqual(result.commits.map(c => c.id), [first, last]);
  assert.deepEqual(result.commits.map(c => c.actual), [[5], [2]]);
  assert.ok(result.commits[1].subject.length <= 120);
  assert.doesNotMatch(result.commits[1].subject, /\u202e/);
  assert.equal(analyzeStudy(result).firstFailure, 1);
  assert.equal(readFileSync(file, 'utf8'), dirty);
  assert.equal(existsSync(join(repo, 'CALLED')), false);
});

test('gaps, symlinks, altered inputs, fake verdicts and malformed captures stay unknown', async t => {
  const { repo, path, commit } = history(t);
  const good = commit(ok);
  commit(undefined);
  commit('symlink');
  commit({ ...ok, scenario: { ...scenario, id: 'another' } });
  commit({ ...miss, passed: true });
  commit({ scenario, actual: [5, 6] });
  commit({ scenario, actual: ['5'] });
  commit(Buffer.alloc(16385, 32));
  commit(Buffer.from([0xff]));
  commit(Buffer.from('{'));
  const bad = commit(miss);
  const result = await readStudy({ repo, path, good, bad });
  const gaps = result.commits.slice(1, -1);
  assert.equal(gaps.length, 9);
  assert.ok(gaps.every(c => c.actual === null && c.reason));
  assert.match(gaps[0].reason, /missing/);
  assert.match(gaps[1].reason, /Symlink/);
  assert.match(gaps[2].reason, /differs/);
  assert.match(gaps[6].reason, /16 KiB/);
  const report = analyzeStudy(result);
  assert.deepEqual(report.counts, { pass: 1, fail: 1, unknown: 9 });
  assert.equal(report.exact, false);
  assert.equal(report.transitions[0].exact, false);
});

test('invalid endpoints, ambiguous revisions and nonliteral paths fail closed', async t => {
  const { repo, path, git, commit } = history(t);
  const good = commit(ok);
  const altered = commit({ ...ok, scenario: { ...scenario, events: [{ ...scenario.events[0], value: 9 }] } });
  const link = commit('symlink');
  const bad = commit(miss);
  const input = { repo, path, good, bad };
  for (const invalid of ['main', good.slice(0, 8), 'HEAD~1', 'HEAD^{tree}', '--all', 'refs/heads/main:foo']) {
    await assert.rejects(readStudy({ ...input, good: invalid }), /full commit/);
  }
  for (const invalid of ['../data.json', '/tmp/foo.json', '*.json', '.git/foo.json', ':(glob)foo.json', 'a\\b.json']) {
    await assert.rejects(readStudy({ ...input, path: invalid }), /relative/);
  }
  await assert.rejects(readStudy({ ...input, bad: altered }), /differs/);
  await assert.rejects(readStudy({ ...input, good: link }), /Symlinks/);
  await assert.rejects(readStudy({ ...input, bad: good }), /different revisions/);
  await assert.rejects(readStudy({ ...input, bad: git('rev-parse', 'HEAD^{tree}') }), /directly/);
  const alias = join(temp(t), 'alias');
  symlinkSync(repo, alias);
  await assert.rejects(readStudy({ ...input, repo: alias }), /symlinks/);
});

test('SHA-256 Git repositories follow only the first parent of a merge', async t => {
  const { repo, path, git, commit } = history(t, 'sha256');
  const good = commit(ok);
  const main = commit(ok);
  const tree = git('rev-parse', 'HEAD^{tree}');
  const side = git('commit-tree', tree, '-p', good, '-m', 'side');
  const bad = git('commit-tree', tree, '-p', main, '-p', side, '-m', 'merge');
  const result = await readStudy({ repo, path, good, bad });
  assert.deepEqual(result.commits.map(c => c.id), [good, main, bad]);
  assert.equal(good.length, 64);
  await assert.rejects(readStudy({ repo, path, good: side, bad }), /first-parent/);
});

test('first-parent walk accepts 64 inclusive and rejects 65 revisions', async t => {
  const { repo, path, git, commit } = history(t);
  const good = commit(ok);
  const tree = git('rev-parse', 'HEAD^{tree}');
  let bad = good;
  for (let n = 2; n <= 64; n++) bad = git('commit-tree', tree, '-p', bad, '-m', 'Capture ' + n);
  const result = await readStudy({ repo, path, good, bad });
  assert.equal(result.commits.length, 64);
  const overflow = git('commit-tree', tree, '-p', bad, '-m', 'Capture 65');
  await assert.rejects(readStudy({ repo, path, good, bad: overflow }), /64 commits/);
});

test('the optional fixture captures a real C recovery and recurrence and refuses directory reuse', t => {
  const repo = join(temp(t), 'new');
  const script = fileURLToPath(new URL('../scripts/revision-fixture.mjs', import.meta.url));
  const run = () => spawnSync(process.execPath, [script, repo], { timeout: 90000, encoding: 'utf8' });
  const first = run();
  assert.equal(first.status, 0, first.stderr);
  const report = analyzeStudy(JSON.parse(first.stdout));
  assert.deepEqual(report.counts, { pass: 3, fail: 3, unknown: 0 });
  assert.deepEqual(report.transitions.map(x => x.type), ['regression', 'recovery', 'regression']);
  assert.equal(report.commits[2].firstMismatch, 5);
  assert.equal(run().status, 2);
});

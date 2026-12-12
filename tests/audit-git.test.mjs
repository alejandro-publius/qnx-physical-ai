import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { auditGit } from '../lib/audit-git.mjs';

const cli = fileURLToPath(new URL('../scripts/audit-git.mjs', import.meta.url));

function fixture(t, format = 'sha1') {
  const repo = mkdtempSync(join(tmpdir(), 'hub git audit '));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', ['-C', repo, '-c', 'core.hooksPath=/dev/null',
    '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', ...args], {
    encoding: 'utf8', stdio: 'pipe', timeout: 8000,
    env: { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' },
  }).trim();
  git('init', '-q', '--template=', '--initial-branch=main', '--object-format=' + format);
  const put = (name, value, options) => writeFileSync(join(repo, name), value, options);
  function commit() {
    git('add', '-A');
    git('commit', '--quiet', '--allow-empty', '-m', 'Checkpoint');
    return git('rev-parse', 'HEAD');
  }
  return { repo, git, put, commit };
}

test('reads raw committed bytes despite replacement refs, attributes, hooks and a dirty worktree', async t => {
  const { repo, git, put, commit } = fixture(t);
  put('.gitattributes', '*.c export-ignore filter=trap diff=trap\n');
  put('CMakeLists.txt', 'find_package(OpenSSL 1.1 REQUIRED)');
  put('event loop.c', 'epoll_wait(0, 0, 0, 0);');
  const before = commit();
  put('CMakeLists.txt', 'find_package(OpenSSL 3.0 REQUIRED)');
  put('event loop.c', 'pipe(0);');
  const after = commit();
  git('replace', before, after);
  put('event loop.c', 'dirty content');
  put('new.c', 'MsgSend(0);');
  mkdirSync(join(repo, '.git/hooks'), { recursive: true });
  put('.git/hooks/post-checkout', '#!/bin/sh\ntouch CALLED\n', { mode: 0o755 });
  for (const key of ['filter.trap.smudge', 'filter.trap.clean', 'diff.trap.textconv', 'core.fsmonitor']) {
    git('config', key, 'touch CALLED');
  }
  const index = readFileSync(join(repo, '.git/index'));
  const pair = await auditGit(repo, before, after);
  assert.deepEqual(pair.revisions, { before, after });
  assert.deepEqual(pair.delta.retained, 1);
  assert.equal(pair.delta.removed[0].label, 'epoll_wait()');
  assert.equal(pair.delta.dependencies.changed[0].before.version, '1.1');
  assert.equal(pair.delta.dependencies.changed[0].after.version, '3.0');
  assert.equal(pair.delta.incomplete, false);
  assert.deepEqual(pair.after.recipe.steps, ['pipe']);
  const json = execFileSync(process.execPath, [cli, repo, before, after, '--json'], {
    encoding: 'utf8', timeout: 15000, env: { ...process.env, GIT_DIR: '/dev/null', GIT_OBJECT_DIRECTORY: '/dev/null' },
  });
  assert.deepEqual(JSON.parse(json), pair);
  assert.ok(!json.includes(repo));
  assert.equal(readFileSync(join(repo, 'event loop.c'), 'utf8'), 'dirty content');
  assert.deepEqual(readFileSync(join(repo, '.git/index')), index);
  assert.equal(existsSync(join(repo, 'CALLED')), false);
});

test('works at both endpoints of a three-commit shallow SHA-256 history', async t => {
  const { repo, git, put, commit } = fixture(t, 'sha256');
  commit();
  put('file.h', '#include <sys/eventfd.h>');
  const before = commit();
  commit();
  put('file.h', '#include <sys/neutrino.h>');
  const after = commit();
  put('.git/shallow', before + '\n');
  assert.equal(git('rev-list', '--count', 'HEAD'), '3');
  assert.equal(before.length, 64);
  const result = await auditGit(repo, before, after);
  assert.equal(result.delta.added[0].label, 'sys/neutrino.h');
  assert.equal(result.delta.removed[0].label, 'sys/eventfd.h');
  assert.equal(result.delta.incomplete, false);
});

test('skips symlinks, submodules, binary, LFS pointers, invalid encoding and oversized blobs explicitly', async t => {
  const { repo, git, put, commit } = fixture(t);
  put('real.c', 'pipe(0);', { mode: 0o755 });
  const before = commit();
  symlinkSync('real.c', join(repo, 'link.c'));
  put('raw.c', Buffer.from([0, 1, 2]));
  put('bad.c', Buffer.from([255]));
  put('large.h', Buffer.alloc(1048577, 32));
  put('pointer.c', 'version https://git-lfs.github.com/spec/v1\noid sha256:123\n');
  mkdirSync(join(repo, 'vendor'));
  put('vendor/ignored.h', 'MsgReceive(0);');
  git('add', '-A');
  git('update-index', '--add', '--cacheinfo', '160000,' + before + ',subproject');
  git('commit', '-qm', 'Partial');
  const result = await auditGit(repo, before, git('rev-parse', 'HEAD'));
  assert.equal(result.delta.incomplete, true);
  assert.equal(result.after.summary.skipped, 6);
  assert.equal(result.after.summary.files, 1);
  assert.deepEqual(result.after.recipe.steps, ['pipe']);
  assert.deepEqual(result.after.skipped.map(item => item.reason),
    ['Invalid UTF-8', 'Over 1 MiB', 'Symlink', 'Git LFS pointer', 'Binary file', 'Submodule']);
});

test('rejects revisions other than full local commit IDs and refuses missing objects', async t => {
  const { repo, git, put, commit } = fixture(t);
  const before = commit();
  put('source.c', 'pipe(0);');
  const after = commit();
  for (const ref of ['HEAD', 'refs/heads/main', '--all', before.slice(0, 8), before + '\n']) {
    await assert.rejects(auditGit(repo, ref, after), /full lowercase/);
  }
  await assert.rejects(auditGit(repo, before, before), /different/);
  await assert.rejects(auditGit(repo, before, git('rev-parse', 'HEAD^{tree}')), /commit/);
  await assert.rejects(auditGit(repo, 'a'.repeat(40), after), /commit/);
  assert.equal(spawnSync(process.execPath, [cli, repo, 'HEAD', after]).status, 2);
  const oid = git('rev-parse', 'HEAD:source.c');
  rmSync(join(repo, '.git', 'objects', oid.slice(0, 2), oid.slice(2)));
  await assert.rejects(auditGit(repo, before, after), /blob|Git read/);
});

test('refuses excessive file counts and total bytes even for repeated identical blobs', async t => {
  const { repo, put, commit } = fixture(t);
  const first = commit();
  for (let i = 0; i < 9; i++) put(i + '.c', Buffer.alloc(1048576, 32));
  const oversized = commit();
  await assert.rejects(auditGit(repo, first, oversized), /8 MiB/);
  for (let i = 9; i <= 500; i++) put(i + '.c', '');
  const tooMany = commit();
  await assert.rejects(auditGit(repo, first, tooMany), /500 tracked/);
});

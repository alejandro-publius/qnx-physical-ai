import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { machine, release, tmpdir, type } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), 'hub-ports-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function check(cwd, args, failure) {
  const run = spawnSync(process.execPath, ['ports/check.mjs', ...args], {
    cwd, encoding: 'utf8', timeout: 30_000,
  });
  assert.ifError(run.error);
  assert.equal(run.signal, null);
  if (failure) {
    assert.notEqual(run.status, 0, run.stdout);
    assert.match(run.stderr, failure);
    assert.doesNotMatch(run.stdout, /hub_end=ok/);
  } else {
    assert.equal(run.status, 0, run.stderr);
  }
  return run.stdout;
}

if (process.env.HUB_PORT_INTEGRATION === '1') {
  for (const id of ['sqlite', 'zlib', 'libpng', 'curl']) {
    test(`${id} host run verifies locally and fails the QNX target requirement`, t => {
      const log = join(workspace(t), id + '.log');
      const text = check(root, [id]);
      const [header, library] = text.split('\n');
      assert.match(header, /^hub_port=1 source=[a-f0-9]{64} /);
      assert.ok(header.includes(` system=${type()} release=${release()} machine=${machine()} arch=`));
      assert.match(header, / arch=(x86_64|aarch64|other)$/);
      assert.ok(library.startsWith(`library=${id} version=`));
      assert.ok(text.endsWith('hub_end=ok\n'));
      writeFileSync(log, text);
      check(root, [id, '--verify', log]);
      check(root, [id, '--verify', log, '--require', 'qnx-x86_64'], /host.*qnx-x86_64/);
    });
  }

  test('SQLite refuses stale evidence and detects a commit in the rollback path', t => {
    const dir = workspace(t);
    for (const path of ['ports', 'web/port-report.mjs']) {
      cpSync(join(root, path), join(dir, path), { recursive: true });
    }
    const source = join(dir, 'ports/sqlite/probe.c');
    const original = readFileSync(source, 'utf8');
    const log = join(dir, 'sqlite.log');
    writeFileSync(log, check(dir, ['sqlite']));
    writeFileSync(source, original + '\n/* Comment only. */\n');
    check(dir, ['sqlite', '--verify', log], /source differs/i);
    writeFileSync(log, check(dir, ['sqlite']));
    check(dir, ['sqlite', '--verify', log]);

    const broken = original.replace('execute(db, "ROLLBACK")', 'execute(db, "COMMIT")');
    assert.notEqual(broken, original);
    writeFileSync(source, broken);
    check(dir, ['sqlite'], /rollback: unexpected counts: 1 0 1 0/);
  });
}

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { auditDirectory } from '../lib/audit.mjs';

const script = fileURLToPath(new URL('../scripts/audit.mjs', import.meta.url));
const cli = (...args) => execFileSync(process.execPath, [script, ...args], { encoding: 'utf8', timeout: 10000 });
async function temp(t) {
  const dir = await mkdtemp(join(tmpdir(), 'hub-audit-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test('bounded traversal skips symlinks, non-source trees, binary and oversized input', async t => {
  const dir = await temp(t);
  await mkdir(join(dir, 'src'));
  await mkdir(join(dir, 'vendor'));
  await writeFile(join(dir, 'src/ok.c'), 'pipe(0);');
  await writeFile(join(dir, 'vendor/foo.c'), 'MsgSend(0);');
  await writeFile(join(dir, 'big.h'), Buffer.alloc(1048577));
  await writeFile(join(dir, 'data.cpp'), Buffer.from([255]));
  await writeFile(join(dir, 'null.c'), Buffer.from([0, 10]));
  await symlink(join(dir, 'src'), join(dir, 'alias'));
  await symlink(join(dir, 'vendor/foo.c'), join(dir, 'link.c'));
  const result = await auditDirectory(dir);
  assert.deepEqual(result.recipe.steps, ['pipe']);
  assert.equal(result.summary.files, 1);
  assert.equal(result.summary.skipped, 5);
  assert.deepEqual(result.skipped.map(s => s.path), ['alias', 'big.h', 'data.cpp', 'link.c', 'null.c']);
  assert.deepEqual(JSON.parse(cli(dir, '--json')), result);
  await assert.rejects(auditDirectory(join(dir, 'alias')), /without symlinks/);
  await assert.rejects(auditDirectory(join(dir, 'src/ok.c')), /directory/);
});

test('CLI emits deterministic comparisons with the current tree first in argv', async t => {
  const before = await temp(t), after = await temp(t);
  await writeFile(join(before, 'CMakeLists.txt'), 'find_package(Boost 1.7)');
  await writeFile(join(after, 'CMakeLists.txt'), 'find_package(Boost 1.8)');
  const output = cli(after, before, '--json');
  assert.equal(output, cli('--json', after, before));
  assert.ok(!output.includes(before) && !output.includes(after));
  const pair = JSON.parse(output);
  assert.equal(pair.delta.dependencies.changed[0].after.version, '1.8');
  assert.equal(pair.before.dependencies[0].version, '1.7');
  assert.match(cli(after, before), /Boost 1.7 → 1.8/);
  assert.equal(spawnSync(process.execPath, [script, '--unknown']).status, 2);
});

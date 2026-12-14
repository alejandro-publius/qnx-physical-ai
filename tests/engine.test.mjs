import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  renameSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { compileBundle, installBundle, runHost } from '../lib/engine.mjs';
import { verifyReport } from '../lib/evidence.mjs';

const recipe = {
  id: 'host-check', name: 'POSIX checks', author: 'Tests', version: '1.0.0',
  description: 'Check four POSIX primitives.', category: 'Diagnostics',
  steps: ['pipe', 'mutex', 'shm', 'clock'], samples: 200, budgetNs: {},
};
const limit = { ...recipe, steps: ['pipe'], budgetNs: { pipe: 1 } };
const manifest = '.qnxhub/manifest.json';
const workflow = '.github/workflows/qnx-hub.yml';
const launcher = '.qnxhub/run.mjs';

function temporary(t) {
  const dir = mkdtempSync(join(tmpdir(), 'qnx hub testing-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function run(cwd, ...args) {
  const result = spawnSync(process.execPath, [launcher, ...args], {
    cwd, encoding: 'utf8', timeout: 90_000, env: { ...process.env, QNXHUB_SSH: '' },
  });
  assert.ifError(result.error);
  return result;
}

test('compilation normalizes recipe order and binds target, recipe, runner and evidence bytes', async () => {
  const budgetNs = { clock: 20_000, mutex: 50_000 };
  const first = await compileBundle({ ...recipe, budgetNs }, 'host');
  const reverse = Object.fromEntries(Object.entries(recipe).reverse());
  const second = await compileBundle({
    ...reverse, budgetNs: { mutex: 50_000, clock: 20_000 },
  }, 'host');
  assert.deepEqual(first, second);
  assert.match(first.digest, /^[0-9a-f]{64}$/);
  assert.equal(first.workflow, first.files[workflow]);
  assert.ok(first.workflow.includes(first.digest));
  const { digest, ...lock } = JSON.parse(first.files[manifest]);
  assert.equal(digest, first.digest);
  const sha = text => createHash('sha256').update(text).digest('hex');
  assert.equal(sha(JSON.stringify(lock)), first.digest);
  assert.equal(Object.keys(lock.sha256).length, 5);
  for (const [file, hash] of Object.entries(lock.sha256)) assert.equal(sha(first.files[file]), hash);
  assert.ok(first.workflow.includes(lock.sha256[launcher]));
  for (const changed of [
    { ...recipe, budgetNs, samples: 201 },
    { ...recipe, budgetNs, steps: [...recipe.steps].reverse() },
    { ...recipe, budgetNs, version: '1.0.1' },
    recipe,
  ]) assert.notEqual((await compileBundle(changed, 'host')).digest, first.digest);
  const targets = await Promise.all(['host', 'aarch64le', 'x86_64'].map(target => compileBundle(recipe, target)));
  assert.equal(new Set(targets.map(bundle => bundle.digest)).size, 3);
});

test('rejects unknown targets, native host steps and non-data recipe inputs', async () => {
  for (const target of ['host\n', 'qnx', '__proto__', null, ['host']]) {
    await assert.rejects(compileBundle(recipe, target), /target/i);
  }
  for (const id of ['ipc', 'pulse']) {
    await assert.rejects(runHost({ ...recipe, steps: [id] }), /requires a QNX/);
    await compileBundle({ ...recipe, steps: [id] }, 'x86_64');
  }
  for (const changes of [
    { steps: ['clock', 'clock'] }, { steps: ['clock; exit 0'] },
    { samples: '200' }, { run: 'echo unexpected' }, { budgetNs: { constructor: 12 } },
  ]) await assert.rejects(compileBundle({ ...recipe, ...changes }, 'host'));
});

test('manual workflows use restricted permissions, pinned actions and isolated native runners', async () => {
  const name = '$(printf unsafe) ' + '$' + '{{ secrets.NEVER }}';
  for (const target of ['host', 'x86_64', 'aarch64le']) {
    const { workflow: text } = await compileBundle({ ...recipe, name }, target);
    assert.match(text, /^on:\n  workflow_dispatch:\n\npermissions:\n  contents: read\n\njobs:/m);
    assert.doesNotMatch(text, /push:|pull_request|secrets\.|unsafe|continue-on-error/);
    assert.match(text, /persist-credentials: false/);
    assert.match(text, /package-manager-cache: false/);
    assert.match(text, /!cancelled\(\) && steps\.probes\.outputs\.report != ''/);
    const pins = [...text.matchAll(/uses: (\S+)@([a-f0-9]{40}) # v\d+$/gm)];
    assert.deepEqual(pins.map(match => match[1]), ['actions/checkout', 'actions/setup-node', 'actions/upload-artifact']);
    if (target === 'host') {
      assert.match(text, /runs-on: ubuntu-24.04/);
      assert.doesNotMatch(text, /self-hosted|QNXHUB_SSH/);
    } else {
      assert.ok(text.includes(`runs-on: [self-hosted, linux, qnx8, ${target}]`));
      assert.match(text, /github\.ref == .*github\.event\.repository\.default_branch.*!github\.event\.repository\.fork/);
      assert.match(text, /"\$GITHUB_REF" == "refs\/heads\/\$DEFAULT_BRANCH"/);
      assert.match(text, /QNXHUB_SSH/);
    }
  }
});

test('installer creates a portable bundle, preserves unrelated content and never overwrites', async t => {
  const root = temporary(t);
  const dir = join(root, 'new directory', 'repository');
  const bundle = await compileBundle(recipe, 'host');
  const paths = await installBundle(structuredClone(bundle), dir);
  assert.deepEqual(paths, Object.keys(bundle.files));
  assert.equal(paths.at(-1), workflow);
  for (const path of paths) assert.equal(readFileSync(join(dir, path), 'utf8'), bundle.files[path]);
  await assert.rejects(installBundle(bundle, dir), /overwrite/);
  const collision = join(root, workflow);
  mkdirSync(join(root, '.github/workflows'), { recursive: true });
  writeFileSync(collision, 'mine');
  await assert.rejects(installBundle(bundle, root), /overwrite/);
  assert.equal(readFileSync(collision, 'utf8'), 'mine');
  assert.ok(!existsSync(join(root, '.qnxhub')));
  const check = run(dir, '--verify', bundle.digest);
  assert.equal(check.status, 0, check.stderr);
  assert.equal(check.stdout.trim(), bundle.digest);
  const out = run(dir);
  assert.equal(out.status, 0, out.stderr);
  const report = verifyReport(JSON.parse(out.stdout), recipe, 'host', bundle.digest);
  assert.deepEqual(report.results.map(row => row.id), recipe.steps);
});

test('installer rejects edited bundles and unsafe paths before writing anything', async t => {
  const root = temporary(t);
  const bundle = await compileBundle(recipe, 'host');
  for (const extra of ['../escape', '/absolute', 'nested/../../outside', '.qnxhub/run.mjs', '.github/workflows/other.yml']) {
    const bad = structuredClone(bundle);
    bad.files[extra] = 'unexpected';
    await assert.rejects(installBundle(bad, join(root, 'repo')), /differ/);
  }
  await assert.rejects(installBundle({ ...bundle, digest: 'a'.repeat(64) }, root), /differ/);
  await assert.rejects(installBundle({ ...bundle, workflow: 'changed' }, root), /differ/);
  assert.deepEqual(readdirSync(root), []);
});

test('installer rejects directory links, file links and dangling links at every depth', async t => {
  const root = temporary(t);
  const outside = join(root, 'outside');
  mkdirSync(outside);
  const bundle = await compileBundle(recipe, 'host');
  const links = ['', '.github', '.github/workflows', '.qnxhub', '.qnxhub/runtime', launcher, workflow];
  for (const [i, link] of links.entries()) {
    const dir = join(root, String(i));
    const path = join(dir, link);
    mkdirSync(join(path, '..'), { recursive: true });
    symlinkSync(link === workflow ? join(outside, 'dangling') : outside, path);
    await assert.rejects(installBundle(bundle, dir), /symlink/i);
    if (link) assert.ok(!existsSync(join(dir, '.qnxhub/recipe.json')));
  }
  await assert.rejects(installBundle(bundle, join(root, '0', 'repo')), /symlink/i);
  assert.deepEqual(readdirSync(outside), []);
});

test('installed command checks all file bytes, expected digest and symlinks before loading probes', async t => {
  const dir = temporary(t);
  const bundle = await compileBundle(recipe, 'host');
  await installBundle(bundle, dir);
  for (const [name, text] of Object.entries(bundle.files)) {
    const path = join(dir, name);
    const changed = name.endsWith('evidence.mjs') ? 'throw Error("loaded invalid code")' : text + ' ';
    writeFileSync(path, changed);
    const result = run(dir);
    assert.equal(result.status, 2, name);
    assert.match(result.stderr, /mismatch/, name);
    assert.equal(result.stdout, '');
    writeFileSync(path, text);
  }
  for (const args of [['--verify', '0'.repeat(64)], ['--verify', 'invalid'], ['--typo'], ['']]) {
    assert.equal(run(dir, ...args).status, 2);
  }
  const path = join(dir, '.qnxhub/runtime/probes.c');
  renameSync(path, path + '.copy');
  symlinkSync(path + '.copy', path);
  assert.equal(run(dir, '--verify').status, 2);
});

test('native bundles verify offline but fail without a target, with no host fallback or report', async t => {
  const dir = temporary(t);
  const bundle = await compileBundle({ ...recipe, steps: ['ipc', 'pulse'] }, 'aarch64le');
  await installBundle(bundle, dir);
  assert.equal(run(dir, '--verify').stdout.trim(), bundle.digest);
  const out = run(dir, bundle.digest);
  assert.equal(out.status, 2);
  assert.equal(out.stdout, '');
  assert.match(out.stderr, /QNXHUB_SSH/);
});

test('real host measurements preserve over-budget reports in both execution paths', async t => {
  const dir = temporary(t);
  const bundle = await compileBundle(limit, 'host');
  await installBundle(bundle, dir);
  const out = run(dir, bundle.digest);
  assert.equal(out.status, 1, out.stderr);
  for (const report of [await runHost(limit), JSON.parse(out.stdout)]) {
    assert.equal(verifyReport(report, limit, 'host', bundle.digest).passed, false);
    assert.equal(report.results[0].status, 'pass');
    assert.equal(report.results[0].withinBudget, false);
    assert.ok(report.results[0].p99_ns > 1);
  }
});

test('workflow shell publishes measured failures and suppresses artifacts on verification errors', async t => {
  if (spawnSync('sha256sum', ['-c', '-'], { input: '' }).error?.code === 'ENOENT') {
    t.skip('This runner does not provide the Linux sha256sum utility.');
    return;
  }
  const dir = temporary(t);
  const bundle = await compileBundle(limit, 'host');
  await installBundle(bundle, dir);
  const script = bundle.workflow.split('        run: |\n')[1].split('      - name:')[0];
  const output = join(dir, 'github-output');
  function job() {
    writeFileSync(output, '');
    return spawnSync('/bin/bash', ['-c', script], {
      cwd: dir, encoding: 'utf8', timeout: 90_000,
      env: { ...process.env, GITHUB_OUTPUT: output, RUNNER_TEMP: dir, QNX_HUB_DIGEST: bundle.digest },
    });
  }
  const result = job();
  assert.equal(result.status, 1, result.stderr);
  const path = readFileSync(output, 'utf8').trim().slice('report='.length);
  assert.match(path, /\/qnx-hub-report\.json$/);
  const report = JSON.parse(readFileSync(path, 'utf8'));
  assert.equal(verifyReport(report, limit, 'host', bundle.digest).passed, false);
  writeFileSync(join(dir, launcher), 'console.log("unverified")');
  const bad = job();
  assert.notEqual(bad.status, 0);
  assert.doesNotMatch(bad.stdout, /unverified/);
  assert.equal(readFileSync(output, 'utf8'), '');
});

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { genomeBundle } from '../genome/bundle.mjs';
import { zip } from '../lib/archive.mjs';

const manifestPath = '.genome-lab/manifest.json';
const workflowPath = '.github/workflows/genome-lab.yml';
const sources = ['model.mjs', 'run.sh', 'relay.c', 'evidence.mjs', 'cli.mjs'];
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

test('genome ZIP is deterministic and binds the exact source bytes, configuration and target', async () => {
  const bundle = await genomeBundle();
  const { files, workflow, digest } = bundle;
  const reordered = await genomeBundle({ repair: false, budget: 8, seed: 42, scenario: 'mixed' }, 'host');
  assert.deepEqual(bundle, reordered);
  assert.deepEqual(zip(files), zip(reordered.files));
  assert.deepEqual(Object.keys(files).sort(),
    [...sources.map(name => '.genome-lab/' + name), manifestPath, workflowPath].sort());
  const manifest = JSON.parse(files[manifestPath]);
  assert.equal(digest, sha(files[manifestPath]));
  assert.equal(manifest.schema, 1);
  assert.equal(manifest.target, 'host');
  assert.deepEqual(manifest.config, { scenario: 'mixed', seed: 42, budget: 8, repair: false });
  assert.equal(workflow, files[workflowPath]);
  assert.ok(workflow.includes(digest + '  ' + manifestPath));
  for (const name of sources) {
    const path = '.genome-lab/' + name;
    const original = readFileSync(new URL('../genome/' + name, import.meta.url));
    assert.deepEqual(Buffer.from(files[path]), original);
    assert.equal(manifest.sha256[path], sha(original));
    assert.ok(workflow.includes(sha(original) + '  ' + path));
  }
  const ids = new Set([digest]);
  for (const change of [{ seed: 1 }, { repair: true }, { budget: 1000 }, { scenario: 'drop' }]) {
    ids.add((await genomeBundle(change)).digest);
  }
  for (const target of ['x86_64', 'aarch64le']) ids.add((await genomeBundle({}, target)).digest);
  assert.equal(ids.size, 7);
});

test('only supported parameters become relay arguments', async () => {
  for (const target of [null, ['host'], 'x86_64\n', 'arm64', 'other']) {
    await assert.rejects(genomeBundle({}, target), /target/i);
  }
  for (const config of [
    null, [], { scenario: 'mixed --repair' }, { scenario: 'clean\n' }, { extra: 1 },
    { seed: 0 }, { seed: '42' }, { seed: 1000000 }, { budget: 1.5 }, { budget: 1001 },
    { repair: 1 }, { command: 'unused' },
  ]) await assert.rejects(genomeBundle(config));
  for (const scenario of ['clean', 'drop', 'corrupt', 'duplicate', 'late', 'reorder', 'mixed']) {
    const { workflow } = await genomeBundle({ scenario, repair: true, seed: 999999, budget: 1 });
    assert.ok(workflow.includes('node .genome-lab/cli.mjs run ' + scenario +
      ' host 999999 1 --repair > genome-report.json'));
  }
});

function shellSteps(workflow) {
  return [...workflow.matchAll(/^        run: \|\n((?:          .*\n)+)/gm)]
    .map(([, text]) => text.replace(/^          /gm, ''));
}

test('manual workflows pin actions and gate native dispatch before checkout', async () => {
  for (const target of ['host', 'x86_64', 'aarch64le']) {
    const { workflow } = await genomeBundle({}, target);
    assert.match(workflow, /^on:\n  workflow_dispatch:\n\npermissions:\n  contents: read\n\njobs:/m);
    assert.doesNotMatch(workflow, /pull_request|push:|secrets\.|continue-on-error/);
    assert.match(workflow, /persist-credentials: false/);
    assert.match(workflow, /package-manager-cache: false/);
    assert.match(workflow, /!cancelled\(\) && steps\.relay\.outputs\.report != ''/);
    assert.match(workflow, /node \.genome-lab\/cli\.mjs verify genome-report\.json/);
    assert.ok(workflow.includes('run mixed ' + target + ' 42 8 > genome-report.json'));
    const actions = [...workflow.matchAll(/uses: (\S+)@([a-f0-9]{40}) # v\d+$/gm)];
    assert.deepEqual(actions.map(match => match[1]), [
      'actions/checkout', 'actions/setup-node', 'actions/upload-artifact',
    ]);
    const shell = shellSteps(workflow);
    for (const script of shell) {
      const check = spawnSync('/bin/bash', ['-n'], { input: script, encoding: 'utf8' });
      assert.equal(check.status, 0, check.stderr);
    }
    if (target === 'host') {
      assert.equal(shell.length, 1);
      assert.match(workflow, /runs-on: ubuntu-24.04/);
      assert.doesNotMatch(workflow, /self-hosted|QNXHUB_SSH/);
    } else {
      assert.equal(shell.length, 2);
      assert.ok(workflow.includes('runs-on: [self-hosted, linux, qnx8, ' + target + ']'));
      assert.match(workflow, /repository\.private && !github\.event\.repository\.fork && github\.ref == .*repository\.default_branch/);
      assert.ok(workflow.indexOf('$GITHUB_REF') < workflow.indexOf('uses: actions/checkout'));
      for (const ref of ['refs/heads/main', 'refs/heads/Main', 'refs/tags/main']) {
        const result = spawnSync('/bin/bash', ['-c', shell[0]],
          { env: { DEFAULT_BRANCH: 'main', GITHUB_REF: ref } });
        assert.equal(result.status, ref === 'refs/heads/main' ? 0 : 1);
      }
    }
  }
});

// Execute the generated host shell step in a private workspace, with no GitHub or QNX access.
function job(t, { files, workflow }) {
  const dir = mkdtempSync(join(tmpdir(), 'genome bundle-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) {
    const path = join(dir, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text, { flag: 'wx' });
  }
  const output = join(dir, 'github-output');
  const env = { PATH: process.env.PATH, HOME: dir, TMPDIR: dir, RUNNER_TEMP: dir, GITHUB_OUTPUT: output };
  const [script] = shellSteps(workflow);
  function run() {
    writeFileSync(output, '');
    const result = spawnSync('/bin/bash', ['-c', script], {
      cwd: dir, env, encoding: 'utf8', timeout: 90_000,
    });
    assert.ifError(result.error);
    return { ...result, output: readFileSync(output, 'utf8').trim() };
  }
  return { dir, run };
}

const skip = spawnSync('sha256sum', ['-c', '-'], { input: '' }).error?.code === 'ENOENT'
  ? 'Workflow shell requires the Linux sha256sum utility.' : false;

test('host workflow emits verified evidence on success and policy failure', { skip }, async t => {
  for (const [scenario, status] of [['clean', 0], ['mixed', 1]]) {
    const config = { scenario, seed: 317, budget: 8, repair: scenario === 'mixed' };
    const { run } = job(t, await genomeBundle(config));
    const result = run();
    assert.equal(result.status, status, result.stderr);
    assert.match(result.output, /^report=.*\/genome-report\.json$/);
    const report = JSON.parse(readFileSync(result.output.slice('report='.length), 'utf8'));
    assert.equal(report.passed, status === 0);
    assert.deepEqual(report.config, config);
    assert.equal(report.target, 'host');
    assert.equal(report.transport, 'posix-pipe');
    assert.deepEqual(JSON.parse(result.stdout.trim().split('\n').at(-1)), report);
  }
});

test('a verifier process error cannot masquerade as a policy miss', { skip }, async t => {
  const bundle = await genomeBundle({ scenario: 'drop' });
  // Simulate a verifier that exits 1 without producing a verified report.
  const workflow = bundle.workflow.replace('node .genome-lab/cli.mjs verify genome-report.json', 'false');
  const result = job(t, { ...bundle, workflow }).run();
  assert.equal(result.status, 2, result.stderr);
  assert.equal(result.output, '');
});

test('host job refuses edited sources, manifests and symlinks before execution or upload', { skip }, async t => {
  const bundle = await genomeBundle();
  const { dir, run } = job(t, bundle);
  function reject() {
    const result = run();
    assert.equal(result.status, 2, result.stderr);
    assert.equal(result.output, '');
    assert.doesNotMatch(result.stdout + result.stderr, /loaded changed code/);
  }
  for (const name of sources) {
    const path = '.genome-lab/' + name;
    writeFileSync(join(dir, path), name.endsWith('.mjs') ?
      'throw Error("loaded changed code");' : bundle.files[path] + '\n');
    reject();
    writeFileSync(join(dir, path), bundle.files[path]);
  }
  for (const key of ['target', 'seed']) {
    const manifest = JSON.parse(bundle.files[manifestPath]);
    if (key === 'target') manifest.target = 'x86_64';
    else manifest.config.seed++;
    writeFileSync(join(dir, manifestPath), JSON.stringify(manifest, null, 2) + '\n');
    reject();
  }
  writeFileSync(join(dir, manifestPath), bundle.files[manifestPath]);
  const cli = join(dir, '.genome-lab/cli.mjs');
  renameSync(cli, cli + '.copy');
  symlinkSync(cli + '.copy', cli);
  reject();
});

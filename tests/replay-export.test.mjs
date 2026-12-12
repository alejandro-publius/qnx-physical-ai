import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { zip } from '../lib/archive.mjs';
import { replayBundle } from '../lib/replay-export.mjs';

const input = {
  schema: 'qnx-hub/replay-v1', id: 'old-update',
  events: [
    { generation: 1, sequence: 1, value: 5 },
    { generation: 2, sequence: 1, value: 9 },
    { generation: 1, sequence: 2, value: 3 },
  ],
};
const manifest = '.qnx-replay/manifest.json';
const workflow = '.github/workflows/qnx-replay.yml';
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

function unpack(t, bundle) {
  const cwd = mkdtempSync(join(tmpdir(), 'forked case-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  writeFileSync(join(cwd, 'bundle.zip'), zip(bundle.files));
  const result = spawnSync('unzip', ['-q', 'bundle.zip'], { cwd, encoding: 'utf8' });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  for (const [name, contents] of Object.entries(bundle.files)) {
    assert.equal(readFileSync(join(cwd, name), 'utf8'), contents);
  }
  return cwd;
}

test('forked replay ZIP binds the selected consumer, exact case, instructions and code', () => {
  const first = replayBundle(input, 'platform');
  const second = replayBundle({
    events: input.events.map(({ generation, sequence, value }) => ({ value, sequence, generation })),
    id: input.id, schema: input.schema,
  }, 'platform');
  assert.deepEqual(zip(first.files), zip(second.files));
  assert.deepEqual(JSON.parse(first.files['.qnx-replay/case.json']), input);
  assert.notEqual(first.digest, replayBundle(input, 'scoreboard').digest);
  assert.notEqual(first.digest, replayBundle({ ...input, events: input.events.slice(0, 2) }, 'platform').digest);
  assert.equal(first.digest, sha256(first.files[manifest]));
  const lock = JSON.parse(first.files[manifest]);
  assert.equal(lock.consumer, 'platform');
  assert.deepEqual(Object.keys(first.files), [...Object.keys(lock.sha256), manifest, workflow]);
  for (const [path, hash] of Object.entries(lock.sha256)) {
    assert.match(path, /^\.qnx-replay\/[\w.-]+$/);
    assert.equal(sha256(first.files[path]), hash);
    assert.ok(first.workflow.includes(hash + '  ' + path));
  }
  assert.equal(first.workflow, first.files[workflow]);
  assert.ok(first.workflow.includes(first.digest + '  ' + manifest));
  assert.match(first.workflow, /on:\n  pull_request:\n  workflow_dispatch:\n\npermissions:\n  contents: read/);
  assert.match(first.workflow, /runs-on: ubuntu-24.04/);
  assert.doesNotMatch(first.workflow, /pull_request_target|self-hosted|secrets\.|continue-on-error/);
  assert.match(first.workflow, /persist-credentials: false/);
  assert.match(first.workflow, /!cancelled\(\) && steps\.replay\.outputs\.report != ''/);
  const pins = [...first.workflow.matchAll(/uses: (\S+)@([a-f0-9]{40}) # v\d+$/gm)];
  assert.deepEqual(pins.map(match => match[1]), ['actions/checkout', 'actions/setup-node', 'actions/upload-artifact']);
});

test('replay export accepts only data and two named C consumers', () => {
  for (const consumer of [undefined, ['platform'], null, 'platform\n', '../run', 'scoreboard; true']) {
    assert.throws(() => replayBundle(input, consumer), /consumer/);
  }
  for (const changes of [{ id: '../test' }, { run: 'anything' }, { events: [] }]) {
    assert.throws(() => replayBundle({ ...input, ...changes }, 'platform'));
  }
});

test('standalone archive catches the stale update on both C consumers and verifies failures', t => {
  const cwd = unpack(t, replayBundle(input, 'platform'));
  const cli = (status, ...args) => {
    const result = spawnSync(process.execPath, ['.qnx-replay/cli.mjs', ...args], {
      cwd, timeout: 75_000, encoding: 'utf8',
    });
    assert.ifError(result.error);
    assert.equal(result.status, status, result.stderr);
    return JSON.parse(result.stdout);
  };
  for (const consumer of ['platform', 'scoreboard']) {
    const good = cli(0, 'run', '.qnx-replay/case.json', consumer, 'fixed', 'host');
    const bad = cli(1, 'run', '.qnx-replay/case.json', consumer, 'legacy', 'host');
    assert.equal(good.caseSha256, bad.caseSha256);
    assert.deepEqual(good.actual, [5, 9, 9]);
    assert.deepEqual(bad.actual, [5, 9, 3]);
    assert.equal(bad.firstMismatch, 3);
    writeFileSync(join(cwd, 'bad.json'), JSON.stringify(bad));
    assert.deepEqual(cli(1, 'verify', 'bad.json'), bad);
  }
});

test('workflow keeps mismatches, requires observations in adapter mode and checks hashes before execution', t => {
  if (spawnSync('sha256sum', ['-c', '-'], { input: '' }).error?.code === 'ENOENT') {
    return t.skip('The generated Ubuntu step requires sha256sum.');
  }
  const bundle = replayBundle(input, 'scoreboard');
  const cwd = unpack(t, bundle);
  const output = join(cwd, 'github-output');
  const file = join(cwd, '.qnx-replay/observations.json');
  const script = bundle.workflow.split('        run: |\n')[1].split('      - name:')[0].replace(/^          /gm, '');
  function job(mode, status) {
    writeFileSync(output, '');
    const result = spawnSync('/bin/bash', ['-c', script], {
      cwd, encoding: 'utf8', timeout: 75_000,
      env: { ...process.env, REPLAY_INPUT: mode, GITHUB_OUTPUT: output, RUNNER_TEMP: cwd },
    });
    assert.ifError(result.error);
    assert.equal(result.status, status, result.stderr);
    const record = readFileSync(output, 'utf8').trim();
    if (status === 2) return assert.equal(record, '');
    assert.match(record, /^report=.*\/replay-report\.json$/);
    return JSON.parse(readFileSync(record.slice('report='.length), 'utf8'));
  }
  assert.equal(job('example', 0).consumer, 'scoreboard');
  job('observations', 2);
  job('unknown', 2);
  symlinkSync('case.json', file);
  job('observations', 2);
  rmSync(file);
  writeFileSync(file, '[5,9]');
  job('observations', 2);
  writeFileSync(file, '[5,9,3]');
  job('example', 2);
  assert.equal(job('observations', 1).firstMismatch, 3);
  writeFileSync(file, '[5,9,9]');
  assert.equal(job('observations', 0).passed, true);
  writeFileSync(join(cwd, '.qnx-replay/platform.c'), 'changed');
  job('observations', 2);
});

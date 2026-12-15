import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { probeSources } from '../ports/check.mjs';
import { recordedGuest } from '../ports/guest/recording.mjs';
import { checkReport } from '../web/port-report.mjs';

const root = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');
const sha = data => createHash('sha256').update(data).digest('hex');
const boot = 'eba1a26707abf633ef51c07d359ebfde';
const versions = { control: '1.0', sqlite: '3.50.4', zlib: '1.2.13', curl: '8.8.0', libpng: '1.6.58' };
const run = cwd => spawnSync(process.execPath, ['ports/guest/recording.mjs'],
  { cwd, env: { PATH: '' }, timeout: 10000, encoding: 'utf8' });

test('the recording contains only the five build rows and the complete, marked guest reports', () => {
  const { summary, reports } = recordedGuest();
  assert.equal(summary.status, 'verified');
  assert.deepEqual(Object.keys(reports), Object.keys(versions));
  assert.deepEqual(summary.probes.map(p => p.id), Object.keys(versions));
  let build = '', transcript = 'HUB-BEGIN ' + boot + '\n';
  for (const probe of summary.probes) {
    const { id, binarySha256 } = probe;
    const source = probeSources(id).digest;
    const result = checkReport(id, source, reports[id], 'qnx-x86_64');
    assert.deepEqual([result.release, result.machine, result.version], ['8.0.0', 'x86pc', versions[id]]);
    assert.equal(probe.reportSha256, sha(reports[id]));
    assert.equal(probe.cases, result.rows.length);
    assert.match(binarySha256, /^[a-f0-9]{64}$/);
    build += [id, source, 'built', binarySha256, 'ok'].join('\t') + '\n';
    transcript += 'HUB-PROBE ' + id + ' BEGIN\n' + reports[id] + 'HUB-PROBE ' + id + ' END 0\n';
  }
  transcript += 'HUB-END ' + boot + '\n';
  assert.equal(read('ports/guest/recording/build.tsv'), build);
  assert.equal(read('ports/guest/recording/transcript.txt'), transcript);
  assert.equal(summary.buildSha256, sha(build));
  assert.equal(summary.serialSha256, sha(transcript));
});

test('the offline CLI replays 12 library cases and separates the control without a toolchain', () => {
  const result = run(root);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /QNX 8\.0\.0 x86_64 guest in QEMU.*offline replay/);
  for (const id of ['sqlite', 'zlib', 'curl', 'libpng']) assert.ok(result.stdout.includes(versions[id]));
  assert.match(result.stdout, /12\/12 library cases matched.*separate control verified/);
});

test('the replay refuses changed build identities, added console lines and source drift', t => {
  const dir = mkdtempSync(join(tmpdir(), 'hub-recording-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const build = 'ports/guest/recording/build.tsv', transcript = 'ports/guest/recording/transcript.txt';
  for (const name of [build, transcript, 'ports/guest/recording.mjs', 'ports/guest/check.mjs', 'ports/check.mjs',
    'web/port-report.mjs', 'ports/runner.c', ...Object.keys(versions).map(id => 'ports/' + id + '/probe.c')]) {
    const path = join(dir, name);
    mkdirSync(dirname(path), { recursive: true });
    copyFileSync(new URL(name, root), path);
  }
  assert.equal(run(dir).status, 0);
  for (const [name, changed, message] of [
    [build, read(build).replace(/built\t[a-f0-9]{64}/, 'built\t' + sha('changed')), /Recording changed/],
    [transcript, 'extra line\n' + read(transcript), /Recording changed/],
    ['ports/runner.c', read('ports/runner.c') + '\n', /source for control/],
  ]) {
    writeFileSync(join(dir, name), changed);
    const result = run(dir);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, message);
    copyFileSync(new URL(name, root), join(dir, name));
  }
});

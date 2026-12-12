import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { referenceRun } from '../lib/studio.mjs';
import { savedChanges } from '../lib/studio-changes.mjs';
import { sourceHash } from '../scripts/studio.mjs';
import { deviceIds, revision } from '../web/studio-sources.mjs';

const cli = fileURLToPath(new URL('../scripts/studio-pairs.mjs', import.meta.url));
const samples = process.env.QNXHUB_STUDIO_SAMPLES;
const sha = path => createHash('sha256').update(readFileSync(path)).digest('hex');
const read = path => readFileSync(path, 'utf8');

function invoke(command, args, cwd, status = 0, env = process.env) {
  const result = spawnSync(command, args, { cwd, encoding: 'utf8', timeout: 90_000, env });
  assert.ifError(result.error);
  assert.equal(result.status, status, result.stderr || result.stdout.slice(0, 1024));
  if (status === 2) {
    assert.equal(result.stdout, '');
    assert.ok(result.stderr.trim());
  }
  return result.stdout;
}

// Simulate a fresh console digest for a changed recording. The independent
// behavior checks must still distinguish these files from valid captures.
function replace(dir, name, contents) {
  const sums = join(dir, 'SHA256SUMS');
  const path = join(dir, name);
  const previous = sha(path) + '  ' + name;
  writeFileSync(path, contents);
  writeFileSync(sums, read(sums).replace(previous, sha(path) + '  ' + name));
  return sha(sums);
}

if (samples) {
  test('paired builds run the actual pinned C and verify both captures without a compiler or Git', t => {
    const dir = mkdtempSync(join(tmpdir(), 'studio pairs-'));
    t.after(() => rmSync(dir, { force: true, recursive: true }));
    const out = join(dir, 'pair');
    const args = [cli, 'build', resolve(samples), 'host', out];
    const manifest = join(dir, 'build.json');
    const build = JSON.parse(invoke(process.execPath, args, dir));
    writeFileSync(manifest, JSON.stringify(build));
    assert.equal(build.target, 'host');
    assert.equal(build.revision, revision);
    assert.deepEqual(readdirSync(out).sort(), ['original', 'patched']);
    invoke(process.execPath, args, dir, 2);

    const entries = referenceRun().devices;
    const changes = savedChanges().devices;
    assert.equal(build.original.sourceSha256, sourceHash(entries));
    for (const id of deviceIds) entries[id].hashes['sample.c'] = changes[id].patchedSha256;
    assert.equal(build.patched.sourceSha256, sourceHash(entries));
    assert.notEqual(build.original.buildSha256, build.patched.buildSha256);

    function capture(side) {
      const cwd = join(out, side);
      const { target, buildSha256 } = build[side];
      assert.equal(target, 'host');
      assert.equal(buildSha256, sha(join(cwd, 'SHA256SUMS')));
      const stdout = invoke('/bin/sh', ['run.sh'], cwd);
      const returned = join(dir, side);
      cpSync(join(cwd, 'results'), returned, { recursive: true });
      const digest = sha(join(returned, 'SHA256SUMS'));
      assert.equal(stdout, 'buildSha256 ' + buildSha256 + '\nresultsSha256 ' + digest + '\n');
      return [returned, digest];
    }
    const original = capture('original');
    const patched = capture('patched');
    rmSync(out, { recursive: true });
    const verify = (status, first = original, second = patched) => {
      const stdout = invoke(process.execPath, [cli, 'verify', manifest, ...first, ...second],
        dir, status, { PATH: '/nonexistent' });
      return stdout && JSON.parse(stdout);
    };
    const report = verify(0);
    assert.equal(report.status, 'pass');
    assert.equal(report.target, 'host');
    assert.match(report.scope, /Host C/);
    assert.deepEqual(report.original, { ...build.original, resultsSha256: original[1] });
    assert.deepEqual(report.patched, { ...build.patched, resultsSha256: patched[1] });
    assert.deepEqual(Object.keys(report.devices).sort(), [...deviceIds].sort());
    for (const id of deviceIds) {
      const result = report.devices[id];
      assert.equal(result.status, 'pass');
      for (const key of ['cases', 'before', 'after', 'controls', 'metric']) {
        assert.equal(result[key], changes[id][key], id + ' ' + key);
      }
    }
    verify(2, patched, original);
    verify(2, original, [patched[0], original[1]]);
    writeFileSync(manifest, JSON.stringify({ ...build, patched: build.original }));
    verify(2, original, original);
    writeFileSync(manifest, JSON.stringify(build));

    const altered = join(dir, 'changed release');
    cpSync(patched[0], altered, { recursive: true });
    const identity = read(join(altered, 'system.txt')).split('\n');
    identity[1] = '8.0.0-test';
    verify(2, original, [altered, replace(altered, 'system.txt', identity.join('\n'))]);

    const file = 'climate.json';
    const expected = read(join(patched[0], file));
    const wrong = read(join(original[0], file));
    const patchedDigest = replace(patched[0], file, wrong);
    verify(2);
    const replacedPatch = verify(1, original, [patched[0], patchedDigest]);
    assert.equal(replacedPatch.status, 'fail');
    assert.equal(replacedPatch.devices.climate.status, 'fail');
    assert.match(replacedPatch.devices.climate.reason, /patched/);
    assert.equal(replacedPatch.devices.matrix.status, 'pass');
    assert.equal(replace(patched[0], file, expected), patched[1]);
    const originalDigest = replace(original[0], file, expected);
    const replacedOriginal = verify(1, [original[0], originalDigest]);
    assert.equal(replacedOriginal.status, 'fail');
    assert.equal(replacedOriginal.devices.climate.status, 'fail');
    assert.match(replacedOriginal.devices.climate.reason, /original/);
    assert.equal(replacedOriginal.devices.keypad.status, 'pass');
  });
}

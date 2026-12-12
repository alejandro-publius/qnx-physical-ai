import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  appendFileSync, cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, renameSync,
  rmSync, symlinkSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { prepareRunner, verifyRunner } from '../lib/studio-runner.mjs';

const ids = ['climate', 'keypad', 'matrix', 'light'];
const inputs = ids.map((id, index) => ({
  id, files: {
    'record.c': '#include <stdio.h>\n#include "sample.c"\nint main(void) { printf("{\\"result\\":%d}\\n", sample()); return 0; }\n',
    'sample.c': '#include "value.h"\nstatic int sample(void) { return VALUE; }\n',
    'value.h': '#define VALUE ' + index + '\n',
  },
}));
const sha = path => createHash('sha256').update(readFileSync(path)).digest('hex');
const read = path => readFileSync(path, 'utf8');
const bad = '0'.repeat(64);
const sourceSha256 = createHash('sha256').update(JSON.stringify(inputs)).digest('hex');

function lab(t) {
  const dir = mkdtempSync(join(tmpdir(), 'studio runner-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function run(cwd, env = {}, args = []) {
  const result = spawnSync('/bin/sh', ['run.sh', ...args], {
    cwd, encoding: 'utf8', timeout: 30_000, env: { PATH: '/usr/bin:/bin', ...env },
  });
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  return result;
}

test('real host C fixtures run from a private copy and only the recorded data comes back', t => {
  const dir = lab(t);
  const prepared = join(dir, 'prepared');
  const { buildSha256 } = prepareRunner([...inputs].reverse(), 'host', prepared, sourceSha256);
  assert.equal(buildSha256, sha(join(prepared, 'SHA256SUMS')));
  assert.deepEqual(readdirSync(prepared).sort(), [...ids, 'run.sh', 'SHA256SUMS'].sort());
  assert.throws(() => prepareRunner(inputs, 'host', prepared, sourceSha256), /new build/);
  assert.match(run(prepared, {}, ['extra']).stderr, /without arguments/);
  const broken = join(dir, 'broken');
  cpSync(prepared, broken, { recursive: true });
  appendFileSync(join(broken, 'light'), 'changed');
  assert.match(run(broken).stderr, /Build SHA-256/);
  assert.equal(existsSync(join(broken, 'results/climate.json')), false);

  const board = join(dir, 'board');
  cpSync(prepared, board, { recursive: true });
  const capture = run(board);
  assert.equal(capture.status, 0, capture.stderr);
  assert.notEqual(run(board).status, 0);
  const returned = join(dir, 'returned');
  cpSync(join(board, 'results'), returned, { recursive: true });
  const sums = join(returned, 'SHA256SUMS');
  const resultsSha256 = sha(sums);
  assert.equal(capture.stdout, 'buildSha256 ' + buildSha256 + '\nresultsSha256 ' + resultsSha256 + '\n');
  const verify = () => verifyRunner(returned, 'host', buildSha256, resultsSha256, sourceSha256);
  const uname = arg => execFileSync('uname', [arg], { encoding: 'utf8' }).trim();
  assert.deepEqual(verify(), {
    system: uname('-s'), release: uname('-r'), processor: uname('-m'), buildSha256, resultsSha256,
    studies: Object.fromEntries(ids.map((id, result) => [id, { result }])),
  });
  assert.throws(() => verifyRunner(returned, 'host', buildSha256, resultsSha256, bad), /sources/);
  assert.throws(() => verifyRunner(returned, 'host', buildSha256, undefined, sourceSha256), /Results SHA/);
  assert.throws(() => verifyRunner(returned, 'host', bad, resultsSha256, sourceSha256), /Build SHA/);
  assert.throws(() => verifyRunner(returned, 'host', buildSha256, bad, sourceSha256), /Results SHA/);
  assert.throws(() => verifyRunner(returned, 'x86_64', buildSha256, resultsSha256, sourceSha256), /selected runner/);

  const extra = join(returned, 'extra');
  writeFileSync(extra, 'unexpected');
  assert.throws(verify, /unexpected/);
  unlinkSync(extra);
  const file = join(returned, 'keypad.json');
  const original = join(dir, 'original');
  renameSync(file, original);
  assert.throws(verify, /Missing/);
  symlinkSync(original, file);
  assert.throws(verify, /ELOOP|symbolic link/);
  unlinkSync(file);
  renameSync(original, file);

  // Check identity and JSON even if an operator rehashes malformed data.
  const rehash = (name, data) => {
    const path = join(returned, name);
    const previous = sha(path) + '  ' + name;
    writeFileSync(path, data);
    writeFileSync(sums, read(sums).replace(previous, sha(path) + '  ' + name));
    return () => verifyRunner(returned, 'host', buildSha256, sha(sums), sourceSha256);
  };
  const system = read(join(returned, 'system.txt'));
  assert.throws(rehash('system.txt', 'QNX\n8.0.0\nx86_64\n'), /identity/);
  rehash('system.txt', system);
  assert.throws(rehash('keypad.json', '[]'), /JSON object/);
  assert.throws(rehash('keypad.json', '{}{}'), SyntaxError);
  assert.throws(rehash('keypad.json', Buffer.from([255])), /UTF-8/);
  assert.throws(rehash('keypad.json', ' '.repeat(100 * 1024 + 1)), /size limit/);
});

test('invalid or duplicate inputs cannot create a build', t => {
  const out = join(lab(t), 'out');
  assert.throws(() => prepareRunner(inputs, 'host', out, 'bad\nexit 0'), /source SHA-256/);
  assert.throws(() => prepareRunner(inputs, 'host;uname', out, sourceSha256), /Expected host/);
  assert.throws(() => prepareRunner([...inputs.slice(1), inputs[1]], 'host', out, sourceSha256), /one input/);
  const altered = structuredClone(inputs);
  altered[0].files['../extra.h'] = 'unexpected';
  assert.throws(() => prepareRunner(altered, 'host', out, sourceSha256), /source file/);
  assert.equal(existsSync(out), false);
});

// Exercise both compiler selections on any workstation. Only the child sees a
// simulated Linux host. The stub emits a header, never a runnable QNX binary.
test('native builds require SDP and matching ELF headers, and reject the wrong OS, release or processor', t => {
  const dir = lab(t);
  const env = { PATH: dir + ':/usr/bin:/bin', TMPDIR: dir, LAB: dir };
  const stub = (name, body) => writeFileSync(join(dir, name), '#!/bin/sh\nset -eu\n' + body, { mode: 0o700 });
  stub('qcc', `
    printf '%s\\n' "$1" >> "$LAB/variants"
    [ "$2" = -D_QNX_SOURCE ]
    grep -q '__QNX__ < 800' record.c
    cp "$LAB/header" check
  `);
  stub('uname', `
    case "$1" in
      -s) echo QNX ;;
      -r) echo "$RELEASE" ;;
      -p) echo "$CPU" ;;
      *) exit 1 ;;
    esac
  `);
  const source = `
    import { prepareRunner } from '${new URL('../lib/studio-runner.mjs', import.meta.url).href}';
    Object.defineProperty(process, 'platform', { value: 'linux' });
    const build = prepareRunner(${JSON.stringify(inputs)}, process.argv[1], process.argv[2], '${sourceSha256}');
    console.log(JSON.stringify(build));
  `;
  const sdp = { QNX_HOST: 'stub', QNX_TARGET: 'stub' };
  for (const [target, machine, wrongCPU] of [['x86_64', 62, 'arm64'], ['aarch64le', 183, 'amd64']]) {
    const out = join(dir, target);
    const build = extra => spawnSync(process.execPath, ['--input-type=module', '-e', source, target, out], {
      cwd: dir, env: { ...env, ...extra }, timeout: 30_000, encoding: 'utf8',
    });
    assert.match(build().stderr, /SDP 8/);
    const header = Buffer.alloc(64);
    header.write('7f454c460201', 'hex');
    header.writeUInt16LE(3, 16);
    writeFileSync(join(dir, 'header'), header);
    assert.match(build(sdp).stderr, /ELF/);
    assert.equal(existsSync(out), false);
    header.writeUInt16LE(machine, 18);
    writeFileSync(join(dir, 'header'), header);
    const result = build(sdp);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(JSON.parse(result.stdout).buildSha256, sha(join(out, 'SHA256SUMS')));
    assert.match(run(out).stderr, /Operating system/);
    assert.match(run(out, { ...env, RELEASE: '7.1.0', CPU: target }).stderr, /Expected QNX OS 8/);
    assert.match(run(out, { ...env, RELEASE: '8.0.0', CPU: wrongCPU }).stderr, /Unexpected processor/);
    assert.equal(existsSync(join(out, 'results')), false);
  }
  assert.equal(read(join(dir, 'variants')), '-Vgcc_ntox86_64\n'.repeat(5) + '-Vgcc_ntoaarch64le\n'.repeat(5));
  assert.equal(readdirSync(dir).some(name => name.startsWith('studio-build-')), false);
});

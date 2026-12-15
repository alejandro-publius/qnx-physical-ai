import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const script = 'scripts/plan-variant.mjs';
const template = 'twins/bench/i2c/recovery/pair.patch';
const manifest = 'docs/variant-pins.json';
const original = readFileSync(join(root, 'twins/bench/i2c/sources/upstream.c'), 'utf8');
// Reconstruct the qehack input from the bundled sample, without a downstream checkout.
const localHeader = original.replace('public/rpi_i2c.h', 'rpi_i2c.h');
const target = 'version2/src/lib_i2c.c';
const sha = data => createHash('sha256').update(data).digest('hex');

function workspace(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'hub-plan-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const temp = join(cwd, 'scratch');
  mkdirSync(temp);
  const file = join(cwd, 'PRIVATE INPUT.c');
  const run = (status, args, home = root) => {
    const result = spawnSync(process.execPath, [join(home, script), ...args], {
      cwd, encoding: 'utf8', timeout: 15000,
      env: { ...process.env, TMPDIR: temp, GIT_DIR: join(cwd, 'missing.git') },
    });
    assert.ifError(result.error);
    assert.equal(result.status, status, result.stderr);
    assert.doesNotMatch(result.stdout + result.stderr, /PRIVATE INPUT/);
    assert.deepEqual(readdirSync(temp), []);
    if (status) {
      assert.equal(result.stdout, '', 'a failure must not emit a partial diff');
      assert.ok(result.stderr.trim());
    }
    return result.stdout;
  };
  return { cwd, file, run };
}

test('verified proposal preserves a renamed input and applies only to the pinned downstream path', t => {
  const { cwd, file, run } = workspace(t);
  writeFileSync(file, localHeader, { mode: 0o400 });
  const patch = run(0, [file]);
  assert.equal(patch, readFileSync(join(root, template), 'utf8').replaceAll('common/rpi_i2c/rpi_i2c.c', target));
  assert.equal(readFileSync(file, 'utf8'), localHeader);
  const copy = join(cwd, target);
  mkdirSync(dirname(copy), { recursive: true });
  writeFileSync(copy, localHeader, { flag: 'wx' });
  const apply = (...args) => execFileSync('git', ['apply', ...args, '-'], {
    cwd, input: patch, timeout: 5000, env: { PATH: process.env.PATH, GIT_CEILING_DIRECTORIES: dirname(cwd) },
  });
  apply('--check');
  apply();
  assert.equal(sha(readFileSync(copy)), '4a521b70248aca161a2b6913aef51ab07877790d088da8a49ca6ec0ab1a7a354');
  run(1, [copy]);
  apply('--reverse');
  assert.equal(readFileSync(copy, 'utf8'), localHeader);
});

test('--patch saves the verified diff privately and refuses existing files and symbolic links', t => {
  const { cwd, file, run } = workspace(t);
  const output = join(cwd, 'new proposal.patch');
  writeFileSync(file, localHeader);
  assert.equal(run(0, [file, '--patch', output]), '');
  assert.equal(lstatSync(output).mode & 0o777, 0o600);
  assert.equal(readFileSync(output, 'utf8'), run(0, [file]));
  writeFileSync(output, 'keep this file');
  run(2, [file, '--patch', output]);
  assert.equal(readFileSync(output, 'utf8'), 'keep this file');
  run(2, [file, '--patch', file]);
  assert.equal(readFileSync(file, 'utf8'), localHeader);
  const link = join(cwd, 'alias.patch');
  const absent = join(cwd, 'absent.patch');
  symlinkSync(absent, link);
  run(2, [file, '--patch', link]);
  assert.ok(lstatSync(link).isSymbolicLink());
  assert.equal(lstatSync(absent, { throwIfNoEntry: false }), undefined);
});

test('unrelated files, upstream, edits outside the patch and line-ending changes yield no proposal', t => {
  const { file, run } = workspace(t);
  for (const input of ['PRIVATE INPUT', original, localHeader + '\n', localHeader.replaceAll('\n', '\r\n')]) {
    writeFileSync(file, input);
    run(1, [file]);
    assert.equal(readFileSync(file, 'utf8'), input);
  }
});

test('reject invalid arguments, links and oversized files before running Git', t => {
  const { cwd, file, run } = workspace(t);
  writeFileSync(file, localHeader);
  const link = join(cwd, 'alias.c');
  symlinkSync(file, link);
  for (const args of [[], [file, file], ['--bad'], [link], [cwd], [join(cwd, 'absent.c')],
    [file, '--patch'], [file, '--patch', ''], [file, '--other', 'out.patch']]) run(2, args);
  writeFileSync(file, Buffer.alloc(256 * 1024 + 1));
  run(2, [file]);
});

test('a changed template, redirected path or unexpected full-file result cannot produce a diff', t => {
  const { cwd, file, run } = workspace(t);
  // Exercise verification failures in a disposable tool copy.
  for (const path of [script, 'scripts/compare-copies.mjs', template, manifest]) {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), readFileSync(join(root, path)));
  }
  writeFileSync(file, localHeader);
  run(0, [file], cwd);
  const pins = JSON.parse(readFileSync(join(cwd, manifest)));
  const pin = pins.find(p => p.id === 'qehack');
  pin.path = '../unexpected.c';
  writeFileSync(join(cwd, manifest), JSON.stringify(pins));
  run(2, [file], cwd);
  pin.path = target;
  const edited = localHeader + '\n';
  pin.sha256 = sha(edited);
  pin.blob = createHash('sha1').update('blob ' + Buffer.byteLength(edited) + '\0').update(edited).digest('hex');
  writeFileSync(join(cwd, manifest), JSON.stringify(pins));
  writeFileSync(file, edited);
  run(2, [file], cwd);
  writeFileSync(join(cwd, manifest), readFileSync(join(root, manifest)));
  writeFileSync(file, localHeader);
  writeFileSync(join(cwd, template), readFileSync(join(root, template), 'utf8') + '\n');
  const output = join(cwd, 'unverified.patch');
  run(2, [file, '--patch', output], cwd);
  assert.equal(lstatSync(output, { throwIfNoEntry: false }), undefined);
});

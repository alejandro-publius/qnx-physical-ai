import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { probeSources } from '../ports/check.mjs';

const checker = fileURLToPath(new URL('../ports/check.mjs', import.meta.url));

function fixture(t) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'hub cross-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const output = join(dir, 'target probe'), log = join(dir, 'calls.jsonl');
  // The cross build can see only this fake compiler and its Node interpreter.
  symlinkSync(process.execPath, join(dir, 'node'));
  writeFileSync(join(dir, 'qcc'), `#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2);
const unit = fs.readFileSync('build.c', 'utf8');
fs.appendFileSync(process.env.LOG, JSON.stringify({ args, unit }) + '\\n');
if (args.includes('-lpng') && process.env.LINK_ERROR) {
  console.error(process.env.LINK_ERROR);
  process.exit(1);
}
fs.writeFileSync(args[args.indexOf('-o') + 1], 'mock cross build');
`, { mode: 0o700 });
  const calls = () => existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').map(line => JSON.parse(line)) : [];
  function build(id, arch, extra = {}) {
    const env = { HOME: dir, TMPDIR: dir, PATH: dir, LOG: log, ...extra };
    const run = spawnSync(process.execPath, [checker, id, '--build-qnx', arch, output],
      { cwd: dir, env, timeout: 15000, encoding: 'utf8' });
    assert.ifError(run.error);
    assert.equal(run.signal, null);
    return run;
  }
  function header(folder) {
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'png.h'), 'mock header');
    return folder;
  }
  return { build, calls, dir, output, header };
}

test('QNX cross builds embed the staged digest without a quoted compiler define and never overwrite output', t => {
  const { build, calls, output } = fixture(t);
  assert.equal(build('sqlite', 'unknown').status, 1);
  assert.deepEqual(calls(), []);
  const result = build('sqlite', 'x86_64');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Built sqlite for QNX 8 x86_64/);
  assert.doesNotMatch(result.stdout, /hub_port=|hub_end=/);
  const [{ args, unit }] = calls();
  assert.equal(unit, '#define HUB_SOURCE_SHA256 "' + probeSources('sqlite').digest + '"\n#include "runner.c"\n');
  assert.ok(args.includes('-Vgcc_ntox86_64') && args.includes('-lsqlite3') && args.includes('build.c'));
  assert.ok(!args.some(arg => arg.startsWith('-DHUB_SOURCE_SHA256')));
  assert.equal(readFileSync(output, 'utf8'), 'mock cross build');
  writeFileSync(output, 'keep');
  assert.equal(build('sqlite', 'x86_64').status, 1);
  assert.equal(readFileSync(output, 'utf8'), 'keep');
});

test('a versioned libpng prefix takes precedence over the SDK and the linker retry keeps -lz', t => {
  const { build, calls, dir, header } = fixture(t);
  const prefix = join(dir, 'port prefix'), target = join(dir, 'target');
  const include = header(join(prefix, 'include/libpng16'));
  const sdk = header(join(target, 'usr/include/libpng16'));
  const result = build('libpng', 'aarch64', { QNX_PORT_PREFIX: prefix, QNX_TARGET: target,
    LINK_ERROR: 'ld: cannot find -lpng: No such file or directory' });
  assert.equal(result.status, 0, result.stderr);
  const attempts = calls().map(call => call.args);
  assert.equal(attempts.length, 2);
  const [first, second] = attempts;
  assert.ok(first.includes('-Vgcc_ntoaarch64le'));
  assert.ok(first.includes('-I' + include) && !first.includes('-I' + sdk));
  assert.deepEqual(first.slice(-3), ['-L' + join(prefix, 'lib'), '-lpng', '-lz']);
  assert.deepEqual(second, first.map(arg => arg === '-lpng' ? '-lpng16' : arg));
});

test('SDK libpng headers work without a prefix and unrelated errors do not trigger a retry', t => {
  const { build, calls, dir, output, header } = fixture(t);
  const target = join(dir, 'target');
  const sdk = header(join(target, 'usr/include/libpng16'));
  const result = build('libpng', 'x86_64', { QNX_TARGET: target, LINK_ERROR: 'ld: cannot find -lz' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /cannot find -lz/);
  assert.equal(calls().length, 1);
  assert.ok(calls()[0].args.includes('-I' + sdk));
  assert.ok(!existsSync(output));
});

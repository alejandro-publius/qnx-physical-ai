import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { indexUrl, ports } from '../web/port-catalog.mjs';
import { PORT_LIMITS } from '../web/port-match.mjs';

const cli = fileURLToPath(new URL('../ports/inspect.mjs', import.meta.url));

function workspace(t, files) {
  const cwd = mkdtempSync(join(tmpdir(), 'port inspect-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  for (const [name, content] of Object.entries(files)) writeFileSync(join(cwd, name), content);
  function run(status, ...args) {
    const result = spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8', timeout: 10000 });
    assert.ifError(result.error);
    assert.equal(result.status, status, result.stderr || result.stdout);
    if (status === 2) {
      assert.equal(result.stdout, '');
      assert.match(result.stderr, /Usage: node ports\/inspect\.mjs/);
    } else assert.equal(result.stderr, '');
    return result.stdout;
  }
  return { run, cwd };
}

test('inspection uses first references in input order and never runs project scripts', t => {
  const { run, cwd } = workspace(t, {
    'app code.c': '// ignored\r\n#include <sqlite3.h>\r\n',
    'CMakeLists.txt': 'file(WRITE touched "bad")\nfind_package(\n  CURL REQUIRED)\n',
    Makefile: 'LDLIBS += -lsqlite3 -lpng -lz\n',
  });
  const args = ['--arch', 'aarch64', '--json', 'app code.c', 'CMakeLists.txt', 'Makefile'];
  const output = run(0, ...args);
  assert.equal(run(1, '--strict', ...args), output);
  assert.equal(existsSync(join(cwd, 'touched')), false);
  const { release, arch, matches } = JSON.parse(output);
  assert.equal(release, '8.0.3');
  assert.equal(arch, 'aarch64');
  assert.deepEqual(matches.map(m => [m.id, m.path, m.line, m.token, m.status]), [
    ['sqlite', 'app code.c', 2, 'sqlite3.h', 'match'],
    ['curl', 'CMakeLists.txt', 3, 'CURL', 'match'],
    ['libpng', 'Makefile', 1, '-lpng', 'match'],
    ['zlib', 'Makefile', 1, '-lz', 'unlisted'],
  ]);
  assert.equal(matches.at(-1).version, null);
  for (const m of matches) {
    const port = ports.find(p => p.id === m.id);
    for (const key of ['name', 'revision', 'recipeUrl', 'packageName']) assert.equal(m[key], port[key]);
    assert.equal(m.version, port.packages[arch]);
    assert.equal(m.indexUrl, indexUrl(port, arch));
    assert.equal(m.check, 'node ports/check.mjs ' + m.id);
  }
});

test('strict mode compares full target revisions and rejects empty results', t => {
  const { run } = workspace(t, { 'tile.c': '#include <png.h>', 'empty.h': '// #include <png.h>' });
  const x86 = ['--arch', 'x86_64'];
  const output = run(0, ...x86, 'tile.c');
  assert.equal(output, run(1, ...x86, '--strict', 'tile.c'));
  assert.match(output, /tile\.c:1 .*mismatch/);
  assert.match(output, /1\.6\.50-r2 .*libpng 1\.6\.50-r1/);
  assert.match(output, /node ports\/check\.mjs libpng/);
  assert.match(run(0, '--arch', 'aarch64', '--strict', 'tile.c'), /· match/);
  assert.match(run(0, ...x86, 'empty.h'), /No recognized references/);
  assert.deepEqual(JSON.parse(run(1, ...x86, '--strict', '--json', 'empty.h')).matches, []);
});

test('usage and bounded file errors exit 2 without a partial report', t => {
  const { run, cwd } = workspace(t, {
    'ok.c': '#include <zlib.h>', 'binary.h': 'x\0', 'invalid.c': Buffer.from([255]),
    'full.h': Buffer.alloc(PORT_LIMITS.fileBytes, 32),
    'large.c': Buffer.alloc(PORT_LIMITS.fileBytes + 1, 32),
  });
  run(2, 'ok.c');
  run(2, '--arch', 'other', 'ok.c');
  const args = ['--arch', 'x86_64', '--json', '--strict'];
  run(2, ...args);
  run(2, ...args, '--arch', 'aarch64', 'ok.c');
  if (process.platform !== 'win32') {
    symlinkSync('ok.c', join(cwd, 'link.c'));
    run(2, ...args, 'link.c');
  }
  for (const path of ['.', 'missing.c', 'invalid.c', 'binary.h', 'large.c', '--unknown'])
    run(2, ...args, 'ok.c', path);
  run(2, ...args, ...Array(PORT_LIMITS.files + 1).fill('ok.c'));
  run(2, ...args, ...Array(4).fill('full.h'), 'ok.c');
});

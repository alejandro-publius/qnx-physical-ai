import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { DEFAULT_LINE } from '../web/line.mjs';

const script = fileURLToPath(new URL('../scripts/sorter-study.mjs', import.meta.url));
const source = fileURLToPath(new URL('../runtime/sorter.c', import.meta.url));
const run = (...args) => execFileSync(process.execPath, [script, ...args], { encoding: 'utf8' });

function folder(t) {
  const dir = mkdtempSync(join(tmpdir(), 'qnx-sorter-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('independent host C routing matches the browser over all boundary vectors', () => {
  const result = JSON.parse(run());
  assert.equal(result.source, 'host C');
  assert.equal(result.scenarios, 845);
  assert.equal(result.decisions, 13520);
  assert.deepEqual(result.totals.fifo, { correct: 5145, wrong: 1480, held: 135 });
  assert.deepEqual(result.totals.tracked, { correct: 6264, wrong: 0, held: 496 });
  assert.equal(
    result.traceSha256,
    'bed58bd478ad1634cd40898994cfa62eb03006cea56ffeb40d654bcdc3f0cce8',
  );
  const vectors = run('--vectors').trim().split('\n');
  assert.equal(new Set(vectors).size, result.scenarios);
  for (const d of [999, 1000, 1001, 1879, 1880, 1881, 2879, 2880, 2881]) {
    assert.ok(vectors.includes('D 3 ' + d + ' 1000'));
  }
});

test('a single exported scenario can travel to another machine and be checked on return', (t) => {
  const dir = folder(t);
  const file = join(dir, 'scenario.json');
  const trace = join(dir, 'controller.txt');
  writeFileSync(file, JSON.stringify(DEFAULT_LINE));
  const args = ['--case', file];
  assert.equal(run(...args, '--vectors'), 'D 3 1800 1000\n');
  const result = JSON.parse(run(...args));
  assert.deepEqual(result.routes, { fifo: '1A2B4B3A5A6B7A8B', tracked: '1A2B3A4B5A6B7A8B' });
  const row = 'D 3 1800 1000 1A2B4B3A5A6B7A8B 1A2B3A4B5A6B7A8B\n';
  writeFileSync(trace, row);
  const supplied = JSON.parse(run(...args, '--check', trace));
  assert.equal(supplied.source, 'supplied trace');
  assert.equal(supplied.sourceSha256, undefined);
  assert.equal(supplied.decisions, 16);
  assert.equal(supplied.traceSha256, result.traceSha256);

  for (const invalid of [
    '',
    row.slice(0, -1),
    row + row,
    row.replace('1800', '1801'),
    row.replace('4B3A', '6B3A'),
    row.replace('4B3A', '4A3A'),
    row.replace('3A4B', '0H4B'),
    row.replace('1A', '0A'),
  ]) {
    writeFileSync(trace, invalid);
    const child = spawnSync(process.execPath, [script, ...args, '--check', trace]);
    assert.equal(child.status, 2);
    assert.equal(child.stdout.length, 0);
  }
  writeFileSync(file, JSON.stringify({ ...DEFAULT_LINE, extra: 'bad input' }));
  assert.equal(spawnSync(process.execPath, [script, ...args, '--vectors']).status, 2);
});

test('the standalone controller rejects truncated, malformed and out-of-range vectors', (t) => {
  const binary = join(folder(t), 'sorter');
  execFileSync('cc', [
    '-std=c11',
    '-Wall',
    '-Wextra',
    '-pedantic',
    '-Werror',
    source,
    '-o',
    binary,
  ]);
  for (const input of [
    '',
    'x\n',
    'D 1 0 800',
    'D 1 999999999999999999 900\n',
    'D 9 1 800\n',
    'O 3 -1 800\n',
    'N 1 0 799\n',
    'N 01 0 800\n',
    'D 3 4001 1000\n',
    'D 2 0 1601\n',
    'D 2 0 800\0x\n',
  ]) {
    const child = spawnSync(binary, [], { input });
    assert.notEqual(child.status, 0);
    assert.equal(child.stdout.length, 0);
  }
  const input = 'N 1 0 800\nO 8 0 1600\n';
  assert.equal(
    execFileSync(binary, [], { input, encoding: 'utf8' }),
    'N 1 0 800 1A2B3A4B5A6B7A8B 1A2B3A4B5A6B7A8B\nO 8 0 1600 1A2B3A4B5A6B7A0H 1A2B3A4B5A6B7A0H\n',
  );
});

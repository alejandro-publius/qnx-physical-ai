import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildRun } from '../web/twins/engine.mjs';
import { createReport, toCsv } from '../web/twins/evidence.mjs';

const dir = mkdtempSync(join(tmpdir(), 'twins-csv-'));
const binary = join(dir, 'receiver');
after(() => rmSync(dir, { recursive: true, force: true }));
before(() => {
  const src = fileURLToPath(new URL('../twins/receiver.c', import.meta.url));
  const proc = spawnSync('cc', ['-std=c11', '-pedantic', '-Wall', '-Wextra', '-Werror',
    src, '-o', binary], { timeout: 30000, encoding: 'utf8' });
  assert.ifError(proc.error);
  assert.equal(proc.status, 0, proc.stderr);
});

function check(input, status = 0) {
  const out = spawnSync(binary, [], { input, encoding: 'utf8', timeout: 5000 });
  assert.ifError(out.error);
  assert.equal(out.status, status, out.stderr || out.stdout);
  const summary = JSON.parse(out.stdout);
  assert.equal(summary.verdict, status ? 'reject' : 'match');
  return summary;
}

test('independent C receiver agrees with browser reports for all 4,320 display decisions', () => {
  for (const device of ['robot', 'monitor', 'sequencer', 'scanner']) {
    for (const scenario of ['clean', 'incident', 'burst']) {
      for (const seed of [1, 42, 9999]) {
        const run = buildRun(device, scenario, seed);
        const { events, ...summary } = createReport(run).summary;
        const input = toCsv(run);
        const text = seed === 1 ? input.trimEnd() : seed === 42 ? input : input.replaceAll('\r\n', '\n');
        assert.deepEqual(check(text), { verdict: 'match', origin: 'synthetic', device, scenario, seed, ...summary });
      }
    }
  }
});

test('every cell in the first fault row is checked, including same-value source and quoted text', () => {
  const original = toCsv(buildRun('monitor')).split('\r\n');
  const row = original[46].split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/);
  assert.equal(row.length, 17);
  assert.equal(row[10], row[11]);
  assert.equal(row[12], '');
  for (const [col, value] of row.entries()) {
    const replacement = row.slice();
    replacement[col] = value === 'true' ? 'false' : value + '1';
    const input = original.slice();
    input[46] = replacement.join(',');
    assert.equal(check(input.join('\r\n'), 1).line, 47);
  }
});

test('malformed, reordered, truncated, oversized and extra records fail closed', () => {
  const csv = toCsv(buildRun('scanner', 'burst'));
  const rows = csv.split('\r\n');
  const shuffled = rows.slice();
  [shuffled[1], shuffled[2]] = [shuffled[2], shuffled[1]];
  for (const input of [
    '', csv.slice(0, -3), csv + '\n', csv + rows[1], csv + '\0',
    csv.replace('origin', 'source'), csv.replace('synthetic', 'actual'),
    csv.replace('scanner', 'constructor'), csv.replace('burst', 'unknown'),
    csv.replace(',42,', ',0,'), csv.replace(',42,', ',10000,'),
    csv.replace('scanner', 'x'.repeat(600)), csv.replace('burst', 'burst\0'),
    csv.replace('burst', 'burst\r'), shuffled.join('\r\n'), rows.slice(0, 119).join('\n'),
  ]) assert.ok(check(input, 1).line >= 1);
});

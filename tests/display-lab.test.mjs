import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { decode, runDisplays } from '../lab/displays.mjs';

const sweep = Buffer.from([63, 6, 91, 79, 102, 109, 125, 7, 127, 239]);

test('the pin decoder observes the wrong digit, its position and the following recovery', () => {
  assert.equal(decode(sweep, 1).mismatches, 0);
  const fault = Buffer.from(sweep);
  fault[8] &= ~64;
  const result = decode(fault, 1);
  assert.deepEqual(
    [result.mismatches, result.expected, result.observed, result.next],
    [1, '8', '0', '9'],
  );
  fault[3] = 63;
  assert.equal(decode(fault, 1).mismatches, 2);
  assert.equal(decode(fault, 1).expected, '3');
});

test('invalid digits, truncated captures, inconsistent scans and unexpected decimal points fail', () => {
  assert.throws(() => decode(sweep.subarray(1), 1), /Incomplete/);
  const bad = Buffer.from(sweep);
  bad[9] = 111;
  assert.throws(() => decode(bad, 1), /decimal/);
  bad[0] = 1;
  assert.throws(() => decode(bad, 1), /pattern/);
  const inconsistent = Buffer.alloc(400000, 63);
  inconsistent[4] = 6;
  assert.throws(() => decode(inconsistent, 4), /Inconsistent/);
});

test('only the two reviewed upstream snapshots can enter the build', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'hub-sample-check-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const report = JSON.parse(readFileSync(new URL('../web/sample-report.json', import.meta.url)));
  const sample = join(root, report.displays[0].path);
  mkdirSync(dirname(sample), { recursive: true });
  writeFileSync(sample, 'unrelated file');
  assert.throws(() => runDisplays(root), /Unexpected sample revision/);
});

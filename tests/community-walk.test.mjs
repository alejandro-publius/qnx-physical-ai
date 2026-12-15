import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const file = fileURLToPath(new URL('../scripts/community-roundtrip.mjs', import.meta.url));
function run(input) {
  const root = mkdtempSync(join(tmpdir(), 'hub-walk-test-'));
  try {
    const result = spawnSync(process.execPath, [file, '--walk'], {
      cwd: root, env: { ...process.env, TMPDIR: root, TEMP: root, TMP: root },
      input, timeout: 90000, encoding: 'utf8'
    });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(readdirSync(root).filter(name => name.startsWith('hub-community-')), []);
    return result.stdout;
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('A maintainer can decline or close input without accepting a release', () => {
  for (const input of ['yes\nn\n', 'y\n']) {
    const log = run(input);
    assert.match(log, /Maintainer[\s\S]+Stopped/);
    assert.doesNotMatch(log, /Accepted|New checkout|PASS/);
  }
});

test('The interactive host handoff verifies the release in a clean checkout', () => {
  const log = run('y\nYES\ny\n');
  assert.match(log, /Contributor[\s\S]*67%[\s\S]*Maintainer[\s\S]*Accepted 1\.1\.0/);
  assert.match(log, /Rejected the stale proposal[\s\S]*New checkout[\s\S]*100%[\s\S]*PASS/);
});

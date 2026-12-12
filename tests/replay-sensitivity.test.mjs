import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { reviewProposal } from '../lib/proposal-run.mjs';
import { replaceInput } from '../web/fork-examples.mjs';
import { verifyPack } from '../web/pack.mjs';
import { propose } from '../web/proposal.mjs';

const cli = fileURLToPath(new URL('../scripts/replay-sensitivity.mjs', import.meta.url));
const snapshot = JSON.parse(readFileSync(new URL('../web/fork-study.json', import.meta.url), 'utf8'));
const pack = await verifyPack(snapshot.base);
const original = pack.items[0].data;
function run(args, env = { PATH: '' }) {
  const result = spawnSync(process.execPath, [cli, ...args], {
    encoding: 'utf8',
    env,
    timeout: 20_000,
  });
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  return result;
}

test('the offline study enumerates single edits to the warehouse replay without claiming live evidence', () => {
  const result = run(['--json']);
  assert.equal(result.status, 0, result.stderr);
  const study = JSON.parse(result.stdout);
  assert.equal(study.schema, 'qnx-hub/replay-sensitivity-v1');
  assert.equal(study.packSha256, pack.sha256);
  assert.equal(study.scenarioId, original.id);
  assert.equal(study.source, 'model');
  assert.equal(study.host, null);
  assert.deepEqual(study.deletions, { mutations: 4, fixedPass: 4, legacyLost: 2, blocked: 4 });
  assert.deepEqual(study.substitutions, {
    mutations: 396,
    fixedPass: 396,
    legacyLost: 2,
    blocked: 2,
  });
  assert.deepEqual(study.total, { mutations: 400, fixedPass: 400, legacyLost: 4, blocked: 6 });
  assert.deepEqual(study.losses, [
    { event: 2, before: 5, after: null },
    { event: 2, before: 5, after: 9 },
    { event: 3, before: 9, after: null },
    { event: 3, before: 9, after: 5 },
  ]);
});

test('the actual dry gate blocks all deletions and distinguishes the same-length loss from shorter coverage', async () => {
  async function review(events) {
    const head = await replaceInput(pack, 0, { ...original, events });
    const input = await propose({ base: pack, head, summary: 'Study edit', author: 'Test' });
    return reviewProposal(input, { base: pack });
  }
  for (const index of original.events.keys()) {
    const report = await review(original.events.toSpliced(index, 1));
    assert.match(report.blockers.join(), /reduced events from 4 to 3/);
  }
  const events = structuredClone(original.events);
  events[2].value = events[1].value;
  const report = await review(events);
  assert.deepEqual(report.blockers, []);
  assert.match(report.changes[0].impact.concerns.join(), /no longer reproduces/);
});

test('missing tools and incorrect host output cannot produce a successful report or leave binaries behind', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'study test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const env = { PATH: dir, TMPDIR: dir };
  const missing = run(['--host'], env);
  assert.equal(missing.status, 2);
  assert.equal(missing.stdout, '');
  assert.deepEqual(readdirSync(dir), []);
  writeFileSync(
    join(dir, 'cc'),
    `#!/bin/sh
set -eu
while [ "$1" != -o ]; do shift; done
printf '#!/bin/sh\necho 99\n' > "$2"
/bin/chmod 700 "$2"
`,
    { mode: 0o700 },
  );
  const mismatch = run(['--host', '--json'], env);
  assert.equal(mismatch.status, 1, mismatch.stderr);
  assert.equal(mismatch.stdout, '');
  assert.match(mismatch.stderr, /disagrees with the predicted display values/);
  assert.deepEqual(readdirSync(dir), ['cc']);
  assert.equal(run(['--target', 'x86_64']).status, 2);
});

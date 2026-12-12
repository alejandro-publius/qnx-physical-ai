import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import {
  examples,
  checkedReport,
  documentFiles,
  readArchive,
  replaceInput,
} from '../web/fork-examples.mjs';
import { mergePacks, readProposal } from '../web/proposal.mjs';
import { readPayload } from '../web/pack.mjs';
import { demoArgs } from '../scripts/project.mjs';
import { verifyReplay } from '../replay/evidence.mjs';

const data = JSON.parse(readFileSync(new URL('../web/fork-study.json', import.meta.url)));
const all = await examples(data.base);

test('six change requests bind each observed C result to its exact input and runtime', () => {
  const gates = ['fail', 'fail', 'pass', 'fail', 'pass', 'pass'];
  for (const [i, name] of ['lost', 'kept', 'added', 'silent', 'route', 'deadline'].entries()) {
    const report = checkedReport(all[name], data[name]);
    assert.equal(report.status, gates[i]);
    for (const side of ['base', 'head']) {
      const snapshot = report[side];
      assert.equal(snapshot.status, 'pass');
      for (const row of snapshot.results) {
        if (!row.pairs) continue;
        for (const pair of Object.values(row.pairs)) {
          assert.equal(verifyReplay(pair.fixed).passed, true);
          assert.equal(
            verifyReplay(pair.legacy).passed,
            side === 'head' && ['lost', 'silent'].includes(name),
          );
        }
      }
    }
  }
  assert.throws(() => checkedReport(all.lost, data.kept));
  const mismatches = [
    (r) => r.head.results.reverse(),
    (r) => (r.head.packSha256 = r.base.packSha256),
    (r) => (r.head.results[0].pairs.scoreboard = r.base.results[0].pairs.scoreboard),
    (r) => r.head.results[0].pairs.scoreboard.fixed.actual[0]++,
  ];
  for (const change of mismatches) {
    const copy = structuredClone(data.lost);
    change(copy);
    assert.throws(() => checkedReport(all.lost, copy));
  }
});

test('review downloads contain round-trippable Exchange JSON with no executable content', async () => {
  for (const proposal of Object.values(all)) {
    const files = documentFiles(proposal);
    assert.deepEqual(Object.keys(files).sort(), [
      'README.md',
      'base.pack.json',
      'head.pack.json',
      'proposal.json',
    ]);
    assert.deepEqual(await readProposal(files['proposal.json']), proposal);
    for (const side of ['base', 'head'])
      assert.deepEqual(await readPayload(files[side + '.pack.json']), proposal[side]);
    assert.ok(files['README.md'].includes(proposal.sha256));
  }
});

test('independent warehouse edits compose while incompatible edits to one replay do not', async () => {
  const ok = await mergePacks(data.base, all.added.head, all.route.head);
  assert.deepEqual(ok.conflicts, []);
  assert.equal(ok.pack.items[1].data.policy, 'tracked');
  assert.equal(ok.pack.items.length, 5);
  assert.equal(ok.pack.items[4].sha256, all.added.head.items[4].sha256);
  const fail = await mergePacks(data.base, all.kept.head, all.lost.head);
  assert.equal(fail.pack, null);
  assert.ok(fail.conflicts.length);
});
test('a local request archive is deduplicated and rejects a single damaged entry', async () => {
  const list = Object.values(all);
  assert.deepEqual(await readArchive(list), list);
  await assert.rejects(readArchive([...list, list[0]]));
  await assert.rejects(readArchive([...list, { ...all.lost, author: 'Changed' }]));
  await assert.rejects(readArchive(Array(13).fill(all.lost)));
  await assert.rejects(replaceInput(data.base, 0, data.base.items[1].data));
  await assert.rejects(replaceInput(data.base, 90, data.base.items[0].data));
});
test('standalone requests have their own entry point with an unambiguous landing page', () => {
  assert.equal(demoArgs(['--forks']).forks, true);
  for (const flag of ['--review', '--studio', '--forks', '--before', '--git']) {
    assert.throws(() =>
      demoArgs(['--forks', flag, ...(['--git', '--before'].includes(flag) ? ['dir'] : [])]),
    );
  }
});

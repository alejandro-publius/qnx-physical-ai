// Exercise file sharing without a Git remote, a server or a QNX runner.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { createHub, ROOT } from '../lib/hub.mjs';
import { exchange } from '../lib/changes.mjs';
import { composeMatch, matchSources } from '../web/match.mjs';

const args = process.argv.slice(2);
if (args.length && (args.length !== 1 || args[0] !== '--walk')) {
  console.error('Usage: node scripts/community-roundtrip.mjs [--walk]');
  process.exit(2);
}
const walk = args[0] === '--walk';
const work = mkdtempSync(join(tmpdir(), 'hub-community-'));
const prompt = walk ? createInterface({ input: process.stdin, terminal: false }) : null;
const answers = prompt?.[Symbol.asyncIterator]();
const stopped = Symbol('declined');
function show(line) {
  if (walk) console.log(line);
}
async function confirmStep(question) {
  if (!walk) return;
  process.stdout.write(question + ' [y/N] ');
  const { value, done } = await answers.next();
  if (!process.stdin.isTTY || done) console.log();
  if (done || !/^(y|yes)$/i.test(value.trim())) throw stopped;
}
const owner = join(work, 'maintainer');
const fork = join(work, 'contributor');
const consumer = join(work, 'consumer');
const checkout = dir => createHub({ registry: join(dir, 'registry'), data: join(dir, '.hub-local') });
function transfer(from, to, ...paths) {
  for (const path of paths) cpSync(join(from, path), join(to, path), { recursive: true });
}
function cli(...args) {
  return JSON.parse(execFileSync(process.execPath, ['hub.mjs', ...args], {
    cwd: owner, env: { HOME: owner, TMPDIR: owner, PATH: process.env.PATH },
    encoding: 'utf8', stdio: 'pipe', timeout: 90_000,
  }));
}

try {
  // The CLI locates its registry beside the application. Copy only the trusted app.
  transfer(ROOT, owner, 'hub.mjs', 'lib', 'web', 'runtime', 'genome');
  writeFileSync(join(owner, 'recipe.json'), JSON.stringify({
    id: 'event-pipe', name: 'Event pipe', author: 'Rae', version: '1.0.0',
    description: 'Check pipe delivery.', category: 'IPC', steps: ['pipe'],
  }));
  const original = cli('publish', 'recipe.json');
  const pinned = join('registry', original.id, original.version + '.json');
  const bytes = readFileSync(join(owner, pinned));

  transfer(owner, fork, pinned);
  const contributor = checkout(fork);
  const source = [{ path: 'events.c', text: 'pipe(event_fd); clock_gettime(CLOCK_MONOTONIC, &opened);' }];
  const discovery = matchSources(source, contributor.catalog().recipes);
  const [partial] = discovery.matches;
  assert.ok(partial.score < 100);
  assert.deepEqual(partial.steps, ['pipe']);
  const base = contributor.recipe(partial.id);
  assert.deepEqual(base, original);
  const before = (await contributor.run(base)).report;
  assert.ok(before.passed);
  const candidate = { ...base, version: '1.1.0', steps: composeMatch(discovery).steps };
  assert.deepEqual(candidate.steps, ['clock', 'pipe']);
  show('Local exercise   /   Three temporary copies   /   Host only');
  show('\n01  Contributor     ' + base.id + ' ' + base.version);
  show('    The source uses a clock. Only the pipe is tested.');
  show('    Source match    ' + partial.score + '%');
  await confirmStep('    Test both and propose ' + candidate.version + '?');
  const proposal = await exchange(contributor).prepare({
    base, candidate, contributor: 'Jo', summary: 'Check the clock used to timestamp pipe events.',
  });
  writeFileSync(join(fork, 'proposal.json'), JSON.stringify(proposal));

  transfer(fork, owner, 'proposal.json');
  const review = cli('inspect-change', 'proposal.json');
  assert.ok(review.current && review.passed);
  assert.deepEqual(cli('list'), [base]);
  show('\n02  Maintainer      ' + review.change.candidate.steps.join(' + '));
  show('    Host checks passed. The base version is current.');
  await confirmStep('    Rerun and accept locally if it passes?');
  const receipt = cli('accept-change', 'proposal.json');
  assert.equal(receipt.key, review.key);
  assert.deepEqual(receipt.change, proposal);
  assert.equal(receipt.change.contributor, 'Jo');
  assert.equal(receipt.change.candidate.author, 'Rae');
  assert.equal(receipt.repeat?.passed, true);
  assert.throws(() => cli('accept-change', 'proposal.json'), { status: 2, message: /out of date/ });
  show('    Accepted ' + receipt.change.candidate.version + '. Rejected the stale proposal.');

  transfer(owner, consumer, 'registry', 'changes');
  const downstream = checkout(consumer);
  assert.deepEqual(downstream.history(), []);
  assert.deepEqual(contributor.recipe(base.id), base);
  const [full] = matchSources(source, downstream.catalog().recipes).matches;
  assert.equal(full.score, 100);
  const latest = downstream.recipe(full.id);
  assert.deepEqual(latest, candidate);
  assert.deepEqual(readFileSync(join(consumer, pinned)), bytes);
  assert.deepEqual((await downstream.check(before)).recipe, base);
  assert.deepEqual(await exchange(downstream).list(), { changes: [receipt], pending: [] });
  show('\n03  New checkout    ' + latest.id + ' ' + latest.version);
  show('    Source match    ' + full.score + '%');
  await confirmStep('    Run the new version in this copy?');
  const after = (await downstream.run(latest)).report;
  for (const report of [proposal.report, receipt.repeat, after]) {
    assert.equal(report.target, 'host');
    assert.ok(report.passed);
    assert.equal(report.digest, after.digest);
  }
  assert.notEqual(before.digest, after.digest);
  if (walk) show('    PASS   All three runs tested the same workflow.');
  else console.log(`PASS ${base.id} ${base.version} → ${latest.version} · source match ${partial.score} → ${full.score}` +
    ' · host checks passed · stale proposal rejected');
} catch (error) {
  if (error !== stopped) throw error;
  show('Stopped. No changes were saved to your projects.');
} finally {
  prompt?.close();
  rmSync(work, { recursive: true, force: true });
}

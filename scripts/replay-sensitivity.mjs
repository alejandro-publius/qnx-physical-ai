// One change at a time to a fixed input. The independent prediction uses
// output equality and length only. Exercise the actual gate separately.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { readText } from '../lib/installed-run.mjs';
import { reviewProposal } from '../lib/proposal-run.mjs';
import { encodeCase } from '../replay/model.mjs';
import { simulatePair } from '../replay/reduce.mjs';
import { replaceInput, warehouseSha } from '../web/fork-examples.mjs';
import { verifyPack } from '../web/pack.mjs';
import { propose } from '../web/proposal.mjs';

const consumers = ['scoreboard', 'platform'];
const modes = ['legacy', 'fixed'];
const usage = 'node scripts/replay-sensitivity.mjs [--host] [--json]';

function* edits({ events }) {
  for (const [index, { value: before }] of events.entries()) {
    const event = index + 1;
    yield { event, before, after: null, events: events.toSpliced(index, 1) };
    for (let after = 0; after <= 99; after++) {
      if (after === before) continue;
      const replacement = { ...events[index], value: after };
      yield { event, before, after, events: events.with(index, replacement) };
    }
  }
}

// One binary per display. The existing transport selects the policy at
// startup. Use a fresh process each time to reset the receiver's static state.
function compile(dir) {
  const sources = {};
  for (const name of ['transport.h', 'scoreboard.c', 'platform.c']) {
    const bytes = readText(new URL('../replay/' + name, import.meta.url));
    sources[name] = createHash('sha256').update(bytes).digest('hex');
    writeFileSync(join(dir, name), bytes, { flag: 'wx', mode: 0o600 });
  }
  for (const name of consumers) {
    execFileSync('cc', ['-pthread', '-std=c11', '-O2', '-Wall', '-Wextra', name + '.c', '-o', name], {
      cwd: dir,
      timeout: 30_000,
      maxBuffer: 64 * 1024,
    });
  }
  return { runs: 0, variants: consumers.length * modes.length, sources };
}

function confirm(dir, host, scenario, pair) {
  const input = encodeCase(scenario);
  for (const name of consumers) {
    for (const mode of modes) {
      const output = execFileSync(join(dir, name), ['host', mode], {
        cwd: dir,
        input,
        encoding: 'utf8',
        timeout: 20_000,
        maxBuffer: 1024,
      });
      assert.equal(
        output,
        pair[mode].actual.join('\n') + '\n',
        `${name} ${mode} disagrees with the predicted display values for ${JSON.stringify(scenario.events)}`,
      );
      host.runs++;
    }
  }
}

async function checkGate(pack, index, scenario, host) {
  const head = await replaceInput(pack, index, scenario);
  const input = await propose({
    base: pack,
    head,
    author: 'QNX Hub contributors',
    summary: 'Make the stale count equal to the current count without removing an event.',
  });
  const review = await reviewProposal(input, { base: pack, run: true });
  const baseline = simulatePair(pack.items[index].data);
  const changed = simulatePair(scenario);
  let gateRuns = 0;
  for (const [side, pair] of [
    ['base', baseline],
    ['head', changed],
  ]) {
    assert.equal(review[side].status, 'pass', review.blockers.join('\n'));
    for (const name of consumers) {
      for (const mode of modes) {
        const measured = review[side].results[index].pairs[name][mode];
        assert.deepEqual(measured.actual, pair[mode].actual);
        gateRuns++;
      }
    }
  }
  assert.equal(review.status, 'fail');
  assert.equal(review.blockers.length, consumers.length);
  for (const name of consumers)
    assert.ok(
      review.blockers.some((reason) => reason.includes('lost the legacy ' + name + ' mismatch')),
    );
  Object.assign(host, {
    gateRuns,
    gateStatus: review.status,
    gateBlockers: review.blockers,
    gateProposalSha256: input.sha256,
  });
}

const counts = () => ({ mutations: 0, fixedPass: 0, legacyLost: 0, blocked: 0 });

async function study(dir) {
  const snapshot = JSON.parse(readText(new URL('../web/fork-study.json', import.meta.url)));
  const pack = await verifyPack(snapshot.base);
  assert.equal(pack.sha256, warehouseSha, 'Check the warehouse pack revision.');
  const index = pack.items.findIndex(
    (item) => item.kind === 'replay' && item.data.id === 'shift-restart',
  );
  assert.notEqual(index, -1);
  const original = pack.items[index].data;
  const baseline = simulatePair(original);
  assert.equal(baseline.legacy.firstMismatch, 3);
  assert.equal(baseline.fixed.passed, true);

  const host = dir ? compile(dir) : null;
  const total = counts(),
    deletions = counts(),
    substitutions = counts(),
    losses = [];
  let example;
  for (const { event, before, after, events } of edits(original)) {
    const scenario = { ...original, events };
    const pair = simulatePair(scenario);
    if (host) confirm(dir, host, scenario, pair);
    const fixedPass = pair.fixed.passed;
    const legacyLost = pair.legacy.passed;
    // Only values change in same-length edits, so generation and sequence
    // coverage cannot change. All deletions reduce the original event count.
    const blocked = !fixedPass || legacyLost || events.length < original.events.length;
    if (legacyLost) {
      losses.push({ event, before, after });
      if (event === baseline.legacy.firstMismatch && after !== null) example = scenario;
    }
    for (const row of [total, after === null ? deletions : substitutions]) {
      row.mutations++;
      if (fixedPass) row.fixedPass++;
      if (legacyLost) row.legacyLost++;
      if (blocked) row.blocked++;
    }
  }
  assert.ok(example, 'Expected a same-length edit masking the stale update.');
  if (host) await checkGate(pack, index, example, host);
  return {
    schema: 'qnx-hub/replay-sensitivity-v1',
    packSha256: pack.sha256,
    scenarioId: original.id,
    source: host ? 'host-c' : 'model',
    total,
    deletions,
    substitutions,
    losses,
    host,
  };
}

let dir;
try {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === '--help') console.log(usage);
  else {
    if (new Set(args).size !== args.length || args.some((arg) => !['--host', '--json'].includes(arg)))
      throw Error(usage);
    if (args.includes('--host')) {
      process.env.TMPDIR = resolve(tmpdir());
      dir = mkdtempSync(join(tmpdir(), 'hub-sensitivity-'));
    }
    console.log(JSON.stringify(await study(dir), null, 2));
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = error.code === 'ERR_ASSERTION' ? 1 : 2;
} finally {
  if (dir) rmSync(dir, { recursive: true, force: true });
}

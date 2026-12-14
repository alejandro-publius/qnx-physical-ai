import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkDelivery } from '../../web/twins/engine.mjs';

function pinnedLines(dir, name, digest) {
  const bytes = readFileSync(join(dir, name));
  assert.equal(createHash('sha256').update(bytes).digest('hex'), digest, 'Wrong recording: ' + name);
  return bytes.toString('utf8').trimEnd().split('\n');
}

export function readRun(dir) {
  const broker = pinnedLines(dir, 'broker.jsonl',
    'a2c1713cf06c6cda84a34fc5424066d9e2f1d1288e7a51892fa17c63a77d594b').map(line => JSON.parse(line));
  const receipts = pinnedLines(dir, 'authority-receipts.txt',
    'afcbd92e2329baf5f70d3111fcd7ae322aab4538b583d01931c123506e841294').map(line => {
    const space = line.indexOf(' ');
    return { at: Number(line.slice(0, space)), packet: JSON.parse(line.slice(space + 1)) };
  });
  return { meta: broker[0], samples: broker.slice(1, -1), summary: broker.at(-1), receipts };
}

function channel(source) {
  assert.ok(source === 'baseline' || source === 'candidate', 'Unknown source');
  return source === 'baseline' ? 'A' : 'B';
}

// The twin's display carries only 0..99. Encode each distinct broker value as
// a symbol and compare original positions separately. Never round a reading.
export function checkRun({ meta, samples, summary, receipts }) {
  assert.ok(meta.type === 'meta' && meta.schema === 1 && meta.backend === 'qnx-native-ipc' &&
    meta.scenario === 'rollback' && meta.deadline_ms === 10 && meta.requested_inputs === 100 &&
    typeof meta.producer_run_id === 'string' && meta.producer_run_id, 'Run metadata');
  assert.ok(summary.type === 'summary' && summary.phase === 'rolled_back' &&
    summary.samples === 100 && summary.outputs === 100 && summary.missing_outputs === 0 &&
    Number.isSafeInteger(summary.timing_origin_ns), 'Run summary');
  assert.equal(samples.length, 100, 'Sample count');
  assert.equal(receipts.length, samples.length, 'Receipt count');
  const symbols = new Map();
  for (const row of samples) if (!symbols.has(row.output)) symbols.set(row.output, symbols.size);

  let active = 'baseline', lastAt = -1, lastSeq = 0, maxNs = 0, rollbackNs;
  const switches = [];
  for (const [i, row] of samples.entries()) {
    const seq = i + 1;
    const { at, packet } = receipts[i];
    assert.ok(row.type === 'sample' && row.sequence === seq && row.output_delivered, 'Sample ' + seq);
    if (row.event === 'candidate_promoted' || row.event === 'candidate_rolled_back') {
      active = row.event === 'candidate_promoted' ? 'candidate' : 'baseline';
      switches.push([seq, active]);
    } else assert.equal(row.event, '', 'Unexpected event');
    assert.equal(row.source, active, 'Broker source at ' + seq);
    assert.ok(packet.type === 'authoritative_output' && packet.schema === 1 &&
      packet.producer_run_id === meta.producer_run_id, 'Receipt identity at ' + seq);
    assert.ok(Number.isFinite(row.output) && row[active].position === row.output &&
      row.output === packet.position_m, 'Position at ' + seq);
    const verdict = checkDelivery({ source: channel(active), seq, lastAccepted: lastSeq },
      { source: channel(packet.source), seq: packet.sequence, value: symbols.get(packet.position_m) });
    if (verdict !== 'ok') throw new Error('Receipt ' + seq + ': ' + verdict);
    const acquired = summary.timing_origin_ns + row.acquired_offset_ns;
    const deadline = acquired + meta.deadline_ms * 1e6;
    assert.ok(Number.isSafeInteger(row.acquired_offset_ns) && row.acquired_offset_ns >= 0 &&
      Number.isSafeInteger(deadline) && deadline === packet.deadline_ns, 'Deadline at ' + seq);
    assert.ok(Number.isSafeInteger(at) && at > lastAt && at >= acquired && at <= deadline,
      'Receipt time at ' + seq);
    maxNs = Math.max(maxNs, at - acquired);
    if (row.event === 'candidate_rolled_back') rollbackNs = at - acquired;
    lastAt = at;
    lastSeq = packet.sequence;
  }
  assert.deepEqual(switches, [[21, 'candidate'], [41, 'baseline']]);
  return { matched: lastSeq, switches, maxNs, rollbackNs };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  assert.ok(process.argv[2], 'Pass a directory containing the two pinned ShadowDeploy logs');
  const run = readRun(process.argv[2]);
  const result = checkRun(run);
  // Negative control on a copy only. The position and sequence stay identical.
  const changed = structuredClone(run);
  changed.receipts[40].packet.source = 'candidate';
  assert.throws(() => checkRun(changed), /Receipt 41: source/);
  console.log(JSON.stringify({ ...result, injectedWrongSource: 'rejected' }, null, 2));
}

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkRun } from '../twins/bench/rollback.mjs';
import { lightReading } from '../twins/bench/chips.mjs';

// Synthetic fixtures keep the default test suite independent of external data.
function fixture() {
  const meta = { type: 'meta', schema: 1, backend: 'qnx-native-ipc', scenario: 'rollback',
    producer_run_id: 'fixture', requested_inputs: 100, deadline_ms: 10 };
  const summary = { type: 'summary', phase: 'rolled_back', samples: 100, outputs: 100,
    missing_outputs: 0, timing_origin_ns: 123_000_000 };
  const samples = [], receipts = [];
  for (let seq = 1; seq <= 100; seq++) {
    const source = seq >= 21 && seq <= 40 ? 'candidate' : 'baseline';
    const event = seq === 21 ? 'candidate_promoted' : seq === 41 ? 'candidate_rolled_back' : '';
    const output = seq / 1000;
    const offset = (seq - 1) * 200_000_000;
    const acquired = summary.timing_origin_ns + offset;
    samples.push({ type: 'sample', sequence: seq, output_delivered: true, event, source,
      [source]: { position: output }, output, acquired_offset_ns: offset });
    receipts.push({ at: acquired + 700, packet: { type: 'authoritative_output', schema: 1,
      producer_run_id: 'fixture', sequence: seq, source, position_m: output,
      deadline_ns: acquired + 10_000_000 } });
  }
  return { meta, summary, samples, receipts };
}

test('receipt replay follows both changes in source and retains nanoseconds', () => {
  assert.deepEqual(checkRun(fixture()), {
    matched: 100, switches: [[21, 'candidate'], [41, 'baseline']], maxNs: 700, rollbackNs: 700,
  });
});

test('the same position from the former source is rejected at either switch', () => {
  for (const i of [20, 40]) {
    const run = fixture();
    run.receipts[i].packet.source = run.receipts[i - 1].packet.source;
    assert.throws(() => checkRun(run), new RegExp('Receipt ' + (i + 1) + ': source'));
  }
});

test('check the run, sequence and exact position independently', () => {
  for (const [change, reason] of [
    [{ sequence: 40 }, /Receipt 41: stale/], [{ sequence: 42 }, /Receipt 41: order/],
    [{ producer_run_id: 'another' }, /identity at 41/], [{ position_m: 0.041001 }, /Position at 41/],
    [{ deadline_ns: 0 }, /Deadline at 41/],
  ]) {
    const run = fixture();
    Object.assign(run.receipts[40].packet, change);
    assert.throws(() => checkRun(run), reason);
  }
  const run = fixture();
  run.receipts.pop();
  assert.throws(() => checkRun(run), /Receipt count/);
});

test('the published deadline is inclusive and one nanosecond late fails', () => {
  const run = fixture();
  const row = run.receipts[40];
  row.at = row.packet.deadline_ns;
  assert.equal(checkRun(run).rollbackNs, 10_000_000);
  row.at++;
  assert.throws(() => checkRun(run), /Receipt time at 41/);
  row.at -= 10_000_002;
  assert.throws(() => checkRun(run), /Receipt time at 41/);
});

function light(commands, count) {
  const messages = commands.map(byte => ({ address: 35, read: false, bytes: [byte] }));
  messages.push({ address: 35, read: true, bytes: [count >> 8, count & 255] });
  return lightReading({ messages, openBits: null });
}

test('identical counts use different scales when H2 and longer measurement time are recorded', () => {
  const high = light([0x42, 0x65, 0x20], 226);
  const high2 = light([0x42, 0x65, 0x21, 0x47, 0x7e, 0x21], 226);
  assert.equal(high.fixedScaleApplies, true);
  assert.equal(Math.floor(high.lux), 188);
  assert.equal(high2.fixedScaleApplies, false);
  assert.equal(high2.time, 254);
  assert.equal(high2.lux.toFixed(2), '25.58');
  assert.equal(light([0x42, 0x65, 0x21], 226).lux, high.lux / 2);
});

test('the adapter never infers a default from a partial sensor configuration', () => {
  assert.throws(() => light([0x20], 226), /Incomplete/);
  assert.throws(() => light([0x42, 0x65], 226), /Incomplete/);
  assert.throws(() => light([0x42, 0x65, 0x23], 226), /Unknown/);
});

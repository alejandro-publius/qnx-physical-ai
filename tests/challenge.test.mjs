import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runBench } from '../lab/bench.mjs';
import { referenceRun } from '../lib/studio.mjs';
import { simulatePair } from '../replay/reduce.mjs';
import { challenge } from '../web/challenge.mjs';
import { DEFAULT_LINE, simulateLine } from '../web/line.mjs';
import { makeItem, readPayload } from '../web/pack.mjs';
import { limits, simulate } from '../web/scheduler.mjs';
import { deviceCase, deviceObservation } from '../web/studio-case.mjs';

const pack = (name) =>
  readPayload(readFileSync(new URL('../packs/' + name + '.json', import.meta.url), 'utf8'));
const warehouse = await pack('warehouse');
const automation = await pack('automation');
const hardware = await pack('virtual-hardware');
const reference = referenceRun();

test('a one-field Replay edit reveals the shortened test’s missing failure', async () => {
  const data = structuredClone(warehouse.items[0].data);
  data.events.splice(2, 1);
  assert.equal(simulatePair(data).legacy.passed, true);
  const item = await makeItem(data);
  const result = challenge(item);
  assert.equal(result.variants.length, 3);
  const [first, swap, repeat] = result.variants;
  assert.deepEqual(first.data, {
    ...data,
    events: [...data.events.slice(0, 2), { ...data.events[2], generation: 1 }],
  });
  assert.match(first.detail, /event 3.*legacy.*6.*fixed.*5/);
  assert.deepEqual(swap.data.events, [data.events[1], data.events[0], data.events[2]]);
  assert.deepEqual(repeat.data.events, [...data.events, data.events[0]]);
  const pairs = result.variants.map((v) => simulatePair(v.data));
  assert.deepEqual(
    pairs.map((p) => p.legacy.firstMismatch),
    [3, 2, 4],
  );
  assert.ok(pairs.every((p) => p.fixed.passed));
  first.data.events[0].value = 42;
  assert.equal(item.data.events[0].value, 8);
  assert.equal(repeat.data.events[0].value, 8);
});

test('Replay respects event limits, detects masking and can return no witnesses', async () => {
  const source = warehouse.items[0];
  const masked = challenge(source).variants.find((v) => simulatePair(v.data).legacy.passed);
  assert.match(masked.detail, /masks/);
  const single = await makeItem({
    ...source.data,
    events: [{ generation: 999, sequence: 999, value: 99 }],
  });
  const none = challenge(single);
  assert.deepEqual(none.variants, []);
  assert.match(none.description, /No different outcome/);
  const events = Array.from({ length: 64 }, (_, i) => ({
    generation: i + 2,
    sequence: i + 2,
    value: i,
  }));
  const full = challenge(await makeItem({ ...single.data, events }));
  assert.ok(full.examined <= 64 * 6 + 63);
  assert.equal(full.variants.length, 3);
  for (const v of full.variants) {
    assert.equal(v.data.events.length, 64);
    assert.ok(simulatePair(v.data).legacy.firstMismatch);
  }
});

test('scheduler finds the nearest changes in who misses, verified against every legal one-field edit', async () => {
  function misses(data) {
    return [false, true]
      .map((after) =>
        simulate(data, after)
          .tasks.map((t) => t.slack < 0)
          .join(),
      )
      .join('/');
  }
  for (const item of (await pack('deadlines')).items) {
    const { data } = item;
    const original = misses(data);
    const best = new Map();
    for (const [i, task] of data.tasks.entries()) {
      for (const field of ['priority', 'cpu', 'release', 'lock']) {
        const [min, max] = limits[field];
        for (let n = min; n <= max; ++n) {
          const trial = structuredClone(data);
          trial.tasks[i][field] = n;
          if (trial.tasks[i].lock > trial.tasks[i].cpu) continue;
          const key = misses(trial);
          if (key !== original)
            best.set(key, Math.min(best.get(key) ?? Infinity, Math.abs(task[field] - n)));
        }
      }
    }
    const { variants } = challenge(item);
    const distance = (v) =>
      data.tasks
        .flatMap((t, i) => Object.keys(limits).map((k) => Math.abs(t[k] - v.data.tasks[i][k])))
        .reduce((a, b) => a + b, 0);
    assert.deepEqual(variants.map(distance), [...best.values()].sort((a, b) => a - b).slice(0, 3));
    for (const v of variants) assert.equal(distance(v), best.get(misses(v.data)));
  }
  const {
    variants: [first],
  } = challenge(warehouse.items[2]);
  assert.equal(first.data.tasks[1].cpu, 6);
  assert.match(first.detail, /Encoder.*misses.*9 ms.*8 ms/);
  assert.deepEqual(
    simulate(first.data, true).tasks.map((t) => t.slack < 0),
    [false, true, false],
  );
});

test('ID tracking accepts the gate tie and holds a scan one millisecond later', async () => {
  for (const [delayMs, expected] of [
    [0, 1881],
    [1800, 1881],
    [1880, 1881],
    [1881, 1880],
    [4000, 1880],
  ]) {
    const data = { ...DEFAULT_LINE, policy: 'tracked', delayMs };
    const {
      variants: [first],
    } = challenge(await makeItem(data));
    assert.deepEqual(first.data, { ...data, delayMs: expected });
    assert.equal(simulateLine(first.data).stats.held, Number(expected === 1881));
    assert.match(first.detail, expected === 1881 ? /1 ms late/ : /at the gate deadline/);
  }
  const [alternate] = challenge(warehouse.items[1]).variants;
  assert.equal(alternate.data.policy, 'tracked');
  assert.deepEqual(simulateLine(alternate.data).stats, { correct: 7, wrong: 0, held: 1 });
});

test('conveyor crossing search agrees with a full millisecond sweep of FIFO inputs', async () => {
  const totals = (data) => {
    const { wrong, held } = simulateLine(data).stats;
    return [wrong, held].join();
  };
  const base = { ...DEFAULT_LINE, parcel: 2, delayMs: 3001, spacingMs: 1001 };
  const original = totals(base);
  const best = new Map();
  for (const [key, min, max] of [
    ['delayMs', 0, 4000],
    ['spacingMs', 800, 1600],
    ['parcel', 1, 8],
  ]) {
    for (let n = min; n <= max; n++) {
      const result = totals({ ...base, [key]: n });
      if (result !== original)
        best.set(result, Math.min(best.get(result) ?? Infinity, Math.abs(base[key] - n)));
    }
  }
  const { examined, variants } = challenge(await makeItem(base));
  assert.ok(examined < 100);
  const distances = variants
    .filter((v) => v.data.policy === 'fifo' && v.data.fault === 'delay')
    .map((v) => {
      const distance = ['delayMs', 'spacingMs', 'parcel'].reduce(
        (sum, key) => sum + Math.abs(v.data[key] - base[key]),
        0,
      );
      assert.equal(distance, best.get(totals(v.data)));
      return distance;
    });
  assert.deepEqual(distances, [...best.values()].sort((a, b) => a - b).slice(0, 3));
});

test('display witnesses preserve the count window and agree with the full trace', async () => {
  const item = automation.items.find((i) => i.kind === 'bench');
  const result = challenge(item);
  assert.equal(result.examined, 55);
  assert.match(result.variants[0].detail, /0005 → 0006/);
  for (const variant of result.variants) {
    const { data, detail } = variant;
    assert.equal(data.start, item.data.start);
    assert.equal(data.end, item.data.end);
    const { trace, summary } = runBench(data);
    if (!summary.wrong && !summary.unreadable) assert.match(detail, /invisible/);
    else assert.ok(detail.includes(trace[summary.firstMismatch].observed));
  }
  const narrow = await makeItem({ ...item.data, digits: 1, position: 0, start: 0, end: 9 });
  assert.equal(challenge(narrow).examined, 13);
});

test('device witnesses select validated host observations and preserve source pins', () => {
  for (const item of hardware.items) {
    const result = challenge(item, reference);
    assert.ok(result.variants.length > 0);
    for (const { data, detail } of result.variants) {
      assert.equal(data.device, item.data.device);
      assert.equal(data.revision, item.data.revision);
      assert.equal(detail, deviceObservation(reference.devices[data.device], data).message);
    }
  }
  const [climate, matrix, keypad, light] = hardware.items.map(
    (i) => challenge(i, reference).variants,
  );
  assert.equal(climate[0].data.input.bit, 16);
  assert.deepEqual(matrix[0].data.input, { fault: 21, step: 21 });
  assert.match(matrix[0].detail, /never lit.*returned 0/);
  assert.match(keypad[0].detail, /only once/);
  assert.ok(light.some((v) => v.data.input.count === 257 && v.data.input.fault === 'swap'));
});

test('recordings fail closed and immutable releases or recipes give explicit limits', async () => {
  const item = await makeItem(deviceCase('matrix', { fault: 0, step: 30 }));
  const bad = structuredClone(reference);
  bad.devices.matrix.study.runs[1].exit = 42;
  for (const r of [
    null,
    bad,
    { ...reference, target: 'aarch64le' },
    { ...reference, schema: 'unknown' },
  ]) {
    assert.equal(challenge(item, r).examined, 0);
    assert.match(challenge(item, r).description, /recording/);
  }
  const cases = automation.items.find((i) => i.kind === 'cases');
  const recipe = (await pack('qnx-ipc')).items.find((i) => i.kind === 'recipe');
  assert.match(challenge(cases).description, /Replay case/);
  assert.match(challenge(recipe).description, /probe times/);
  for (const unavailable of [cases, recipe]) assert.deepEqual(challenge(unavailable).variants, []);
  assert.throws(() => challenge({ kind: 'unknown' }), /pack item/);
});

test('results are deterministic, independent, bounded and accepted by Exchange', async () => {
  for (const item of [...warehouse.items, ...hardware.items, ...automation.items]) {
    const source = structuredClone(item);
    const result = challenge(item, reference);
    assert.deepEqual(result, challenge(item, reference));
    assert.deepEqual(item, source);
    assert.ok(result.examined <= 516 && result.examined >= result.variants.length);
    assert.ok(result.variants.length <= 3);
    const hashes = new Set([item.sha256]);
    for (const { label, detail, data } of result.variants) {
      assert.ok(label && detail);
      const rebuilt = await makeItem(data);
      assert.equal(rebuilt.kind, item.kind);
      assert.deepEqual(rebuilt.data, data);
      assert.ok(!hashes.has(rebuilt.sha256));
      hashes.add(rebuilt.sha256);
    }
  }
});

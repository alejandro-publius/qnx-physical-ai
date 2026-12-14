import assert from 'node:assert/strict';
import test from 'node:test';
import { crc32 as referenceCrc } from 'node:zlib';
import { crc32, encodePackets, simulate } from '../genome/model.mjs';

const scenarios = ['clean', 'drop', 'corrupt', 'duplicate', 'late', 'reorder', 'mixed'];
const byId = (_, i) => i;
const ids = Array.from({ length: 384 }, byId);

test('configuration accepts bounded settings and rejects data, accessors and coercions', () => {
  assert.deepEqual(simulate().config, { scenario: 'mixed', seed: 42, budget: 8, repair: false });
  for (const config of [
    { scenario: 'clean', seed: 1, budget: 1, repair: false },
    { scenario: 'mixed', seed: 999999, budget: 1000, repair: true },
  ]) {
    assert.deepEqual(simulate(Object.freeze(config)).config, config);
  }
  for (const [key, values] of Object.entries({
    scenario: [null, '', 'Clean', 'custom', ['mixed'], undefined],
    seed: [0, -1, 1000000, '42', 1.5, NaN, Infinity, true, undefined],
    budget: [0, 1001, 2.5, -1, '8', null, Infinity, undefined],
    repair: [null, 1, 0, 'true', undefined],
  })) {
    for (const value of values) assert.throws(() => simulate({ [key]: value }), new RegExp(key));
  }
  let accessed = false;
  const getter = { get seed() { accessed = true; return 1; } };
  for (const input of [
    null, 0, [], 'clean', { packets: [] }, { tiles: [] }, { url: 'file' }, getter,
    Object.create({ scenario: 'drop' }), JSON.parse('{"__proto__":{}}'),
    { [Symbol('values')]: 42 }, Object.defineProperty({}, 'extra', { value: true }),
  ]) assert.throws(() => simulate(input));
  assert.equal(accessed, false);
});

test('the same seed yields isolated runs with sorted IDs and varied synthetic integers', () => {
  const first = simulate();
  assert.deepEqual(first, simulate({ seed: 42 }));
  first.tiles[0].value = -1;
  first.packets.pop();
  first.config.seed = 1;
  assert.deepEqual(simulate().packets[0], { id: 0, value: 24, delay: 2, crc: 3390567606 });
  assert.notDeepEqual(simulate({ seed: 1 }).packets, simulate({ seed: 2 }).packets);
  for (const seed of [1, 42, 999999]) {
    const { tiles, packets } = simulate({ scenario: 'clean', seed });
    assert.deepEqual(tiles.map(row => row.id), ids);
    assert.deepEqual(packets.map(row => row.id), ids);
    assert.ok(tiles.every(row => row.state === 'ok' && !row.reordered));
    assert.ok(tiles.every(row => Number.isInteger(row.value) && row.value >= 15 && row.value <= 45));
    assert.ok(tiles.every(row => Number.isInteger(row.delay) && row.delay >= 1 && row.delay <= 6));
    const mean = tiles.reduce((sum, row) => sum + row.value, 0) / tiles.length;
    assert.ok(mean > 27 && mean < 33);
    assert.ok(new Set(tiles.map(row => row.value)).size >= 20);
  }
});

test('single faults isolate disjoint positions across rows in the mixed scenario', () => {
  const clean = simulate({ scenario: 'clean' });
  const mixed = simulate();
  const affected = new Set();
  for (const [scenario, changes] of Object.entries({
    drop: { count: 376, accepted: 376, missing: 8 },
    corrupt: { accepted: 376, missing: 8, corrupt: 8 },
    duplicate: { count: 392, duplicates: 8 },
    late: { late: 8 },
    reorder: { reordered: 8 },
  })) {
    const one = simulate({ scenario });
    assert.deepEqual(one.summary, { ...clean.summary, ...changes });
    const positions = new Set();
    for (const id of ids) {
      const tile = one.tiles[id];
      if (scenario === 'duplicate') {
        const copies = one.packets.filter(frame => frame.id === id);
        if (copies.length === 1) continue;
        assert.deepEqual(copies, [clean.packets[id], clean.packets[id]]);
        assert.deepEqual(mixed.packets.filter(frame => frame.id === id), copies);
      } else if (tile.state === 'ok' && !tile.reordered) {
        continue;
      }
      if (scenario === 'drop' || scenario === 'corrupt') {
        assert.deepEqual(tile, {
          id, value: null, delay: null, state: scenario === 'drop' ? 'missing' : 'corrupt', reordered: false,
        });
      }
      if (scenario === 'late') assert.ok(tile.delay >= 12 && tile.delay <= 28);
      assert.deepEqual(tile, mixed.tiles[id]);
      assert.ok(!affected.has(id));
      positions.add(id);
      affected.add(id);
    }
    assert.equal(positions.size, 8);
    assert.equal(new Set([...positions].map(id => Math.floor(id / 16))).size, 8);
  }
  assert.deepEqual(mixed.summary, {
    count: 384, accepted: 368, missing: 16, corrupt: 8, duplicates: 8, late: 8, reordered: 8,
  });
});

test('repairs append only unavailable IDs, keeping the original stream, damage and lateness', () => {
  for (const scenario of scenarios) {
    const initial = simulate({ scenario });
    const repaired = simulate({ scenario, repair: true });
    const unavailable = initial.tiles.filter(row => row.value === null).map(row => row.id);
    const suffix = repaired.packets.slice(initial.packets.length);
    assert.deepEqual(repaired.packets.slice(0, initial.packets.length), initial.packets);
    assert.deepEqual(suffix.map(frame => frame.id), unavailable);
    assert.ok(suffix.every(frame => frame.delay > 28));
    assert.equal(repaired.summary.accepted, 384);
    assert.equal(repaired.summary.missing, 0);
    assert.equal(repaired.summary.corrupt, initial.summary.corrupt);
    assert.equal(repaired.summary.duplicates, initial.summary.duplicates);
    assert.equal(repaired.summary.late, initial.summary.late + unavailable.length);
    assert.deepEqual(repaired.tiles.filter(row => row.state === 'repaired').map(row => row.id), unavailable);
    assert.deepEqual(repaired.tiles.map(row => row.value), simulate({ scenario: 'clean' }).tiles.map(row => row.value));
  }
  // A retry above the previous highest valid ID is still in order.
  const last = simulate({ seed: 1, repair: true }).tiles.at(-1);
  assert.equal(last.state, 'repaired');
  assert.equal(last.reordered, false);
});

test('budget equality passes and changing only the budget leaves delivery untouched', () => {
  const { packets, tiles, summary } = simulate({ budget: 3, repair: true });
  assert.deepEqual(packets, simulate({ budget: 1000, repair: true }).packets);
  assert.ok(tiles.some(tile => tile.delay === 3 && tile.state === 'ok'));
  assert.ok(tiles.some(tile => tile.delay === 4 && tile.state === 'late'));
  assert.equal(summary.late, tiles.filter(tile => tile.delay > 3).length);
  const relaxed = simulate({ budget: 1000, repair: true });
  assert.equal(relaxed.summary.late, 0);
  assert.equal(relaxed.tiles.filter(tile => tile.state === 'repaired').length, 16);
});

test('CRC-32/IEEE and unsigned ASCII records match the relay format', () => {
  assert.equal(crc32(''), 0);
  assert.equal(crc32('123456789'), 0xcbf43926);
  assert.throws(() => crc32('é'), /ASCII/);
  assert.throws(() => crc32(123), /ASCII/);
  const sim = simulate();
  assert.ok(encodePackets(sim).startsWith('384 8\n0 24 2 3390567606\n'));
  for (const patch of [{ id: 384 }, { value: -1 }, { delay: '5\n' }, { crc: 2 ** 32 }]) {
    assert.throws(() => encodePackets({ config: sim.config, packets: [{ ...sim.packets[0], ...patch }] }));
  }
});

test('independent decoding and zlib checks reproduce all counters including overlaps', () => {
  for (const scenario of scenarios) {
    for (const repair of [false, true]) {
      for (const [seed, budget] of [[1, 1], [42, 8], [999999, 1000]]) {
        const sim = simulate({ scenario, seed, budget, repair });
        const lines = encodePackets(sim).split('\n');
        assert.equal(lines.pop(), '');
        assert.equal(lines.shift(), `${lines.length} ${budget}`);
        const accepted = new Map();
        let corrupt = 0;
        let duplicates = 0;
        for (const line of lines) {
          const [id, value, delay, crc] = line.split(' ').map(Number);
          assert.equal([id, value, delay, crc].join(' '), line);
          if (referenceCrc(`${id}:${value}:${delay}`) !== crc) corrupt++;
          else if (accepted.has(id)) duplicates++;
          else accepted.set(id, { value, delay });
        }
        const order = [...accepted.keys()];
        const reordered = order.filter((id, i) => order.slice(0, i).some(prior => prior > id));
        const late = [...accepted.values()].filter(record => record.delay > budget).length;
        assert.deepEqual(sim.summary, {
          count: lines.length, accepted: accepted.size, missing: 384 - accepted.size,
          corrupt, duplicates, late, reordered: reordered.length,
        });
        for (const tile of sim.tiles) {
          assert.equal(tile.reordered, reordered.includes(tile.id));
          assert.equal(tile.value, accepted.get(tile.id)?.value ?? null);
          assert.equal(tile.delay, accepted.get(tile.id)?.delay ?? null);
        }
      }
    }
  }
});

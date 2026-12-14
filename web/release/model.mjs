// The reference uses a lexicographic pair, independent of platform.c's packed revision.
export function display(events, legacy = false) {
  let epoch = 0, sequence = 0, value = null;
  return events.map(([generation, seq, incoming]) => {
    if ((legacy && generation !== epoch) || generation > epoch ||
        (generation === epoch && seq > sequence)) {
      epoch = generation;
      sequence = seq;
      value = incoming;
    }
    return value;
  });
}

// Every nonempty ordered subsequence of this eight-message capture. A useful
// witness has a wrong intermediate value, a matching final value and the
// original divergent message. Prefer the smallest span to resolve length ties.
export function study(events) {
  if (events.length !== 8) throw Error('Expected eight recorded messages');
  const full = display(events), old = display(events, true);
  const first = full.findIndex((v, i) => old[i] !== v);
  const sets = [], hidden = [];
  for (let mask = 1; mask < 256; mask++) {
    const indices = events.map((_, i) => i).filter(i => mask & (1 << i));
    const rows = indices.map(i => events[i]);
    const fixed = display(rows), legacy = display(rows, true);
    const bad = fixed.findIndex((v, i) => legacy[i] !== v);
    const item = { indices, rows, fixed, legacy, bad };
    sets.push(item);
    if (bad >= 0 && indices[bad] === first && fixed.at(-1) === legacy.at(-1)) hidden.push(item);
  }
  const span = x => x.indices.at(-1) - x.indices[0];
  hidden.sort((a, b) => a.rows.length - b.rows.length || span(a) - span(b));
  return { sets, failing: sets.filter(c => c.bad >= 0).length,
    masked: hidden.length, shortest: hidden[0] };
}

// The reported p99 and maximum bound the number of late samples. The
// underlying observations were not recorded. Never invent an exact count.
export function timing(row, limit, samples = 500) {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000000000 ||
      samples !== 500 || !['ipc','pulse'].includes(row.id) || row.status !== 'pass')
    throw Error('Expected a passing 500-sample mailbox probe and a positive limit in ns');
  let min = 0, max = samples, previous = 0;
  for (const [rank, value] of [[250, row.p50_ns], [495, row.p99_ns], [500, row.max_ns]]) {
    if (!Number.isSafeInteger(value) || value < previous) throw Error('Invalid order statistics');
    if (value <= limit) max = samples - rank;
    else min = Math.max(min, samples - rank + 1);
    previous = value;
  }
  return { min, max, p99Pass: row.p99_ns <= limit, peakPass: row.max_ns <= limit };
}

export function recipe(limit) {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000000000)
    throw Error('Invalid budget');
  return { id: 'replay-' + limit + 'ns', name: 'Replay budget', version: '1.0.0',
    author: 'QNX Hub', category: 'IPC', samples: 500, steps: ['ipc', 'pulse'],
    description: 'Check the p99 duration of message replies and local pulses independently.',
    budgetNs: { ipc: limit, pulse: limit } };
}

// For the two pinned public BH1750 recordings, read the mode and the two
// halves of the measurement time register before interpreting the count.
export function measure({ writes, bytes }) {
  let upper, lower, mode;
  if (!Array.isArray(writes) || !Array.isArray(bytes) || bytes.length !== 2 ||
      ![...writes, ...bytes].every(n => Number.isInteger(n) && n >= 0 && n <= 255))
    throw Error('Malformed capture');
  for (const b of writes) {
    if (b === 1) continue;
    if ((b & 0xf8) === 0x40) upper = (b & 7) << 5;
    else if ((b & 0xe0) === 0x60) lower = b & 31;
    else if (b === 32 || b === 33) mode = b;
    else throw Error('Unknown light sensor command');
  }
  const time = upper + lower, h2 = mode === 33;
  if (!mode || !(time >= 31 && time <= 254)) throw Error('Incomplete light sensor setup');
  const count = bytes[0] * 256 + bytes[1];
  return { time, mode: h2 ? 'H2' : 'H', count, original: Math.floor(count * 5 / 6),
    corrected: count * 5 * 69 / (6 * time * (h2 ? 2 : 1)), compatible: !h2 && time === 69 };
}

export function candidate(text, expected) {
  const rows = text.replaceAll('\r\n', '\n').split('\n');
  if (rows.pop() !== '' || rows.length !== expected.length ||
      !rows.every(row => /^(0|[1-9][0-9]?)$/.test(row))) throw Error('Malformed or incomplete reply stream');
  const i = rows.findIndex((s, j) => Number(s) !== expected[j]);
  return i < 0 ? { passed: true, replies: expected.length }
    : { passed: false, reply: i + 1, expected: expected[i], observed: Number(rows[i]) };
}

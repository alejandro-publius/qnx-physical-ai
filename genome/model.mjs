// Synthetic transport exercise. Sixteen adjacent slots per display row (1–22, X, Y).
// All values and delivery times originate in a seeded generator.
const WIDTH = 16;
const SIZE = 24 * WIDTH;
const FAULTS = ['drop', 'corrupt', 'duplicate', 'late', 'reorder'];
const DEFAULTS = { scenario: 'mixed', seed: 42, budget: 8, repair: false };

function integer(value, min, max, label) {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new RangeError(`${label} must be an integer from ${min} to ${max}.`);
  }
  return value;
}

function configure(options) {
  if (!options || typeof options !== 'object' ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(options))) {
    throw new TypeError('Expected a simulation configuration object.');
  }
  const config = { ...DEFAULTS };
  for (const key of Reflect.ownKeys(options)) {
    const field = Object.getOwnPropertyDescriptor(options, key);
    if (!Object.hasOwn(DEFAULTS, key) || !field.enumerable || !Object.hasOwn(field, 'value')) {
      throw new TypeError('Only scenario, seed, budget and repair settings are supported.');
    }
    config[key] = field.value;
  }
  if (!['clean', ...FAULTS, 'mixed'].includes(config.scenario)) {
    throw new TypeError('Unknown simulation scenario.');
  }
  integer(config.seed, 1, 999999, 'seed');
  integer(config.budget, 1, 1000, 'budget');
  if (typeof config.repair !== 'boolean') throw new TypeError('repair must be a boolean.');
  return config;
}

// Reflected CRC-32/IEEE, shared wire format with the C receiver.
export function crc32(text) {
  if (typeof text !== 'string') throw new TypeError('Expected ASCII text.');
  let crc = 0xffffffff;
  for (let i = 0; i < text.length; i++) {
    const byte = text.charCodeAt(i);
    if (byte > 127) throw new TypeError('Expected ASCII text.');
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function packet({ id, value, delay }) {
  return { id, value, delay, crc: crc32(`${id}:${value}:${delay}`) };
}

// Keep the random stream identical on browsers and Node. The same seed gives
// the same original measurements regardless of faults, budget or retries.
function generator(seed) {
  let state = seed;
  return bound => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return Math.floor(state * bound / 0x100000000);
  };
}

function generateTiles(random) {
  let offset = 0;
  return Array.from({ length: SIZE }, (_, id) => {
    if (id % WIDTH === 0) offset = random(7) - 3;
    const value = 30 + offset + random(13) + random(13) - 12;
    return { id, value, delay: random(6) + 1 };
  });
}

// Reserve one pair per fault in each three-row band. Even a swap cannot
// collide with a different fault. A single scenario isolates its mixed IDs.
function planFaults(random) {
  const plan = new Map();
  const band = 3 * WIDTH;
  for (let start = 0; start < SIZE; start += band) {
    const pairs = Array.from({ length: band / 2 }, (_, i) => start + 2 * i);
    for (const fault of FAULTS) {
      const [base] = pairs.splice(random(pairs.length), 1);
      plan.set(fault === 'reorder' ? base : base + random(2), fault);
    }
  }
  return plan;
}

function transmit(source, scenario, random) {
  const plan = planFaults(random);
  const packets = [];
  for (let id = 0; id < source.length; id++) {
    const planned = plan.get(id);
    const fault = scenario === 'mixed' || scenario === planned ? planned : undefined;
    if (fault === 'drop') continue;
    if (fault === 'reorder') {
      packets.push(packet(source[id + 1]), packet(source[id]));
      id++;
      continue;
    }
    const tile = source[id];
    const frame = packet(fault === 'late' ? { ...tile, delay: 12 + random(17) } : tile);
    if (fault === 'corrupt') frame.crc = (frame.crc ^ 1) >>> 0;
    packets.push(frame);
    if (fault === 'duplicate') packets.push({ ...frame });
  }
  return packets;
}

export function simulate(options = {}) {
  const config = configure(options);
  const random = generator(config.seed);
  const source = generateTiles(random);
  const packets = transmit(source, config.scenario, random);
  const tiles = source.map(({ id }) => ({
    id, value: null, delay: null, state: 'missing', reordered: false,
  }));
  const summary = {
    count: 0, accepted: 0, missing: SIZE, corrupt: 0, duplicates: 0, late: 0, reordered: 0,
  };
  let highest = -1;
  function receive({ id, value, delay, crc }, retry) {
    summary.count++;
    const tile = tiles[id];
    if (crc !== crc32(`${id}:${value}:${delay}`)) {
      summary.corrupt++;
      if (tile.value === null) tile.state = 'corrupt';
      return;
    }
    if (tile.value !== null) {
      summary.duplicates++;
      return;
    }
    const late = delay > config.budget;
    const reordered = id < highest;
    highest = Math.max(highest, id);
    summary.accepted++;
    summary.missing--;
    if (late) summary.late++;
    if (reordered) summary.reordered++;
    const state = retry ? 'repaired' : late ? 'late' : 'ok';
    tiles[id] = { id, value, delay, state, reordered };
  }

  for (const frame of packets) receive(frame, false);
  if (config.repair) {
    // Revisit only absent slots. Keep the original stream and all its counters.
    for (const { id, value } of tiles) {
      if (value !== null) continue;
      const frame = packet({ ...source[id], delay: 29 + random(20) });
      packets.push(frame);
      receive(frame, true);
    }
  }
  return { config, packets, tiles, summary };
}

export function encodePackets({ config, packets }) {
  if (!Array.isArray(packets)) throw new TypeError('Expected packets.');
  const count = integer(packets.length, 1, 1024, 'count');
  const budget = integer(config.budget, 1, 1000, 'budget');
  const lines = [`${count} ${budget}`];
  for (const { id, value, delay, crc } of packets) {
    integer(id, 0, SIZE - 1, 'id');
    integer(value, 0, 65535, 'value');
    integer(delay, 0, 10000, 'delay');
    integer(crc, 0, 0xffffffff, 'crc');
    lines.push(`${id} ${value} ${delay} ${crc}`);
  }
  return lines.join('\n') + '\n';
}

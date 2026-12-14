// A fixed, fictional display clock. No device inputs, physical units or controls.
const COUNT = 120;
const HZ = 5;
const HANDOFF = 45;
const DEVICES = ['robot', 'sequencer', 'monitor', 'scanner'];
const SCENARIOS = ['incident', 'clean', 'burst'];
const WINDOWS = [[HANDOFF, 57], [74, 82], [96, 102]];

function sourceAt(device, index) {
  return device === 'monitor' && index >= HANDOFF ? 'B' : 'A';
}

// The display expects one update per slot. This checker only sees the active
// connection, the slot number, the previous acceptance and the arriving packet.
// A packet with correct metadata but a corrupt value needs a separate check.
export function checkDelivery(slot, packet) {
  const { source, seq, lastAccepted = 0 } = slot;
  if (!['A', 'B'].includes(source) || !Number.isSafeInteger(seq) || seq < 1 ||
      !Number.isSafeInteger(lastAccepted) || lastAccepted < 0 || lastAccepted >= seq) {
    throw new RangeError('Invalid receiver slot');
  }
  if (packet === null) return 'missing';
  if (!packet || !['A', 'B'].includes(packet.source) ||
      !Number.isSafeInteger(packet.seq) || packet.seq < 1 ||
      !Number.isInteger(packet.value) || packet.value < 0 || packet.value > 99) {
    throw new RangeError('Invalid display packet');
  }
  if (packet.source !== source) return 'source';
  if (packet.seq <= lastAccepted) return 'stale';
  if (packet.seq !== seq) return 'order';
  return 'ok';
}

function makeStream(device, seed) {
  const offset = DEVICES.indexOf(device) * 17;
  let state = seed + offset;
  return Array.from({ length: COUNT }, (_, i) => {
    // Integer arithmetic keeps saved runs reproducible across JS engines.
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const phase = (i + offset + seed) % 56;
    const value = 17 + 2 * Math.min(phase, 56 - phase) + (state >>> 29);
    return { source: sourceAt(device, i), seq: i + 1, value };
  });
}

function receive(device, stream, i, window) {
  if (!window) return stream[i];
  switch (device) {
    case 'robot': return stream[window[0] - 1]; // Repeated last position.
    case 'sequencer': return null;
    case 'monitor': return { ...stream[i], source: 'A' }; // Identical reading, wrong connection.
    case 'scanner': return stream[i + ((i - window[0]) % 2 === 0 ? 1 : -1)];
  }
}

function describe(reason, slot, packet) {
  switch (reason) {
    case 'stale': return `Position update ${packet.seq} repeated. Expected ${slot.seq}.`;
    case 'missing': return `Packet ${slot.seq} did not arrive. The value is unknown.`;
    case 'source': return 'The reading matches, but it came from A after the switch to B.';
    case 'order': return `Frame ${packet.seq} arrived in slot ${slot.seq}. The display skipped it.`;
    case 'ok': return `Update ${slot.seq} arrived in order from source ${slot.source}.`;
  }
}

const TITLES = {
  stale: 'Position repeated',
  missing: 'Packet gap',
  source: 'Previous source returned',
  order: 'Frames out of order',
};

function summarize(device, frames) {
  const events = [];
  const add = (index, kind, title, detail) => events.push({ index, title, detail, kind });
  add(0, 'info', 'Replay started', 'The display expects one update every 0.2 seconds from source A.');
  add(20, 'info', 'First 20 checks passed', 'The source and update numbers match the display history.');
  for (const f of frames) {
    const prior = frames[f.index - 1];
    if (f.fault && !prior?.fault) {
      add(f.index, 'fault', TITLES[f.reason], f.detail);
    } else if (!f.fault && prior?.fault) {
      add(f.index, 'recovery', 'Delivery resumed', f.detail);
    } else if (f.index === HANDOFF) {
      add(f.index, 'info', device === 'monitor' ? 'Switched to source B' : 'Order checked', f.detail);
    } else if (f.index === 90 && !events.some((e) => e.kind === 'fault')) {
      add(f.index, 'info', 'Source checked', f.detail);
    }
  }
  const held = frames.filter((f) => f.held).length;
  add(COUNT - 1, 'info', 'Replay complete', `${COUNT - held} of ${COUNT} updates accepted. ${held} withheld.`);
  return events;
}

export function buildRun(device, scenario = 'incident', seed = 42) {
  if (!DEVICES.includes(device)) throw new RangeError('Unknown instrument');
  if (!SCENARIOS.includes(scenario)) throw new RangeError('Unknown replay scenario');
  if (!Number.isInteger(seed) || seed < 1 || seed > 9999) {
    throw new RangeError('Seed must be an integer from 1 to 9999');
  }
  const stream = makeStream(device, seed);
  const windows = WINDOWS.slice(0, { clean: 0, incident: 1, burst: 3 }[scenario]);
  let lastAccepted = 0;
  const frames = stream.map((reference, index) => {
    const slot = { source: sourceAt(device, index), seq: index + 1, lastAccepted };
    const window = windows.find(([from, to]) => index >= from && index < to);
    const packet = receive(device, stream, index, window);
    const reason = checkDelivery(slot, packet);
    const held = reason !== 'ok';
    if (!held) lastAccepted = packet.seq;
    // Reconstruct the ground truth from the original record separately, so a
    // regression in the receiver can be distinguished from the underlying fault.
    const fault = packet === null || packet.seq !== reference.seq || packet.source !== reference.source;
    return {
      index, t: index / HZ, expected: reference.value, observed: packet?.value ?? null,
      guarded: held ? null : packet.value, fault, held, detail: describe(reason, slot, packet),
      expectedSource: reference.source, observedSource: packet?.source ?? null,
      expectedSeq: reference.seq, observedSeq: packet?.seq ?? null, reason,
    };
  });
  return { device, scenario, seed, frames, events: summarize(device, frames) };
}

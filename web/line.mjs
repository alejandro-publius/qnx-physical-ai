import { requireRecord } from '../replay/model.mjs';

export const DEFAULT_LINE = Object.freeze({
  schema: 'qnx-hub/line-v1',
  fault: 'delay',
  parcel: 3,
  delayMs: 1800,
  spacingMs: 1000,
  policy: 'fifo',
});

// Fixed geometry and travel times, in simulated milliseconds from the scanner.
export const LINE = Object.freeze({
  manifest: 'ABABABAB',
  transport: 120,
  gate: 2000,
  diverter: 2300,
  bin: 3900,
});

function whole(value, min, max, label) {
  if (!Number.isInteger(value) || Object.is(value, -0) || value < min || value > max) {
    throw new Error(`${label} must be an integer from ${min} to ${max}.`);
  }
}

export function validateLine(input) {
  requireRecord(input, Object.keys(DEFAULT_LINE), 'conveyor scenario');
  const { schema, fault, parcel, delayMs, spacingMs, policy } = input;
  if (schema !== DEFAULT_LINE.schema) throw new Error('Unknown conveyor scenario version.');
  if (!['none', 'delay', 'outage'].includes(fault)) throw new Error('Unknown scanner fault.');
  if (!['fifo', 'tracked'].includes(policy)) throw new Error('Unknown routing policy.');
  whole(parcel, 1, LINE.manifest.length, 'Parcel number');
  whole(delayMs, 0, 4000, 'Extra delay in ms');
  whole(spacingMs, 800, 1600, 'Parcel spacing in ms');
  return { schema, fault, parcel, delayMs, spacingMs, policy };
}

// A message arriving exactly at its deadline is eligible. Simultaneous
// deliveries retain scan order. Neither playback speed nor wall time enters here.
const order = ['scan', 'receive', 'gate', 'divert', 'exit'];

export function simulateLine(input = DEFAULT_LINE) {
  const scenario = validateLine(input);
  const { fault, parcel, delayMs, spacingMs, policy } = scenario;
  const events = [];
  const parcels = Array.from(LINE.manifest, (target, index) => {
    const id = index + 1;
    const scanAt = index * spacingMs;
    const mode = id === parcel ? fault : 'none';
    const messageAt =
      mode === 'outage' ? null : scanAt + LINE.transport + (mode === 'delay' ? delayMs : 0);
    const gateAt = scanAt + LINE.gate;
    const divertAt = scanAt + LINE.diverter;
    const exitAt = scanAt + LINE.bin;
    events.push({ at: scanAt, kind: 'scan', id });
    if (messageAt !== null) events.push({ at: messageAt, kind: 'receive', id });
    events.push(
      { at: gateAt, kind: 'gate', id },
      { at: divertAt, kind: 'divert', id },
      { at: exitAt, kind: 'exit', id },
    );
    return { id, target, scanAt, messageAt, gateAt, divertAt, exitAt };
  });
  events.sort(
    (a, b) => a.at - b.at || order.indexOf(a.kind) - order.indexOf(b.kind) || a.id - b.id,
  );

  const queue = [];
  const stats = { correct: 0, wrong: 0, held: 0 };
  for (const event of events) {
    const p = parcels[event.id - 1];
    if (event.kind === 'receive') {
      event.expired = policy === 'tracked' && event.at > p.gateAt;
      if (!event.expired) queue.push(p.id);
    }
    if (event.kind === 'gate') {
      // The second sensor supplies the physical parcel ID. Only the tracked
      // controller uses it. Neither controller gets the manifest as a fallback.
      const slot = policy === 'tracked' ? queue.indexOf(p.id) : 0;
      p.source = slot < 0 ? null : (queue.splice(slot, 1)[0] ?? null);
      p.route = p.source === null ? 'H' : parcels[p.source - 1].target;
      p.outcome = p.route === 'H' ? 'held' : p.route === p.target ? 'correct' : 'wrong';
    }
    if (event.kind === 'exit') stats[p.outcome]++;
    event.queue = [...queue];
  }
  return { scenario, parcels, events, stats, duration: events.at(-1).at };
}

// Seeking is a read of the same trace, even when several events share a timestamp.
export function lineFrame(run, at) {
  whole(at, 0, run.duration, 'Time in ms');
  const latest = run.events.findLast((event) => event.at <= at);
  const events = run.events.filter((event) => event.at === latest.at);
  const bins = { A: 0, H: 0, B: 0 };
  let command = null;
  for (const parcel of run.parcels) {
    if (parcel.gateAt <= at) command = parcel;
    if (parcel.exitAt <= at) bins[parcel.route]++;
  }
  return { at, events, queue: latest.queue, command, bins };
}

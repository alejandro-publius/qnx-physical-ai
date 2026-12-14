import { crc32 } from './model.mjs';
import { CHROMOSOMES, interval } from './coordinates.mjs';

export const span = CHROMOSOMES.reduce((n, chr) => n + chr.length, 0);

// A repeated packet cannot stand in for a missing slot.
export function inspect(sim) {
  const { tiles, packets, config } = sim;
  const notes = tiles.map(({ id }) => ({
    ...interval(id),
    frames: [],
    acceptedAt: 0,
    duplicate: false,
  }));
  let lost = 0,
    lateSpan = 0,
    gaps = 0,
    rejected = 0;
  for (const [i, frame] of packets.entries()) {
    const { id, delay, value, crc } = frame;
    const info = notes[id];
    const valid = crc === crc32(`${id}:${value}:${delay}`);
    const repeated = valid && info.acceptedAt > 0;
    if (valid && !repeated) info.acceptedAt = i + 1;
    if (repeated) info.duplicate = true;
    info.frames.push({ index: i + 1, delay, valid, repeated });
  }
  const flagged = [];
  for (const t of tiles) {
    const info = notes[t.id];
    if ((t.value !== null) !== Boolean(info.acceptedAt))
      throw new Error('Packet trace disagrees with receiver.');
    if (t.value === null) lost += info.end - info.start;
    if (t.delay > config.budget) lateSpan += info.end - info.start;
    if (t.state === 'missing') gaps++;
    if (t.state === 'corrupt') rejected++;
    if (t.state !== 'ok' || t.reordered || info.duplicate) flagged.push(t.id);
  }
  return { notes, flagged, lost, lateSpan, gaps, rejected, span };
}

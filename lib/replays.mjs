import { randomUUID } from 'node:crypto';
import {
  closeSync, linkSync, lstatSync, mkdirSync, openSync, readdirSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { ROOT, readSmall } from './hub.mjs';
import { replayBundle } from './replay-export.mjs';
import { requireRecord, validateCase } from '../replay/model.mjs';
import { runReplay, verifyReplay } from '../replay/evidence.mjs';

const filename = /^replay-([0-9]{13})-[0-9]{20}-([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\.json$/;

function request(body) {
  requireRecord(body, ['scenario', 'consumer'], 'replay request');
  const { consumer } = body;
  if (!['scoreboard', 'platform'].includes(consumer)) throw new Error('Unknown replay consumer.');
  return { scenario: validateCase(body.scenario), consumer };
}

function verifyPair(pair, source) {
  requireRecord(pair, ['legacy', 'fixed'], 'replay pair');
  const legacy = verifyReplay(pair.legacy);
  const fixed = verifyReplay(pair.fixed);
  if (legacy.mode !== 'legacy' || fixed.mode !== 'fixed')
    throw new Error('Expected a legacy report and a fixed report in that order.');
  if (legacy.caseSha256 !== fixed.caseSha256 || legacy.consumer !== fixed.consumer ||
      legacy.target !== fixed.target)
    throw new Error('Both reports must use the same case, consumer and target.');
  if (source === 'preview' && legacy.target !== 'host')
    throw new Error('Local previews require host reports.');
  return { legacy, fixed };
}

export function createReplays({ data = join(ROOT, '.hub-local') } = {}) {
  let busy = false;

  function directory(create = false) {
    if (create) mkdirSync(data, { recursive: true, mode: 0o700 });
    const info = lstatSync(data, { throwIfNoEntry: false });
    if (!info && !create) return false;
    if (!info?.isDirectory()) throw new Error('Unsafe replay history directory.');
    return true;
  }

  function persist(pair, source) {
    const checked = verifyPair(pair, source);
    const now = Date.now();
    const entry = { key: randomUUID(), source, savedAt: new Date(now).toISOString(), ...checked };
    directory(true);
    // Imports can share one millisecond. Break ties by monotonic time, not the UUID.
    const tick = process.hrtime.bigint().toString().padStart(20, '0');
    const path = join(data, 'replay-' + now + '-' + tick + '-' + entry.key + '.json');
    const temp = join(data, '.replay-' + entry.key + '.tmp');
    // Only expose complete pairs. Hard linking also refuses to replace an existing record.
    const fd = openSync(temp, 'wx', 0o600);
    try {
      try {
        writeFileSync(fd, JSON.stringify(entry) + '\n');
      } finally {
        closeSync(fd);
      }
      linkSync(temp, path);
    } finally {
      unlinkSync(temp);
    }
    return entry;
  }

  async function history() {
    if (!directory()) return [];
    const records = [];
    for (const file of readdirSync(data).sort().reverse()) {
      if (records.length === 30) break;
      const match = filename.exec(file);
      if (!match) continue;
      try {
        const entry = JSON.parse(readSmall(join(data, file), 32768));
        requireRecord(entry, ['key', 'source', 'savedAt', 'legacy', 'fixed'], 'saved replay');
        const { key, source, savedAt, legacy, fixed } = entry;
        if (key !== match[2] || savedAt !== new Date(Number(match[1])).toISOString() ||
            !['preview', 'import'].includes(source)) continue;
        records.push({ key, source, savedAt, ...verifyPair({ legacy, fixed }, source) });
      } catch {
        // Leave damaged files and reports from an older runtime untouched.
      }
    }
    return records;
  }

  async function run(body) {
    if (busy) throw new Error('Another replay is already running.');
    const { scenario, consumer } = request(body);
    busy = true;
    try {
      // Only the CLI can dispatch to a remote QNX target.
      const legacy = await runReplay(scenario, consumer, 'legacy', 'host');
      const fixed = await runReplay(scenario, consumer, 'fixed', 'host');
      return persist({ legacy, fixed }, 'preview');
    } finally {
      busy = false;
    }
  }

  async function ingest(pair) {
    return persist(pair, 'import');
  }

  function bundle(body) {
    const { scenario, consumer } = request(body);
    return replayBundle(scenario, consumer);
  }

  return { run, history, ingest, bundle };
}

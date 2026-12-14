import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { lstatSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { readSmall } from './files.mjs';
import { ROOT, TARGETS } from './hub.mjs';
import { runExperiment, verifyExperiment } from '../genome/evidence.mjs';
import { genomeBundle } from '../genome/bundle.mjs';
import { simulate } from '../genome/model.mjs';

function exactBody(body, fields) {
  if (
    !body ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    Object.keys(body).length !== fields.length ||
    !fields.every((field) => Object.hasOwn(body, field))
  ) {
    throw new Error('Expected only ' + fields.join(' and ') + '.');
  }
}
export function createLab({ data = join(ROOT, '.hub-local') } = {}) {
  let busy = false;
  function ensureDirectory(create) {
    if (create) mkdirSync(data, { recursive: true, mode: 0o700 });
    try {
      if (!lstatSync(data).isDirectory()) throw new Error('Unsafe local results directory.');
      return true;
    } catch (e) {
      if (e.code === 'ENOENT' && !create) return false;
      throw e;
    }
  }
  function persist(report, source) {
    const now = Date.now();
    const entry = { key: randomUUID(), savedAt: new Date(now).toISOString(), source, report };
    ensureDirectory(true);
    writeFileSync(
      join(data, 'genome-' + now + '-' + entry.key + '.json'),
      JSON.stringify(entry) + '\n',
      { flag: 'wx', mode: 0o600 },
    );
    return entry;
  }
  async function history() {
    if (!ensureDirectory(false)) return [];
    const records = [];
    for (const file of readdirSync(data).sort().reverse()) {
      if (records.length >= 40) break;
      const parts = /^genome-([0-9]+)-([0-9a-f-]{36})\.json$/.exec(file);
      if (!parts) continue;
      try {
        const { key, source, savedAt, report } = JSON.parse(readSmall(join(data, file), 32768));
        if (
          key !== parts[2] ||
          savedAt !== new Date(Number(parts[1])).toISOString() ||
          !['preview', 'import'].includes(source) ||
          (source === 'preview' && report.target !== 'host')
        )
          continue;
        records.push({ key, source, savedAt, report: await verifyExperiment(report) });
      } catch {
        /* Skip incomplete writes and reports from a different runtime revision. */
      }
    }
    return records;
  }
  async function run(body) {
    exactBody(body, ['config']);
    if (busy) throw new Error('Another Genome Lab replay is running.');
    busy = true;
    try {
      // Remote runs require an explicit CLI or Actions dispatch.
      const result = await runExperiment(simulate(body.config).config, 'host');
      return persist(await verifyExperiment(result), 'preview');
    } finally {
      busy = false;
    }
  }
  async function ingest(body) {
    exactBody(body, ['report']);
    return persist(await verifyExperiment(body.report), 'import');
  }
  async function bundle(body) {
    exactBody(body, ['config', 'target']);
    if (!TARGETS.includes(body.target)) throw new Error('Unsupported Genome Lab target.');
    return genomeBundle(simulate(body.config).config, body.target);
  }
  return { history, run, ingest, bundle };
}

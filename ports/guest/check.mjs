// Offline only. Neither command executes anything supplied by a job.
import { createHash, randomBytes } from 'node:crypto';
import { lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { probeSources } from '../check.mjs';
import { checkReport } from '../../web/port-report.mjs';

const ids = ['control', 'sqlite', 'zlib', 'curl', 'libpng'];
const reasons = ['missing-header', 'missing-library', 'compile-failed', 'missing-dependency'];
const sha = data => createHash('sha256').update(data).digest('hex');
const save = (path, data) => writeFileSync(path, data, { flag: 'wx', mode: 0o600 });
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const ensure = (condition, message) => { if (!condition) throw Error(message); };

function sources(id) {
  const { probe, runner, digest } = probeSources(id);
  return { 'probe.c': probe, 'runner.c': runner, 'digest.txt': digest + '\n' };
}

function stage(job) {
  const info = lstatSync(job, { throwIfNoEntry: false });
  if (!info) mkdirSync(job, { mode: 0o700 });
  else ensure(info.isDirectory() && !readdirSync(job).length, 'Choose a fresh, empty job directory.');
  const src = join(job, 'src');
  mkdirSync(src, { mode: 0o700 });
  for (const id of ids) {
    mkdirSync(join(src, id), { mode: 0o700 });
    for (const [name, data] of Object.entries(sources(id))) save(join(src, id, name), data);
  }
  save(join(src, 'nonce.txt'), randomBytes(16).toString('hex') + '\n');
}

function read(root, name, limit) {
  const path = join(root, name), info = lstatSync(path, { throwIfNoEntry: false });
  ensure(info?.isFile() && info.size <= limit && realpathSync(path) === path,
    'Missing, linked or oversized ' + name);
  return readFileSync(path);
}

function parseBuild(build) {
  const lines = decoder.decode(build).split('\n');
  ensure(lines.pop() === '' && lines.length === ids.length, 'Expected one build row per probe.');
  const binaries = new Set();
  return ids.map((id, i) => {
    const [label, sourceSha256, state, binary, reason, ...extra] = lines[i].split('\t');
    ensure(!extra.length && label === id && sourceSha256 === probeSources(id).digest,
      'Wrong build row or source for ' + id);
    if (state === 'unavailable') {
      ensure(id !== 'control' && binary === '-' && reasons.includes(reason), 'Invalid unavailable row for ' + id);
      return { id, sourceSha256, binarySha256: null, status: state, reason };
    }
    ensure(state === 'built' && reason === 'ok' && /^[a-f0-9]{64}$/.test(binary) &&
      binary !== sourceSha256 && !binaries.has(binary), 'Invalid binary record for ' + id);
    binaries.add(binary);
    return { id, sourceSha256, binarySha256: binary, reason };
  });
}

// A serial console can have boot noise outside the capture. Inside it every
// line must belong to exactly one expected command, in build order.
export function inspectGuest(nonce, build, serial) {
  ensure(/^[0-9a-f]{32}$/.test(nonce), 'Invalid boot nonce.');
  ensure(build.length <= 4096 && serial.length <= 1048576, 'Oversized build or serial log.');
  const probes = parseBuild(build), reports = {};
  const lines = decoder.decode(serial).replaceAll('\r\n', '\n').split('\n');
  const marker = line => /^(?:HUB-(?:BEGIN|END|PROBE)|hub_port=|hub_end=|library=|case=)/.test(line);
  let index = lines.findIndex(marker);
  ensure(index >= 0 && lines[index++] === 'HUB-BEGIN ' + nonce, 'Missing or incorrect boot start.');
  let release, machine;
  for (const probe of probes) {
    if (probe.status === 'unavailable') continue;
    const { id, sourceSha256 } = probe;
    ensure(lines[index++] === 'HUB-PROBE ' + id + ' BEGIN', 'Missing or out-of-order probe ' + id);
    const start = index;
    while (index < lines.length && !lines[index].startsWith('HUB-')) index++;
    ensure(lines[index] === 'HUB-PROBE ' + id + ' END 0', 'Failed or incomplete probe ' + id);
    const text = lines.slice(start, index++).join('\n') + '\n';
    ensure(!text.includes('\r'), 'Malformed line ending for ' + id);
    const result = checkReport(id, sourceSha256, text, 'qnx-x86_64');
    release ??= result.release;
    machine ??= result.machine;
    ensure(result.release === release && result.machine === machine, 'Guest identity changed for ' + id);
    Object.assign(probe, { status: 'verified', version: result.version, cases: result.rows.length, reportSha256: sha(text) });
    reports[id + '.txt'] = text;
  }
  ensure(lines[index++] === 'HUB-END ' + nonce && index < lines.length && !lines.slice(index).some(marker),
    'Missing, mismatched or duplicate boot records.');
  const status = probes.every(p => p.status === 'verified') ? 'verified' : 'partial';
  const summary = { status, target: 'qnx-x86_64', release, machine, buildSha256: sha(build), serialSha256: sha(serial), probes };
  return { summary, files: { ...reports, 'summary.json': JSON.stringify(summary, null, 2) + '\n' } };
}

// Only create the output directory once. All future runs must reproduce the
// same complete set, including the hashes of the original build and serial.
export function saveOrCheck(job, files) {
  ensure(Object.keys(files).every(name => /^[a-z]+\.(?:txt|json)$/.test(name)), 'Invalid result name.');
  const dir = join(job, 'results'), info = lstatSync(dir, { throwIfNoEntry: false });
  if (!info) {
    mkdirSync(dir, { mode: 0o700 });
    for (const [name, data] of Object.entries(files)) save(join(dir, name), data);
    return;
  }
  ensure(info.isDirectory() && readdirSync(dir).length === Object.keys(files).length,
    'Saved result set differs from this run.');
  for (const [name, data] of Object.entries(files)) {
    const bytes = Buffer.from(data);
    ensure(read(dir, name, bytes.length).equals(bytes), 'Saved result differs for ' + name);
  }
}

function verify(job) {
  ensure(lstatSync(job).isDirectory(), 'Choose a job directory.');
  const root = realpathSync(job);
  for (const id of ids) {
    for (const [name, data] of Object.entries(sources(id))) {
      const path = join('src', id, name), bytes = Buffer.from(data);
      ensure(read(root, path, bytes.length).equals(bytes), 'Staged source differs at ' + path);
    }
  }
  const nonce = decoder.decode(read(root, 'src/nonce.txt', 33));
  ensure(nonce.endsWith('\n'), 'Incomplete nonce.');
  const { summary, files } = inspectGuest(nonce.slice(0, -1),
    read(root, 'build.tsv', 4096), read(root, 'serial.log', 1048576));
  saveOrCheck(root, files);
  const [control, ...libraries] = summary.probes;
  console.log('QNX', summary.release, summary.machine, '· x86_64 · control', control.status);
  for (const p of libraries) console.log(p.id, p.status, p.version ? p.version + ' · ' + p.cases + ' cases' : p.reason);
  console.log(summary.status, '·', libraries.filter(p => p.status === 'verified').length + '/4 libraries · results/summary.json');
  if (summary.status !== 'verified') process.exitCode = 2;
}

function main([action, folder, ...extra]) {
  ensure(folder && !extra.length && ['stage', 'verify'].includes(action), 'Usage: node ports/guest/check.mjs stage|verify JOB');
  if (action === 'verify') return verify(resolve(folder));
  stage(resolve(folder));
  console.log('Staged the control and four library probes. No target run yet.');
}

if (import.meta.main ?? (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url))) {
  try { main(process.argv.slice(2)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}

// Browser counterpart of lib/target-check.mjs. Only the local build supplies
// recipes and source identities. Never use a path from a manifest to open a file.
import { verifyReport } from '../lib/evidence.mjs';
import { evaluate, observations, requireRecord, validateCase } from '../replay/model.mjs';

const portable = [
  'posix-baseline@1.0.0', 'clock-check@1.1.0', 'lock-path@1.0.0',
  'pipe-check@1.0.0', 'shared-memory@1.0.0',
];
const native = [
  'mailbox-pair@1.0.0', 'message-reply@1.0.0', 'pulse-delivery@1.0.0', 'board-bringup@1.0.0',
];
const processors = { x86_64: ['x86_64', 'amd64'], aarch64le: ['aarch64le', 'aarch64', 'arm64'] };
const reasons = {
  environment: 'Source QNX SDP 8 and set QNXHUB_SSH to a trusted SSH alias or user@host.',
  compiler: 'Check qcc, the SDP 8 license, selected compiler variant and temporary directory.',
  ssh: 'Check OpenSSH, key, fingerprint, alias and noninteractive shell startup.',
  utilities: 'Check for mktemp, cat, wc, chmod, rm and dd on the guest.',
  temporary: 'Check write and search permissions on the guest /tmp directory.',
  identity: 'Check the operating system, numeric release and processor against the requested target.',
};
export const legacyControl = Object.freeze([7, 8, 10, 12, 9, 13, 13, 14]);

export function resultPlan(target) {
  if (!['host', 'x86_64', 'aarch64le'].includes(target)) throw Error('Unknown campaign target.');
  const refs = target === 'host' ? portable : [...portable, ...native];
  return [
    ...refs.map(ref => ({ ref, file: ref.split('@')[0] + '.json' })),
    ...['scoreboard', 'platform'].map(consumer => ({ consumer, file: consumer + '-pair.json' })),
  ];
}

const names = new Set(['manifest.json', ...resultPlan('x86_64').map(job => job.file)]);
const encoder = new TextEncoder();
const fileLimit = 64 * 1024;
const totalLimit = 256 * 1024;

function checkSizes(files) {
  let total = 0;
  const seen = new Set();
  for (const { name, size } of files) {
    if (!names.has(name)) throw Error('Unexpected file. Choose only the original campaign files.');
    if (seen.has(name)) throw Error('Duplicate file ' + name + '. Select one run at a time.');
    if (!Number.isSafeInteger(size) || !size || size < 0 || size > fileLimit)
      throw Error(name + ' must be a nonempty file up to 64 KiB.');
    seen.add(name);
    total += size;
  }
  if (!seen.has('manifest.json')) throw Error('Include manifest.json with the saved reports.');
  if (total > totalLimit) throw Error('Choose a run of at most 256 KiB.');
}

// Preflight the entire selection before reading the first byte. Keep the BOM
// visible so it cannot disappear between hashing and parsing.
export async function readResultFiles(selection) {
  if (!selection?.length || selection.length > names.size)
    throw Error('Select one run with 1 to 12 files.');
  const files = Array.from(selection);
  checkSizes(files);
  const roots = new Set();
  for (const { name, webkitRelativePath: path } of files) {
    const [root, leaf, ...more] = path ? path.split('/') : ['', name];
    if (leaf !== name || more.length || root === '..' || root === '.')
      throw Error('Choose the run folder directly, without nested folders.');
    roots.add(root);
  }
  if (roots.size > 1) throw Error('Choose one run folder at a time.');
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  const result = Object.create(null);
  for (const file of files) {
    const bytes = await file.arrayBuffer();
    if (bytes.byteLength !== file.size) throw Error('File size changed while reading ' + file.name);
    try {
      result[file.name] = decoder.decode(bytes);
    } catch {
      throw Error('Expected UTF-8 in ' + file.name);
    }
  }
  return result;
}

async function hash(text) {
  if (!globalThis.crypto?.subtle) throw Error('SHA-256 requires a secure browser context or localhost.');
  const bytes = await crypto.subtle.digest('SHA-256', encoder.encode(text));
  return Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2, '0')).join('');
}

function parse(raw, file) {
  try {
    return JSON.parse(raw);
  } catch {
    throw Error('Invalid JSON in ' + file);
  }
}

function checkPreflight(target, info) {
  if (info?.status === 'incomplete') {
    requireRecord(info, ['status', 'reason', 'detail'], 'preflight failure');
    if (typeof info.reason === 'string' && Object.hasOwn(reasons, info.reason) &&
        (target !== 'host' || info.reason === 'identity') && info.detail === reasons[info.reason]) return;
  } else {
    requireRecord(info, ['status', 'system', 'release', 'processor'], 'preflight');
    const { status, system, release, processor } = info;
    if (status === 'pass' && typeof release === 'string' && typeof processor === 'string') {
      if (target === 'host') {
        if (['Linux', 'Darwin'].includes(system) && /^[A-Za-z0-9_.+-]{1,256}$/.test(release) &&
            /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(processor)) return;
      } else if (system === 'QNX' && /^8(?:\.\d+)+$/.test(release) && processors[target].includes(processor)) return;
    }
  }
  throw Error('Invalid preflight or target mismatch.');
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const format = data => JSON.stringify(data, null, 2) + '\n';

async function inspectPair(data, consumer, target, pins) {
  requireRecord(data, ['legacy', 'fixed'], 'replay pair');
  const scenario = validateCase(pins.scenario);
  const caseSha256 = await hash(JSON.stringify(scenario));
  const hashes = {};
  for (const name of ['model.mjs', 'run.sh', 'transport.h', consumer + '.c']) {
    hashes[name] = pins.hashes[name];
    if (!/^[a-f0-9]{64}$/.test(hashes[name])) throw Error('Missing replay source digest.');
  }
  for (const mode of ['legacy', 'fixed']) {
    const entry = data[mode];
    requireRecord(entry, ['scenario', 'consumer', 'mode', 'target', 'caseSha256', 'runtimeSha256',
      'passed', 'firstMismatch', 'expected', 'actual'], 'replay report');
    if (entry.target !== target || entry.consumer !== consumer || entry.mode !== mode ||
        !same(validateCase(entry.scenario), scenario)) throw Error('Unexpected replay case, slot or target.');
    const runtime = await hash(JSON.stringify({ consumer, mode, target, hashes }));
    if (entry.caseSha256 !== caseSha256 || entry.runtimeSha256 !== runtime)
      throw Error('Replay case or runtime digest mismatch.');
    const result = evaluate(scenario, entry.actual);
    if (entry.passed !== result.passed || entry.firstMismatch !== result.firstMismatch ||
        !same(observations(entry.expected, scenario.events.length), result.expected))
      throw Error('Incorrect ' + mode + ' replay verdict or expected values.');
  }
  const reproduced = same(data.legacy.actual, legacyControl) && data.legacy.firstMismatch === 5;
  return { status: reproduced && data.fixed.passed ? 'pass' : 'fail',
    reproduced, fixedFirstMismatch: data.fixed.firstMismatch };
}

function inspectProbes(data, ref, target, info, pins) {
  const report = verifyReport(data, pins.recipes[ref], target, pins.bundles[target][ref]);
  if (report.system !== info.system || report.arch !== (target === 'host' ? info.processor : target))
    throw Error('Report differs from preflight.');
  return { status: report.passed ? 'pass' : 'fail',
    failedProbes: report.results.filter(row => !row.passed).map(row => row.id) };
}

// Reconstruct the complete canonical manifest, including the unfinished suffix.
// Compare bytes only after validating the shape to bound pretty-print expansion.
export async function inspectResults(files, pins, { sha256, expect } = {}) {
  checkSizes(Object.entries(files).map(([name, raw]) => ({
    name, size: typeof raw === 'string' && raw.length <= fileLimit ? encoder.encode(raw).length : 0,
  })));
  const raw = files['manifest.json'];
  const manifestSha256 = await hash(raw);
  if (sha256 !== undefined && (typeof sha256 !== 'string' || !/^[a-fA-F0-9]{64}$/.test(sha256)))
    throw Error('Use 64 hexadecimal characters for the manifest SHA-256.');
  if (sha256 !== undefined && sha256.toLowerCase() !== manifestSha256)
    throw Error('Manifest SHA-256 differs from the required digest.');
  const manifest = parse(raw, 'manifest.json');
  requireRecord(manifest, ['schema', 'target', 'scope', 'status', 'preflight', 'checks'], 'manifest');
  const { target, preflight } = manifest;
  if (expect !== undefined && expect !== target) throw Error('The recorded target differs from the required target.');
  const jobs = resultPlan(target);
  checkPreflight(target, preflight);
  if (!Array.isArray(manifest.checks) || manifest.checks.length !== jobs.length)
    throw Error('The manifest must list every planned check in order.');
  const extra = new Set(Object.keys(files));
  extra.delete('manifest.json');
  let stopped = preflight.status !== 'pass';
  const reports = {};
  const checks = [];
  for (const [index, job] of jobs.entries()) {
    const { file, ref, consumer } = job;
    const claim = manifest.checks[index];
    if (claim?.file !== file) throw Error('Expected ' + file + ' at check ' + (index + 1) + '.');
    if (!extra.delete(file)) {
      if (Object.hasOwn(claim, 'sha256')) throw Error('Missing report ' + file);
      checks.push({ ...job, status: stopped ? 'skipped' : 'incomplete' });
      stopped = true;
      continue;
    }
    if (stopped) throw Error('Unexpected ' + file + ' after an incomplete check.');
    const text = files[file];
    const digest = await hash(text);
    if (digest !== claim.sha256) throw Error('SHA-256 mismatch for ' + file);
    const data = parse(text, file);
    try {
      const verdict = ref ? inspectProbes(data, ref, target, preflight, pins)
        : await inspectPair(data, consumer, target, pins);
      if (text !== format(data)) throw Error('Restore the original JSON formatting.');
      reports[file] = data;
      checks.push({ ...job, ...verdict, sha256: digest });
    } catch (error) {
      throw Error(file + ' · ' + error.message);
    }
  }
  if (extra.size) throw Error('Unexpected report for this target.');
  const status = stopped ? 'incomplete' : checks.some(job => job.status === 'fail') ? 'fail' : 'pass';
  const scope = target === 'host' ? 'Host C only. No QNX execution.' :
    'QNX target reported by runner. Runner and observations unauthenticated.';
  const summary = { schema: 'qnx-hub/target-check-v1', target, scope, status, preflight, checks };
  if (raw !== format(summary)) throw Error('Manifest differs from the campaign plan or recomputed verdicts.');
  return { summary, reports, manifestSha256, pinned: sha256 !== undefined,
    sourceSha256: await hash(JSON.stringify(pins)) };
}

// Compare like-for-like outcomes only. A budget miss affects the individual
// campaign verdict, never this comparison of correctness and displayed values.
export function compareResults(reference, current) {
  if (!reference.sourceSha256 || reference.sourceSha256 !== current.sourceSha256)
    throw Error('Choose runs inspected against the same Hub sources.');
  const shared = [], unpaired = [], changes = [];
  const files = new Set([...Object.keys(reference.reports), ...Object.keys(current.reports)]);
  for (const file of files) {
    const before = reference.reports[file], after = current.reports[file];
    if (!before || !after) {
      unpaired.push(file);
      continue;
    }
    shared.push(file);
    if (after.results) {
      for (const [i, row] of after.results.entries()) {
        const prior = before.results[i];
        if (row.status !== prior.status)
          changes.push({ file, probe: row.id, before: prior.status, after: row.status });
      }
    } else {
      for (const mode of ['legacy', 'fixed']) {
        for (const [index, value] of after[mode].actual.entries()) {
          const previous = before[mode].actual[index];
          if (previous !== value)
            changes.push({ file, mode, event: index + 1, before: previous, after: value });
        }
      }
    }
  }
  return { shared, unpaired, changes };
}

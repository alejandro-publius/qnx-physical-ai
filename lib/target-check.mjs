// Capture and audit the same fixed collection. Imported files are data only.
// The audit never runs a compiler, starts SSH or follows paths from a manifest.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  lstatSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync,
} from 'node:fs';
import { machine, release, tmpdir, type } from 'node:os';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { compileBundle } from './engine.mjs';
import { verifyReport } from './evidence.mjs';
import { assertTarget, measure, readText } from './installed-run.mjs';
import { listVersions } from './registry.mjs';
import { readJSON, runReplay, verifyReplay } from '../replay/evidence.mjs';
import { requireRecord, validateCase } from '../replay/model.mjs';

const portable = [
  'posix-baseline@1.0.0', 'clock-check@1.1.0', 'lock-path@1.0.0',
  'pipe-check@1.0.0', 'shared-memory@1.0.0',
];
const native = [
  'mailbox-pair@1.0.0', 'message-reply@1.0.0', 'pulse-delivery@1.0.0', 'board-bringup@1.0.0',
];
const processors = { x86_64: ['x86_64', 'amd64'], aarch64le: ['aarch64le', 'aarch64', 'arm64'] };
const format = data => JSON.stringify(data, null, 2) + '\n';
const sha = text => createHash('sha256').update(text).digest('hex');
const write = (dir, name, data) => writeFileSync(join(dir, name), format(data), { flag: 'wx', mode: 0o600 });
const scenario = validateCase(readJSON(new URL('../replay/late-score.json', import.meta.url)));

function plan(target) {
  assertTarget(target);
  const refs = target === 'host' ? portable : [...portable, ...native];
  return [
    ...refs.map(ref => ({ ref, file: ref.split('@')[0] + '.json' })),
    ...['scoreboard', 'platform'].map(consumer => ({ consumer, file: consumer + '-pair.json' })),
  ];
}

async function bundle(ref, target) {
  const [id, version] = ref.split('@');
  const recipe = listVersions(id).find(item => item.version === version);
  if (!recipe) throw new Error('Missing pinned recipe ' + ref);
  return { recipe, ...await compileBundle(recipe, target) };
}

function checkTarget(target, { system, release: version, processor }) {
  if (target === 'host') {
    return ['Linux', 'Darwin'].includes(system) && typeof version === 'string' &&
      /^[A-Za-z0-9_.+-]{1,256}$/.test(version) && typeof processor === 'string' &&
      /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(processor);
  }
  return system === 'QNX' && typeof version === 'string' && /^8(?:\.\d+)+$/.test(version) &&
    processors[target].includes(processor);
}

// Keep the same strict transport options as both launchers. No binary is sent
// until the selected compiler and the target have passed these checks.
const remote = `set -eu
uname -s
uname -r
uname -p
for tool in mktemp cat wc chmod rm dd; do
  command -v "$tool" >/dev/null || exit 42
done
test -w /tmp && test -x /tmp || exit 43`;
const limits = { timeout: 30_000, killSignal: 'SIGKILL', maxBuffer: 65536,
  encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] };
const reasons = {
  environment: 'Source QNX SDP 8 and set QNXHUB_SSH to a trusted SSH alias or user@host.',
  compiler: 'Check qcc, the SDP 8 license, selected compiler variant and temporary directory.',
  ssh: 'Check OpenSSH, key, fingerprint, alias and noninteractive shell startup.',
  utilities: 'Check for mktemp, cat, wc, chmod, rm and dd on the guest.',
  temporary: 'Check write and search permissions on the guest /tmp directory.',
  identity: 'Check the operating system, numeric release and processor against the requested target.',
};

function checkCompiler(target) {
  const dir = mkdtempSync(join(tmpdir(), 'hub-qcc-'));
  try {
    writeFileSync(join(dir, 'check.c'), `#if !defined(__QNX__) || __QNX__ < 800 || __QNX__ >= 900
#error Expected the QNX SDP 8 compiler
#endif
_Static_assert(sizeof(void *) == 8, "Expected a 64-bit target");
int main(void) { return 0; }
`, { flag: 'wx', mode: 0o600 });
    execFileSync('qcc', ['-Vgcc_nto' + target, '-std=c11', 'check.c', '-o', 'check'], { ...limits, cwd: dir });
    const output = lstatSync(join(dir, 'check'));
    return output.isFile() && output.size > 0;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function preflight(target) {
  const incomplete = reason => ({ status: 'incomplete', reason, detail: reasons[reason] });
  let identity;
  if (target === 'host') {
    identity = { system: type(), release: release(), processor: machine() };
  } else {
    const { QNXHUB_SSH: alias, QNX_HOST, QNX_TARGET } = process.env;
    if (!QNX_HOST?.trim() || !QNX_TARGET?.trim() ||
        !/^(\w[\w.-]*@)?\w[\w.-]*$/.test(alias ?? '')) return incomplete('environment');
    try {
      if (!checkCompiler(target)) return incomplete('compiler');
    } catch { return incomplete('compiler'); }
    try {
      const response = execFileSync('ssh', [
        '-T', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes',
        '-o', 'ForwardAgent=no', '-o', 'ForwardX11=no', '-o', 'ClearAllForwardings=yes',
        '-o', 'ConnectTimeout=10', '-o', 'ServerAliveInterval=10', '-o', 'ServerAliveCountMax=3',
        '--', alias, remote,
      ], limits);
      const [system, version, processor, end, ...extra] = response.split('\n');
      if (end !== '' || extra.length) return incomplete('ssh');
      identity = { system, release: version, processor };
    } catch (error) {
      return incomplete(error.status === 42 ? 'utilities' : error.status === 43 ? 'temporary' : 'ssh');
    }
  }
  if (!checkTarget(target, identity)) return incomplete('identity');
  return { status: 'pass', ...identity };
}

function validatePreflight(target, info) {
  if (info?.status === 'incomplete') {
    requireRecord(info, ['status', 'reason', 'detail'], 'preflight failure');
    if ((target !== 'host' || info.reason === 'identity') &&
        typeof info.reason === 'string' && Object.hasOwn(reasons, info.reason) &&
        info.detail === reasons[info.reason]) return;
  } else {
    requireRecord(info, ['status', 'system', 'release', 'processor'], 'preflight');
    if (info.status === 'pass' && checkTarget(target, info)) return;
  }
  throw new Error('Invalid preflight or target mismatch.');
}

async function capture({ ref, consumer }, target) {
  if (ref) {
    const { files, digest } = await bundle(ref, target);
    return measure(files, digest);
  }
  return {
    legacy: await runReplay(scenario, consumer, 'legacy', target),
    fixed: await runReplay(scenario, consumer, 'fixed', target),
  };
}

async function inspect({ ref, consumer }, target, info, data) {
  if (ref) {
    const { recipe, digest } = await bundle(ref, target);
    const report = verifyReport(data, recipe, target, digest);
    if (report.system !== info.system || report.arch !== (target === 'host' ? info.processor : target)) {
      throw new Error('Report differs from preflight.');
    }
    return { status: report.passed ? 'pass' : 'fail', failedProbes: report.results.filter(row => !row.passed).map(row => row.id) };
  }
  requireRecord(data, ['legacy', 'fixed'], 'replay pair');
  for (const mode of ['legacy', 'fixed']) {
    const report = verifyReplay(data[mode]);
    if (report.target !== target || report.consumer !== consumer || report.mode !== mode ||
        !isDeepStrictEqual(report.scenario, scenario)) throw new Error('Unexpected replay case, slot or target.');
  }
  // A legacy run is the negative control. Require the exact failure and
  // recovery, including correct values for every other event.
  const expectedLegacy = [7, 8, 10, 12, 9, 13, 13, 14];
  const reproduced = isDeepStrictEqual(data.legacy.actual, expectedLegacy) && data.legacy.firstMismatch === 5;
  return { status: reproduced && data.fixed.passed ? 'pass' : 'fail',
    reproduced, fixedFirstMismatch: data.fixed.firstMismatch };
}

// Only a contiguous prefix can exist after an execution error. A measured
// failure is a complete report and never prevents the remaining checks.
async function summarize(dir, target, info, auditing) {
  const jobs = plan(target);
  validatePreflight(target, info);
  const names = new Set(readdirSync(dir));
  if (auditing) names.delete('manifest.json');
  let stopped = info.status !== 'pass';
  const checks = [];
  for (const job of jobs) {
    const file = job.file;
    if (!names.delete(file)) {
      checks.push({ ...job, status: stopped ? 'skipped' : 'incomplete' });
      stopped = true;
      continue;
    }
    if (stopped) throw new Error('Unexpected report after an incomplete check.');
    const raw = readText(join(dir, file));
    const data = JSON.parse(raw);
    if (raw !== format(data)) throw new Error('Noncanonical JSON in ' + file);
    const verdict = await inspect(job, target, info, data);
    checks.push({ ...job, ...verdict, sha256: sha(raw) });
  }
  if (names.size) throw new Error('Unexpected files in the evidence directory.');
  const status = stopped ? 'incomplete' : checks.some(check => check.status === 'fail') ? 'fail' : 'pass';
  const scope = target === 'host' ? 'Host C only. No QNX execution.' :
    'QNX target reported by runner. Runner and observations unauthenticated.';
  return { schema: 'qnx-hub/target-check-v1', target, scope, status, preflight: info, checks };
}

export async function runTargetCheck(dir, target = 'host') {
  const jobs = plan(target);
  mkdirSync(dir, { mode: 0o700 });
  const info = preflight(target);
  if (info.status === 'pass') {
    for (const job of jobs) {
      let report;
      try {
        report = await capture(job, target);
        await inspect(job, target, info, report);
      } catch {
        // Keep compiler diagnostics, SSH aliases and environment paths out of evidence.
        break;
      }
      write(dir, job.file, report);
    }
  }
  const manifest = await summarize(dir, target, info, false);
  write(dir, 'manifest.json', manifest);
  return { ...manifest, manifestSha256: sha(format(manifest)) };
}

export async function verifyTargetCheck(dir, { expect, sha256 } = {}) {
  if (!lstatSync(dir).isDirectory()) throw new Error('Expected an evidence directory without symlinks.');
  const raw = readText(join(dir, 'manifest.json'));
  const manifestSha256 = sha(raw);
  if (sha256 !== undefined && manifestSha256 !== sha256) throw new Error('Manifest SHA-256 mismatch.');
  const { target, preflight: info } = JSON.parse(raw);
  if (expect !== undefined && target !== expect) throw new Error('Unexpected campaign target.');
  const manifest = await summarize(dir, target, info, true);
  if (raw !== format(manifest)) throw new Error('Manifest differs from the saved reports or campaign plan.');
  return { ...manifest, manifestSha256 };
}

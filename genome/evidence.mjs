// Synthetic counters only. Replay checks consistency with this checkout.
// The timestamp, transport and measured latencies are not attested.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  closeSync, constants, fstatSync, mkdtempSync, openSync, readFileSync,
  rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { simulate, encodePackets } from './model.mjs';

const SCHEMA = 'qnx-hub/genome-v1';
const COUNTERS = ['count', 'accepted', 'missing', 'corrupt', 'duplicates', 'late', 'reordered'];
const TIMING = ['p50Ns', 'p99Ns', 'maxNs'];
const REPORT = ['schema', 'config', 'createdAt', 'target', 'transport', 'streamSha256',
  'runtimeSha256', 'summary', 'timing', 'complete', 'onTime', 'passed'];
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

function fields(object, names, label) {
  if (!object || typeof object !== 'object' ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(object)) ||
      Reflect.ownKeys(object).length !== names.length || !names.every(key => {
        const field = Object.getOwnPropertyDescriptor(object, key);
        return field?.enumerable && Object.hasOwn(field, 'value');
      })) {
    throw new Error(`Invalid ${label} fields.`);
  }
}

function readBounded(path, limit) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || !stat.size || stat.size > limit) {
      throw new Error(`Expected a nonempty regular file of at most ${limit} bytes.`);
    }
    return readFileSync(fd);
  } finally {
    closeSync(fd);
  }
}

const source = name => readBounded(new URL(name, import.meta.url), 256 * 1024);
const modelHash = sha256(source('model.mjs'));

function prepare(options, target) {
  if (!['host', 'x86_64', 'aarch64le'].includes(target)) {
    throw new Error('Target must be host, x86_64 or aarch64le.');
  }
  const sim = simulate(options);
  const { config, summary } = sim;
  const stream = Buffer.from(encodePackets(sim));
  if (stream.length > 32 * 1024) throw new Error('Synthetic stream exceeds 32 KiB.');

  // The model is imported once. Never label its output with a newer file's hash.
  if (sha256(source('model.mjs')) !== modelHash) {
    throw new Error('Model changed. Restart the process to load the new version.');
  }
  const script = source('run.sh');
  const relay = source('relay.c');
  const hashes = { 'model.mjs': modelHash, 'run.sh': sha256(script), 'relay.c': sha256(relay) };
  const runtimeSha256 = sha256(JSON.stringify({ schema: SCHEMA, target, config, hashes }));
  const transport = target === 'host' ? 'posix-pipe' : 'qnx-msg';
  const complete = summary.missing === 0;
  const onTime = summary.late === 0;
  const expected = {
    schema: SCHEMA, config, target, transport, streamSha256: sha256(stream), runtimeSha256,
    summary, complete, onTime, passed: complete && onTime,
  };
  return { expected, stream, script, relay };
}

function checkCounters(actual, expected) {
  for (const key of COUNTERS) {
    if (!Object.is(actual[key], expected[key])) {
      throw new Error(`Counter ${key} disagrees with the synthetic model.`);
    }
  }
}

function timing({ p50Ns, p99Ns, maxNs }) {
  if (![p50Ns, p99Ns, maxNs].every(Number.isSafeInteger) ||
      p50Ns < 0 || p50Ns > p99Ns || p99Ns > maxNs) {
    throw new Error('Expected ordered, nonnegative integer relay timings in nanoseconds.');
  }
  return { p50Ns, p99Ns, maxNs };
}

function runRelay(cwd, target, stream) {
  return new Promise((resolve, reject) => {
    const child = spawn('/bin/bash', ['run.sh', target], {
      cwd, shell: false, detached: true, stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, TMPDIR: cwd, ENV: '', BASH_ENV: '' },
    });
    let failure, inputError;
    function stop(error) {
      if (failure) return;
      failure = error;
      // Include the compiler or SSH client in the timeout.
      if (child.pid) {
        try { process.kill(-child.pid, 'SIGKILL'); }
        catch (cause) {
          // Some sandboxes allow signalling the child but deny group signals.
          if (cause.code !== 'ESRCH') child.kill('SIGKILL');
        }
      }
      for (const pipe of child.stdio) pipe?.destroy();
    }
    const timer = setTimeout(() => stop(new Error('Relay timed out.')), target === 'host' ? 60_000 : 240_000);
    function collect(reader, limit) {
      const chunks = [];
      let size = 0;
      reader.on('error', stop);
      reader.on('data', chunk => {
        if (failure) return;
        size += chunk.length;
        if (size > limit) stop(new Error('Relay output exceeded its limit.'));
        else chunks.push(chunk);
      });
      return () => Buffer.concat(chunks).toString('utf8');
    }
    const stdout = collect(child.stdout, 4096);
    const stderr = collect(child.stderr, 64 * 1024);
    child.on('error', stop);
    child.stdin.on('error', error => { inputError = error; });
    child.on('close', code => {
      clearTimeout(timer);
      if (failure) reject(failure);
      else if (code !== 0) reject(new Error(stderr().trim().slice(0, 2048) || 'Relay failed.'));
      else if (inputError) reject(inputError);
      else resolve(stdout());
    });
    child.stdin.end(stream);
  });
}

export async function runExperiment(config = {}, target = 'host') {
  const { expected, stream, script, relay } = prepare(config, target);
  const cwd = mkdtempSync(join(tmpdir(), 'qnx-relay-'));
  try {
    // Execute the exact bytes hashed above, independent of subsequent edits.
    writeFileSync(join(cwd, 'run.sh'), script, { flag: 'wx', mode: 0o600 });
    writeFileSync(join(cwd, 'relay.c'), relay, { flag: 'wx', mode: 0o600 });
    const raw = JSON.parse(await runRelay(cwd, target, stream));
    fields(raw, ['transport', ...COUNTERS, ...TIMING], 'relay output');
    if (raw.transport !== expected.transport) throw new Error('Unexpected relay transport for this target.');
    checkCounters(raw, expected.summary);
    return { ...expected, createdAt: new Date().toISOString(), timing: timing(raw) };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

export function verifyExperiment(report) {
  fields(report, REPORT, 'report');
  fields(report.config, ['scenario', 'seed', 'budget', 'repair'], 'config');
  fields(report.summary, COUNTERS, 'summary');
  fields(report.timing, TIMING, 'timing');
  timing(report.timing);
  const { createdAt } = report;
  if (typeof createdAt !== 'string' || createdAt.length !== 24 ||
      !Number.isFinite(Date.parse(createdAt)) || new Date(createdAt).toISOString() !== createdAt) {
    throw new Error('Invalid report timestamp.');
  }
  const { expected } = prepare(report.config, report.target);
  checkCounters(report.summary, expected.summary);
  for (const key of ['schema', 'transport', 'streamSha256', 'runtimeSha256', 'complete', 'onTime', 'passed']) {
    if (report[key] !== expected[key]) throw new Error(`Report ${key} mismatch.`);
  }
  return report;
}

export function verifyExperimentFile(path) {
  return verifyExperiment(JSON.parse(readBounded(path, 16 * 1024).toString('utf8')));
}

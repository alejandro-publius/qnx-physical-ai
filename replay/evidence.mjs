// Verification checks source identity and consistency. It cannot authenticate
// an external runner or establish that the observations came from that runner.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  closeSync, constants, fstatSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encodeCase, evaluate, observations, requireRecord, validateCase } from './model.mjs';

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

export function readJSON(path) {
  const bytes = readBounded(path, 64 * 1024);
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
}

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const source = name => readBounded(new URL(name, import.meta.url), 256 * 1024);
const modelHash = sha256(source('model.mjs'));

function prepare(input, consumer, mode, target) {
  const scenario = validateCase(input);
  if (!['scoreboard', 'platform'].includes(consumer)) throw new Error('Choose scoreboard or platform.');
  if (!['legacy', 'fixed'].includes(mode)) throw new Error('Choose legacy or fixed.');
  if (!['host', 'x86_64', 'aarch64le'].includes(target)) throw new Error('Choose host, x86_64 or aarch64le.');
  if (modelHash !== sha256(source('model.mjs'))) throw new Error('Replay model changed. Restart the process.');

  const files = {};
  const hashes = { 'model.mjs': modelHash };
  for (const name of ['run.sh', 'transport.h', consumer + '.c']) {
    files[name] = source(name);
    hashes[name] = sha256(files[name]);
  }
  const caseSha256 = sha256(JSON.stringify(scenario));
  const runtimeSha256 = sha256(JSON.stringify({ consumer, mode, target, hashes }));
  return { files, identity: { scenario, consumer, mode, target, caseSha256, runtimeSha256 } };
}

function execute(cwd, { scenario, consumer, mode, target }) {
  return new Promise((resolve, reject) => {
    const child = spawn('/bin/bash', ['run.sh', target, consumer, mode], {
      cwd, detached: true, stdio: 'pipe',
      env: { ...process.env, TMPDIR: cwd, ENV: '', BASH_ENV: '' },
    });
    let failure;
    function stop(error) {
      if (failure) return;
      failure = error;
      if (child.pid) {
        // End the compiler or SSH client as well as the shell.
        try { process.kill(-child.pid, 'SIGKILL'); }
        catch (cause) { if (cause.code !== 'ESRCH') child.kill('SIGKILL'); }
      }
      for (const stream of child.stdio) stream?.destroy();
    }
    const timeout = setTimeout(() => stop(new Error('Replay timed out.')), target === 'host' ? 60_000 : 240_000);
    function collect(stream, limit) {
      const chunks = [];
      let size = 0;
      stream.on('error', stop);
      stream.on('data', bytes => {
        if (failure) return;
        size += bytes.length;
        if (size > limit) stop(new Error('Replay output exceeded its limit.'));
        else chunks.push(bytes);
      });
      return () => Buffer.concat(chunks).toString('utf8');
    }
    const stdout = collect(child.stdout, 64 * 3);
    const stderr = collect(child.stderr, 64 * 1024);
    child.on('error', stop);
    child.stdin.on('error', stop);
    child.on('close', code => {
      clearTimeout(timeout);
      if (failure) return reject(failure);
      if (code !== 0) return reject(new Error(stderr().trim().slice(0, 2048) || 'Replay failed.'));
      const lines = stdout().split('\n');
      if (lines.pop() !== '' || lines.length !== scenario.events.length ||
          !lines.every(line => /^(?:0|[1-9][0-9]?)$/.test(line))) {
        return reject(new Error('Expected one decimal value per event on a separate line.'));
      }
      resolve(lines.map(Number));
    });
    child.stdin.end(encodeCase(scenario));
  });
}

export async function runReplay(input, consumer = 'scoreboard', mode = 'fixed', target = 'host') {
  const { files, identity } = prepare(input, consumer, mode, target);
  const cwd = mkdtempSync(join(tmpdir(), 'hub-replay-'));
  try {
    // Compile the same bytes we hashed, independent of later edits.
    for (const [name, bytes] of Object.entries(files)) {
      writeFileSync(join(cwd, name), bytes, { flag: 'wx', mode: 0o600 });
    }
    const actual = await execute(cwd, identity);
    return { ...identity, ...evaluate(identity.scenario, actual) };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

export function verifyReplay(report) {
  requireRecord(report, [
    'scenario', 'consumer', 'mode', 'target', 'caseSha256', 'runtimeSha256',
    'passed', 'firstMismatch', 'expected', 'actual',
  ], 'replay report');
  const { identity } = prepare(report.scenario, report.consumer, report.mode, report.target);
  const verified = { ...identity, ...evaluate(identity.scenario, report.actual) };
  const expected = observations(report.expected, verified.expected.length);
  for (const field of ['caseSha256', 'runtimeSha256', 'passed', 'firstMismatch']) {
    if (report[field] !== verified[field]) {
      throw new Error(`Replay report mismatch in ${field}.`);
    }
  }
  if (expected.some((n, i) => n !== verified.expected[i])) throw new Error('Replay expected values mismatch.');
  return verified;
}

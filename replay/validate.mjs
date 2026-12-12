// node replay/validate.mjs > display-validation.json
// Compile each display once, start a fresh host process per trace and mode.
// Exit 0 if the controls and stale-update predictions hold, 1 for unexpected
// behavior, 2 for setup or malformed output. This evaluates values, not timing.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodeCase, evaluate } from './model.mjs';

const seed = 0x89a4c8;
const pairs = 50;
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const source = name => fileURLToPath(new URL(name, import.meta.url));

function cases() {
  let state = seed;
  function random(n) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor(state * n / 0x100000000);
  }
  const tests = [];
  for (let i = 1; i <= pairs; ++i) {
    const old = 1 + random(997);
    const first = 1 + random(998);
    const latest = 2 + random(15);
    const current = random(100);
    const other = () => (current + 1 + random(99)) % 100;
    const events = [{ generation: old, sequence: first, value: random(100) }];
    for (let sequence = 1; sequence <= latest; ++sequence) {
      events.push({ generation: old + 1, sequence, value: sequence === latest ? current : random(100) });
    }

    // Duplicate and backwards updates in the current feed must be ignored.
    events.push({ generation: old + 1, sequence: latest, value: other() });
    events.push({ generation: old + 1, sequence: latest - 1, value: other() });
    const delayed = { generation: old, sequence: first + 1, value: other() };
    const resume = [
      { generation: old + 1, sequence: latest + 1, value: other() },
      { generation: old + 2, sequence: 1, value: current },
    ];
    // The pair differs by exactly one late message from the old feed. Its
    // different value guarantees a visible error if the receiver accepts it.
    for (const kind of ['control', 'delayed']) {
      const stale = kind === 'delayed';
      tests.push({
        kind, faultAt: stale ? events.length + 1 : null,
        scenario: {
          schema: 'qnx-hub/replay-v1', id: kind + '-' + i,
          events: [...events, ...(stale ? [delayed] : []), ...resume],
        },
      });
    }
  }
  return tests;
}

function invoke(command, args, input) {
  const proc = spawnSync(command, args, { input, encoding: 'utf8', timeout: 30_000 });
  if (proc.error) throw proc.error;
  if (proc.status !== 0) throw new Error(proc.stderr.trim() || 'Could not run display validation.');
  return proc.stdout;
}

function validate(dir) {
  const tests = cases();
  const files = ['validate.mjs', 'model.mjs', 'transport.h', 'scoreboard.c', 'platform.c'];
  const sources = Object.fromEntries(files.map(name => [name, sha(readFileSync(source(name)))]));
  const summary = {
    target: 'host', transport: 'POSIX pipes', seed, pairs, cases: tests.length,
    casesSha256: sha(JSON.stringify(tests)), sources,
    runs: 0, consumers: {}, unexpected: [],
  };
  for (const name of ['scoreboard', 'platform']) {
    const binary = join(dir, name);
    invoke('cc', ['-std=c11', '-O2', '-pthread', source(name + '.c'), '-o', binary]);
    const counts = summary.consumers[name] = {};
    for (const mode of ['legacy', 'fixed']) {
      const mismatches = counts[mode] = { controlMismatches: 0, delayedMismatches: 0 };
      for (const { kind, faultAt, scenario } of tests) {
        const raw = invoke(binary, ['host', mode], encodeCase(scenario));
        if (!/^(?:(?:0|[1-9][0-9]?)\n)+$/.test(raw)) throw new Error('Malformed display output.');
        const actual = raw.trimEnd().split('\n').map(Number);
        const { firstMismatch, expected } = evaluate(scenario, actual);
        summary.runs++;
        if (firstMismatch !== null) mismatches[kind + 'Mismatches']++;
        const predicted = mode === 'legacy' ? faultAt : null;
        // The legacy error must be exactly the stale value at the injected
        // event. Confirm subsequent healthy updates recover immediately.
        const unexpected = actual.findIndex((value, index) =>
          value !== (index + 1 === predicted ? scenario.events[index].value : expected[index]));
        if (predicted !== firstMismatch || unexpected !== -1) {
          summary.unexpected.push({
            name, mode, id: scenario.id, predicted, firstMismatch,
            unexpectedAt: unexpected === -1 ? null : unexpected + 1,
          });
        }
      }
    }
  }
  summary.passed = summary.unexpected.length === 0;
  return summary;
}

let dir;
try {
  dir = mkdtempSync(join(tmpdir(), 'hub-validate-'));
  const result = validate(dir);
  console.log(JSON.stringify(result, null, 2));
  if (!result.passed) process.exitCode = 1;
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
} finally {
  if (dir) rmSync(dir, { recursive: true, force: true });
}

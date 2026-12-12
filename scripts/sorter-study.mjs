// Cross-check a compiled C controller against the discrete-event browser model.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { readSmall } from '../lib/files.mjs';
import { DEFAULT_LINE, simulateLine, validateLine } from '../web/line.mjs';

const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const source = readSmall(new URL('../runtime/sorter.c', import.meta.url));
const policies = ['fifo', 'tracked'];

function matrix() {
  const inputs = [];
  for (const spacingMs of [800, 940, 1000, 1217, 1600]) {
    const base = { ...DEFAULT_LINE, spacingMs, delayMs: 0 };
    inputs.push({ ...base, fault: 'none' });
    // Test both sides of each delivery tie and gate deadline, including
    // deadlines for subsequent parcels that FIFO might route with a stale scan.
    const delays = new Set([0, 1800, 4000]);
    for (let offset = 0; offset <= 4000; offset += spacingMs) {
      for (const boundary of [offset, offset + 1880]) {
        for (const d of [boundary - 1, boundary, boundary + 1]) {
          if (d >= 0 && d <= 4000) delays.add(d);
        }
      }
    }
    for (let parcel = 1; parcel <= 8; parcel++) {
      inputs.push({ ...base, parcel, fault: 'outage' });
      for (const delayMs of [...delays].sort((a, b) => a - b)) {
        inputs.push({ ...base, parcel, delayMs });
      }
    }
  }
  return inputs;
}

function vector(input) {
  const { fault, parcel, delayMs, spacingMs } = input;
  const mode = { none: 'N', delay: 'D', outage: 'O' }[fault];
  return [mode, parcel, delayMs, spacingMs].join(' ');
}

function hostTrace(input) {
  const cwd = mkdtempSync(join(tmpdir(), 'qnx-conveyor-'));
  const options = { cwd, timeout: 20000, maxBuffer: 128 * 1024, encoding: 'utf8' };
  try {
    writeFileSync(join(cwd, 'sorter.c'), source);
    execFileSync(
      'cc',
      ['-std=c11', '-O2', '-Wall', '-Wextra', '-Werror', '-pedantic', 'sorter.c', '-o', 'sorter'],
      options,
    );
    return execFileSync(join(cwd, 'sorter'), [], { ...options, input });
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

function check(inputs, vectors, trace, external) {
  const lines = trace.split('\n');
  if (lines.pop() !== '' || lines.length !== inputs.length) {
    throw new Error(`Expected ${inputs.length} newline-terminated conveyor results.`);
  }
  const totals = {
    fifo: { correct: 0, wrong: 0, held: 0 },
    tracked: { correct: 0, wrong: 0, held: 0 },
  };
  const example = {};
  inputs.forEach((scenario, row) => {
    const header = vector(scenario) + ' ';
    if (!lines[row].startsWith(header)) throw new Error(`Wrong input at line ${row + 1}.`);
    const data = lines[row].slice(header.length);
    if (!/^(?:[1-8][AB]|0H){8} (?:[1-8][AB]|0H){8}$/.test(data)) {
      throw new Error(`Invalid result at line ${row + 1}.`);
    }
    const fields = data.split(' ');
    for (const [i, policy] of policies.entries()) {
      const run = simulateLine({ ...scenario, policy });
      for (const p of run.parcels) {
        const actual = fields[i].slice(2 * p.id - 2, 2 * p.id);
        const expected = String(p.source ?? 0) + p.route;
        if (actual !== expected) {
          throw new Error(
            `Mismatch at line ${row + 1}, ${policy}, parcel ${p.id}. Expected ${expected}, got ${actual}.`,
          );
        }
        totals[policy][p.outcome]++;
      }
      if (inputs.length === 1) example[policy] = fields[i];
    }
  });
  return {
    schema: 'qnx-hub/sorter-study-v1',
    source: external ? 'supplied trace' : 'host C',
    ...(external ? {} : { sourceSha256: sha256(source) }),
    vectorsSha256: sha256(vectors),
    traceSha256: sha256(trace),
    scenarios: inputs.length,
    decisions: inputs.length * 8 * policies.length,
    totals,
    ...(inputs.length === 1 ? { scenario: inputs[0], routes: example } : {}),
  };
}

try {
  const { values } = parseArgs({
    options: { case: { type: 'string' }, vectors: { type: 'boolean' }, check: { type: 'string' } },
  });
  if ((values.vectors && values.check) || values.case === '' || values.check === '') {
    throw new Error(
      'Usage: node scripts/sorter-study.mjs [--case file] [--vectors | --check trace]',
    );
  }
  const inputs = values.case ? [validateLine(JSON.parse(readSmall(values.case, 32768)))] : matrix();
  const vectors = inputs.map(vector).join('\n') + '\n';
  if (values.vectors) {
    process.stdout.write(vectors);
  } else {
    const trace = values.check ? readSmall(values.check) : hostTrace(vectors);
    console.log(JSON.stringify(check(inputs, vectors, trace, Boolean(values.check)), null, 2));
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}

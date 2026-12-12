// Compare the browser model with fresh bytes from the pinned, unchanged C
// programs on the host. No compiler option or file path comes from a case.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { readSmall } from '../lib/files.mjs';
import { DEFAULT_CASE, runBench, sweep, validateCase, verifyCaptures } from '../lab/bench.mjs';

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const recording = JSON.parse(readSmall(new URL('../web/sample-report.json', import.meta.url)));
const header = readSmall(new URL('../lab/rpi_gpio.h', import.meta.url));

// Use the same unmodified GPIO recorder and replace only its byte sink for
// parameterized cases. Select by scan index, never by the observed pattern.
// Arguments are derived from validated integers in the parent process.
const sink = `#include <stdio.h>
#include <stdlib.h>
static int sample_byte(int bits) {
    static unsigned tick, first, last, position, bit, high;
    if (tick == 0) {
        first = (unsigned)atoi(getenv("FIRST_COUNT"));
        last = (unsigned)atoi(getenv("LAST_COUNT"));
        position = (unsigned)atoi(getenv("COLUMN"));
        bit = 1u << atoi(getenv("SEGMENT_INDEX"));
        high = (unsigned)atoi(getenv("STUCK_HIGH"));
    }
    unsigned count = tick / (WIDTH == 1 ? 1 : 40);
    if (count >= first && count <= last && tick % WIDTH == position) {
        bits = high ? bits | (int)bit : bits & ~(int)bit;
    }
    tick++;
    return fputc(bits, stdout);
}
#undef putchar
#define putchar sample_byte
`;

function study(root, cwd, custom, out) {
  assert.equal(sha256(header), recording.modelSha256, 'Unexpected GPIO model');
  const sources = recording.displays.map(display => {
    const text = readSmall(join(root, display.path));
    assert.equal(sha256(text), display.sourceSha256, 'Unexpected C sample at ' + display.path);
    return { ...display, text };
  });
  writeFileSync(join(cwd, 'rpi_gpio.h'), header);
  writeFileSync(join(cwd, 'sink.h'), sink);
  const options = { cwd, timeout: 20_000, maxBuffer: 1024 * 1024 };
  const files = new Map();
  function record(name, bytes) {
    if (out) files.set(name, bytes);
    return sha256(bytes);
  }
  const totals = { cases: 0, counts: 0, wrong: 0, unreadable: 0, silent: 0 };
  const displays = sources.map(({ digits, path, sourceSha256, control, fault, text }) => {
    writeFileSync(join(cwd, 'display.c'), text);
    function build(extra) {
      execFileSync('cc', [
        '-std=c11', '-O2', '-Wall', '-Wextra', '-Werror', '-DWIDTH=' + digits,
        ...extra, 'display.c', '-o', 'display',
      ], options);
    }
    const binary = join(cwd, 'display');
    build(['-DFAULT=0']);
    const cleanBytes = execFileSync(binary, [], options);
    build(['-DFAULT=1']);
    const faultBytes = execFileSync(binary, [], options);
    const controlSha256 = record(digits + '-control.bin', cleanBytes);
    const faultSha256 = record(digits + '-fault.bin', faultBytes);
    assert.equal(controlSha256, control.traceSha256, 'Control differs from recorded host output');
    assert.equal(faultSha256, fault.traceSha256, 'Fault differs from recorded host output');
    const original = { ...DEFAULT_CASE, digits, position: digits - 1 };
    const comparison = verifyCaptures(original, cleanBytes, faultBytes);

    build(['-DFAULT=0', '-include', 'sink.h']);
    function inject(config, filename) {
      const env = {
        FIRST_COUNT: String(config.start), LAST_COUNT: String(config.end),
        COLUMN: String(config.position), SEGMENT_INDEX: String(config.segment.charCodeAt(0) - 97),
        STUCK_HIGH: config.stuck === 'on' ? '1' : '0',
      };
      const raw = execFileSync(binary, [], { ...options, env });
      verifyCaptures(config, cleanBytes, raw);
      return record(filename, raw);
    }
    // Calibrate the configurable sink against the original, timed C outage.
    const check = inject(original, digits + '-calibration.bin');
    assert.equal(check, faultSha256, 'Parameterized sink disagrees with the original fault');
    const campaign = [];
    for (let position = 0; position < digits; position++) {
      const base = { ...original, start: 0, end: 10 ** digits - 1, position };
      for (const row of sweep(base)) {
        const { segment, stuck, wrong, unreadable, silent, firstMismatch } = row;
        const config = { ...base, segment, stuck };
        const traceSha256 = inject(config, [digits, position, segment, stuck].join('-') + '.bin');
        const { summary } = runBench(config);
        assert.deepEqual([summary.wrong, summary.unreadable, summary.silent, summary.firstMismatch],
          [wrong, unreadable, silent, firstMismatch]);
        campaign.push({ position, ...row, traceSha256 });
        totals.cases++;
        totals.counts += summary.values;
        totals.wrong += wrong;
        totals.unreadable += unreadable;
        totals.silent += silent;
      }
    }
    const result = { digits, path, sourceSha256, controlSha256, faultSha256, comparison, campaign };
    if (custom && custom.digits === digits) {
      const traceSha256 = inject(custom, 'custom.bin');
      result.custom = { config: custom, traceSha256, summary: runBench(custom).summary };
    }
    return result;
  });
  assert.equal(totals.cases, 70);
  assert.equal(totals.counts, totals.wrong + totals.unreadable + totals.silent);
  if (out) {
    mkdirSync(out, { mode: 0o700 });
    for (const [name, bytes] of files) {
      writeFileSync(join(out, name), bytes, { flag: 'wx', mode: 0o600 });
    }
  }
  return {
    target: 'host', transport: 'Simulated GPIO and virtual time',
    upstream: recording.upstream, revision: recording.revision,
    modelSha256: recording.modelSha256, sinkSha256: sha256(sink), totals, displays,
  };
}

let cwd;
try {
  const { positionals, values } = parseArgs({
    options: { out: { type: 'string' }, case: { type: 'string' } }, allowPositionals: true,
  });
  if (positionals.length !== 1 || !positionals[0] || values.out === '' || values.case === '') {
    throw new Error('Usage: node scripts/bench-study.mjs <samples> [--out <new-dir>] [--case <file>]');
  }
  const custom = values.case ? validateCase(JSON.parse(readSmall(values.case, 4096))) : null;
  cwd = mkdtempSync(join(tmpdir(), 'qnx-display-bench-'));
  console.log(JSON.stringify(study(positionals[0], cwd, custom, values.out), null, 2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
} finally {
  if (cwd) rmSync(cwd, { recursive: true, force: true });
}

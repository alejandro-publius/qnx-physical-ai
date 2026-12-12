// Rebuild the warehouse example from the two local source files and verify
// the actual values. No input project, trace or command comes from a report.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readText } from '../lib/installed-run.mjs';
import { compareTraces, inspectTrace } from '../web/traces.mjs';

export function recordDisplay() {
  const cwd = mkdtempSync(join(tmpdir(), 'warehouse-capture-'));
  try {
    const hashes = {};
    for (const path of ['runtime/hub_trace.h', 'examples/trace-client.c']) {
      const bytes = readText(new URL('../' + path, import.meta.url));
      writeFileSync(join(cwd, basename(path)), bytes, { flag: 'wx' });
      hashes[path] = createHash('sha256').update(bytes).digest('hex');
    }
    const opts = { cwd, encoding: 'utf8', timeout: 20000, maxBuffer: 65536 };
    execFileSync(
      'cc',
      ['-std=c11', '-O2', '-Wall', '-Wextra', '-Werror', 'trace-client.c', '-o', 'client'],
      opts,
    );
    const run = (name) => execFileSync(join(cwd, 'client'), [name], opts);
    const legacy = run('legacy'),
      fixed = run('fixed'),
      control = run('control');
    const { before, after, delta, scenario } = compareTraces(legacy, fixed);
    assert.deepEqual(before.actual, [21, 20, 25, 26, 19, 23, 23, 22]);
    assert.deepEqual(after.actual, [21, 20, 25, 26, 26, 23, 23, 22]);
    assert.deepEqual(before.mismatches, [5]);
    assert.deepEqual(before.recoveries, [6]);
    assert.equal(after.passed, true);
    assert.deepEqual(delta.changed, [5]);
    const clean = inspectTrace(control);
    assert.deepEqual(clean.before.actual, [21, 20, 25, 26, 23, 22]);
    assert.equal(clean.before.passed, true);
    assert.deepEqual(
      clean.scenario.events,
      scenario.events.filter((_, i) => i !== 4 && i !== 6),
    );
    return { schema: 'qnx-hub/capture-v1', source: 'Host C', hashes, legacy, fixed, control };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length !== 2) throw Error('Usage: node scripts/capture-study.mjs');
    console.log(JSON.stringify(recordDisplay(), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}

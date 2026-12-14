import { execFileSync } from 'node:child_process';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { recordings } from './record.mjs';
import { display, study, timing, measure, candidate } from '../../web/release/model.mjs';
import { buildRun } from '../../web/twins/engine.mjs';
import { toCsv } from '../../web/twins/evidence.mjs';

export const inputFor = rows => [rows.length, ...rows.map(row => row.join(' '))].join('\n') + '\n';

export function replay(sweep = false) {
  const boots = recordings();
  const { events, fixed, legacy } = boots[0];
  assert.deepEqual(display(events), fixed);
  assert.deepEqual(display(events, true), legacy);
  const { sets, shortest, masked, failing } = study(events);
  const dir = mkdtempSync(join(tmpdir(), 'hub-replay-'));
  const options = { cwd: import.meta.dirname, encoding: 'utf8', timeout: 15000 };
  try {
    function compile(file, name) {
      const exe = join(dir, name);
      execFileSync('cc', ['-std=c11', '-O2', '-Wall', '-Wextra', '-Werror', '-pthread',
        file, '-o', exe], options);
      return (args, input) => execFileSync(exe, args, { ...options, input });
    }
    const platform = compile('platform.c', 'sign');
    const receiver = compile('../../twins/receiver.c', 'receiver');
    const cases = sweep ? sets : [sets.at(-1), shortest];
    let bad = 0, missed = 0;
    for (const test of cases) {
      const replies = {};
      for (const mode of ['legacy', 'fixed']) {
        replies[mode] = platform(['host', mode], inputFor(test.rows));
        assert.ok(candidate(replies[mode], test[mode]).passed, 'C/model mismatch in ' + mode);
      }
      if (!candidate(replies.legacy, test.fixed).passed) {
        bad++;
        if (test.legacy.at(-1) === test.fixed.at(-1)) missed++;
      }
    }
    if (sweep) assert.deepEqual([bad, missed], [failing, masked]);
    const devices = {};
    for (const device of ['monitor', 'robot', 'sequencer', 'scanner']) {
      let held = 0;
      for (const [scenario, count] of [['clean', 0], ['incident', 12], ['burst', 26]]) {
        const run = buildRun(device, scenario, 42);
        const report = JSON.parse(receiver([], toCsv(run)));
        assert.equal(report.verdict, 'match');
        assert.equal(report.held, count);
        assert.equal(run.frames.filter(f => f.fault).length, count);
        if (device === 'monitor') assert.equal(report.equalValueFaults, count);
        held += report.held;
      }
      devices[device] = { frames: 360, withheld: held };
    }
    const captures = JSON.parse(readFileSync(new URL('light.json', import.meta.url)));
    const light = captures.map(measure);
    assert.deepEqual(light.map(r => [r.mode, r.count, r.time, r.corrected.toFixed(2)]),
      [['H', 41, 69, '34.17'], ['H2', 226, 254, '25.58']]);
    return {
      recorded: { target: 'QNX 8.0.0 x86_64 QEMU', boots: boots.length,
        ipcAt100us: boots.map(b => timing(b.report.results[0], 100000)) },
      host: { checkedSubsequences: cases.length, legacyFailures: bad, missedByFinalOnly: missed,
        fixedFailures: 0, shortest: shortest.indices.map(i => i + 1), devices },
      light: light.map(r => ({ mode: r.mode, nominalLux: r.corrected.toFixed(2) })),
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [, , flag, ...extra] = process.argv;
    if (extra.length || ![undefined, '--sweep', '--verify', '--input'].includes(flag))
      throw Error('Use check.mjs [--sweep | --input | --verify]');
    if (flag === '--verify') {
      const result = candidate(readFileSync(0, 'utf8'), recordings()[0].fixed);
      console.log(JSON.stringify(result));
      if (!result.passed) process.exitCode = 1;
    } else if (flag === '--input') {
      process.stdout.write(inputFor(recordings()[0].events));
    } else console.log(JSON.stringify(replay(flag === '--sweep'), null, 2));
  } catch (e) {
    console.error(e.message);
    process.exitCode = 2;
  }
}

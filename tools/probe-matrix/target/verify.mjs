import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readCapture} from '../../qnx-guest/receipt.mjs';
import {probeOrder} from '../../../web/match.mjs';

const root = fileURLToPath(new URL('../evidence/', import.meta.url));
const generated = new URL('../../../web/probe-records.mjs', import.meta.url);
const pins = [
  '69406037c0a613e73b3c988c25e6843ade82f507d27736e4e5bc11cf67aab31a',
  '6ee2a2adee2adf2811a53b147df9135e7dd6c7d64744b2c5b4055aaa5adf816b'
];
const inputs = ['runtime/probes.c', 'tools/probe-matrix/driver.c'];
const binaries = ['bin/probes', 'bin/driver'];

export function plan() {
  const runs = [];
  for (const [pass, stride] of [1, 10, 17, 26, 40].entries()) {
    for (let index = 0; index < 63; index++) {
      const mask = (index * stride + 13 * pass) % 63 + 1;
      const steps = probeOrder.filter((_, i) => mask & (1 << i));
      runs.push({mask, steps, label: `RUN ${pass+1} ${index+1} ${mask} ${steps.join(',')}`});
    }
  }
  return runs;
}

// The driver emits exactly one ordered JSON line between RUN and DONE.
// A zero exit alone is insufficient. The probes report functional failures in JSON.
export function parseRows(lines, first) {
  const pids = new Set(), rows = [];
  let at = first;
  for (const {mask, steps, label} of plan()) {
    assert.equal(lines[at++], label, 'Probe order or set changed');
    const line = at + 1;
    const raw = lines[at++];
    const report = JSON.parse(raw);
    const results = steps.map((id, i) => {
      const {p50_ns, p99_ns, max_ns} = report.results[i];
      assert([p50_ns, p99_ns, max_ns].every(Number.isSafeInteger) &&
        p50_ns >= 0 && p50_ns <= p99_ns && p99_ns <= max_ns && max_ns > 0, 'Invalid timing');
      return {id, status:'pass', p50_ns, p99_ns, max_ns};
    });
    const expected = {schema:1, target:'x86_64', system:'QNX', arch:'x86_64', samples:500, results};
    assert.equal(raw, JSON.stringify(expected), 'Unexpected target, measurement, or functional failure');
    const done = /^DONE ([1-9]\d{0,9}) 0$/.exec(lines[at++]);
    assert(done && !pids.has(done[1]), 'Missing or repeated process, or nonzero exit');
    pids.add(done[1]);
    // Each compact record preserves the exact nanoseconds, PID and line in the console.
    rows.push([mask, line, Number(done[1]), ...results.flatMap(r => [r.p50_ns, r.p99_ns, r.max_ns])]);
  }
  return {rows, at};
}

export function verifyBoot(dir, pin) {
  const {run, source, programs, hashes, dates, lines, fingerprint} =
    readCapture(dir, {pin, inputs, binaries});
  const begin = 'HUB-' + run + '-BEGIN', end = 'HUB-' + run + '-END';
  const src = 'HUB-MATRIX-SRC-' + source, elf = 'HUB-MATRIX-ELF-' + hashes['program.sha256'];
  assert.deepEqual(lines.filter(l => l.startsWith('HUB-')), ['HUB-SERIAL-ONLY-v1', begin, src, elf, end]);
  const first = lines.indexOf(begin);
  assert.deepEqual(lines.slice(first + 1, first + 6), ['QNX','8.0.0','x86_64',src,elf]);
  const header = /^MATRIX 1 ([12]) 5 63 500$/.exec(lines[first + 6]);
  assert(header, 'Unexpected CPU count or workload');
  const {rows, at} = parseRows(lines, first + 7);
  assert.equal(lines[at], end, 'Unexpected records');
  assert(![...lines.slice(0, first), ...lines.slice(at + 1)].some(l => /^(RUN |DONE |MATRIX |\{)/.test(l)),
    'Unexpected data outside capture');
  return {
    cpu:+header[1], run, started:dates[0], finished:dates[1], receipt:fingerprint,
    console:hashes['serial.log'], source, binary:programs['bin/probes'], driver:programs['bin/driver'], rows
  };
}

export function archive(base = root) {
  const boots = pins.map((pin, i) => verifyBoot(join(base, 'x86_64-' + (i+1)), pin));
  assert.deepEqual(boots.map(b => b.cpu), [1,2]);
  assert.notEqual(boots[0].run, boots[1].run);
  for (const id of ['source','binary','driver']) assert.equal(boots[0][id], boots[1][id]);
  return boots;
}

export function browserData(boots) {
  return '// Generated from QNX consoles by tools/probe-matrix/target/verify.mjs --write.\n' +
    '// Row = mask, JSON line, PID, then p50, p99, max in ns for each selected probe.\n' +
    'export const boots = [\n' + boots.map(({rows, ...boot}) =>
      JSON.stringify(boot).slice(0,-1) + ',"rows":[\n' + rows.map(r=>JSON.stringify(r)).join(',\n') +
      '\n]}').join(',\n') + '\n];\n';
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  try {
    const [flag, dir, ...rest] = process.argv.slice(2);
    if (flag === '--capture' && dir && !rest.length) {
      const b = verifyBoot(dir);
      console.log('Consistent capture · origin unverified ·', b.cpu, 'vCPU ·', b.rows.length, 'processes');
    } else {
      if (dir !== undefined || (flag !== undefined && flag !== '--write'))
        throw Error('Use no flags, --write, or --capture DIR.');
      const boots = archive(), output = browserData(boots);
      if (flag === '--write') writeFileSync(generated, output);
      else assert(readFileSync(generated,'utf8') === output, 'Browser timings differ from guest logs');
      for (const b of boots) {
        const n = b.rows.reduce((total,r) => total + (r.length-3)/3, 0);
        console.log('QNX 8.0.0 x86_64 ·', b.cpu, 'vCPU ·', b.rows.length,
          'processes ·', n,'probe results ·', n*500, 'samples');
      }
    }
  } catch (err) {
    console.error('Invalid probe matrix · ' + err.message.slice(0,220));
    process.exitCode = 2;
  }
}

import '../sweep.js';
import {readCapture} from '../../qnx-guest/receipt.mjs';
import {fileURLToPath} from 'node:url';
import {join, resolve} from 'node:path';
import assert from 'node:assert/strict';

const repo = fileURLToPath(new URL('../../../', import.meta.url));
const pins = {
  'x86_64-1': '7a3472a801ef79a70a215d69399ece55e5607e08ee347fa42d3ed129f03f6140',
  'x86_64-2': 'b179feb838d78fa0a380fe38cbc1a454d385f1d77cae98f14a49100fd4232abd'
};
const inputs = ['tools/pulse-guard/sweep.c', 'trace/examples/fifo/src/bridge.c'];

export function verifyBoot(dir, pin) {
  const {run, source, programs, hashes, dates, lines, fingerprint} =
    readCapture(dir, {pin, inputs, binaries: ['bin/sweep']});
  const program = programs['bin/sweep'];
  const markers = lines.filter(s => s.startsWith('HUB-'));
  assert.deepEqual(markers, ['HUB-SERIAL-ONLY-v1', 'HUB-' + run + '-BEGIN',
    'HUB-SWEEP-ELF-' + program, 'HUB-' + run + '-END'], 'Missing or unexpected boot marker');
  const begin = lines.indexOf(markers[1]), end = lines.indexOf(markers[3]);
  const header = begin + 5;
  const [arch, cpus] = (lines[header] || '').split(' ').slice(4, 6);
  assert.deepEqual(lines.slice(begin + 1, header), ['QNX', '8.0.0', arch, markers[2]], 'Unexpected guest');
  assert(lines.filter(s => s.startsWith('PULSE-SWEEP')).length === 1 && !lines.some(s => /^STOP /.test(s)),
    'Incomplete or repeated run');
  const raw = lines.slice(header, end).join('\n') + '\n';
  const metadata = {arch, cpu: +cpus, source, program, run, line: header + 1, raw,
    pin: fingerprint, serialHash: hashes['serial.log'], start: dates[0], end: dates[1]};
  return {...metadata, ...PulseSweep.parse(metadata)};
}

export function archive(root = join(repo, 'tools/pulse-guard/evidence')) {
  const boots = Object.entries(pins).map(([name, pin]) => {
    const b = verifyBoot(join(root, name), pin);
    assert.equal(b.arch + '-' + b.cpu, name, 'Wrong architecture or CPU count');
    return b;
  });
  assert.equal(new Set(boots.map(b => b.run)).size, boots.length, 'Reused run ID');
  assert.equal(new Set(boots.map(b => b.program)).size, 1, 'Different sweep binaries');
  return boots;
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  try {
    const [flag, dir, ...rest] = process.argv.slice(2);
    if (flag === undefined) {
      for (const b of archive()) {
        console.log('QNX 8.0.0', b.arch, b.cpu, 'vCPU ·', b.trials.length, 'trials ·', b.run);
      }
    } else {
      if (flag !== '--capture' || !dir || rest.length) throw Error('Use --capture DIR to check a new recording.');
      const b = verifyBoot(dir);
      console.log('Consistent capture · origin unverified ·', b.arch, b.cpu, 'vCPU ·', b.trials.length, 'trials ·', b.run);
    }
  } catch (e) {
    console.error('Invalid capture · ' + e.message.slice(0, 240));
    process.exitCode = 2;
  }
}

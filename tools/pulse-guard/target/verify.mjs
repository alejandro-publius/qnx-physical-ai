import '../sweep.js';
import {createHash} from 'node:crypto';
import {lstatSync, readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join, resolve} from 'node:path';
import assert from 'node:assert/strict';

const repo = fileURLToPath(new URL('../../../', import.meta.url));
const sha = data => createHash('sha256').update(data).digest('hex');
const pins = {
  'x86_64-1': '7a3472a801ef79a70a215d69399ece55e5607e08ee347fa42d3ed129f03f6140',
  'x86_64-2': 'b179feb838d78fa0a380fe38cbc1a454d385f1d77cae98f14a49100fd4232abd'
};
const inputs = ['tools/pulse-guard/sweep.c', 'trace/examples/fifo/src/bridge.c'];
const files = ['started-utc', 'finished-utc', 'run-id', 'source.sha256',
  'program.sha256', 'image.sha256', 'serial.log'];

function read(path) {
  const s = lstatSync(path);
  assert(s.isFile() && s.size > 0 && s.size < 512 * 1024, 'Expected a small regular file');
  return readFileSync(path);
}
function manifest(text, names) {
  const lines = text.split('\n');
  assert(lines.pop() === '' && lines.length === names.length, 'Incomplete manifest');
  const entries = {};
  for (const [i, name] of names.entries()) {
    const line = lines[i];
    assert(/^[0-9a-f]{64}  /.test(line) && line.slice(66) === name, 'Expected entry ' + name);
    entries[name] = line.slice(0, 64);
  }
  return entries;
}

export function verifyBoot(dir, pin) {
  const receipt = read(join(dir, 'verified.sha256'));
  const fingerprint = sha(receipt);
  if (pin) assert.equal(fingerprint, pin, 'Boot manifest changed');
  const hashes = manifest(receipt.toString(), files);
  const data = {};
  for (const name of files) {
    const raw = read(join(dir, name));
    assert.equal(sha(raw), hashes[name], name + ' changed');
    data[name] = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true}).decode(raw);
  }
  const run = data['run-id'].slice(0, -1);
  assert(/^[a-f0-9]{32}\n$/.test(data['run-id']), 'Invalid run ID');
  const dates = ['started-utc', 'finished-utc'].map(name => {
    const stamp = data[name].slice(0, -1);
    assert(!isNaN(Date.parse(stamp)) &&
      new Date(stamp).toISOString().replace('.000Z', 'Z\n') === data[name], 'Invalid UTC timestamp');
    return stamp;
  });
  assert(dates[0] <= dates[1], 'Run times reversed');
  const sources = manifest(data['source.sha256'], inputs);
  for (const name of inputs) assert.equal(sha(read(join(repo, name))), sources[name], name + ' differs from capture');
  const source = hashes['source.sha256'];
  const program = manifest(data['program.sha256'], ['bin/sweep'])['bin/sweep'];
  const image = manifest(data['image.sha256'],
    ['source.sha256', 'program.sha256', 'output/ifs.bin', 'output/disk-qemu.vmdk']);
  for (const name of ['source.sha256', 'program.sha256']) assert.equal(image[name], hashes[name], 'Image input differs');

  const lines = data['serial.log'].replaceAll('\r\n', '\n').split('\n');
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

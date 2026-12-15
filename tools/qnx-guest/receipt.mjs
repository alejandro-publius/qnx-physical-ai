// Common manifest checks for the offline x86_64 QNX console recordings.
import {createHash} from 'node:crypto';
import {lstatSync, readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import assert from 'node:assert/strict';

const repo = fileURLToPath(new URL('../../', import.meta.url));
const sha = data => createHash('sha256').update(data).digest('hex');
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

export function readCapture(dir, {pin, inputs, binaries}) {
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
  const programs = manifest(data['program.sha256'], binaries);
  const image = manifest(data['image.sha256'],
    ['source.sha256', 'program.sha256', 'output/ifs.bin', 'output/disk-qemu.vmdk']);
  for (const name of ['source.sha256', 'program.sha256']) assert.equal(image[name], hashes[name], 'Image input differs');

  const lines = data['serial.log'].replaceAll('\r\n', '\n').split('\n');
  return {run, source, programs, hashes, dates, lines, fingerprint};
}

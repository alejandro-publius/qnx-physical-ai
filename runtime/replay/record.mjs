// Verify copies of two local serial recordings. A digest binds file contents,
// not device identity. Never run the launch text or accept a supplied digest.
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const captures = [
  '4c3fa45c32ecd35a64d944b50368700bb2f7d3c88d1b1dd5e40707723feedda8',
  '16edc181863ed847c26b426bae630324506d02760a58520410323fdf6527e253',
];

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
export const sha = value => createHash('sha256').update(value).digest('hex');

function verify(boot, digest) {
  assert.equal(sha(boot.capture), digest, 'Capture differs from original');
  const meta = JSON.parse(boot.capture);
  assert.equal(sha(boot.serial), meta.serialSha256, 'Serial log changed');
  assert.equal(sha(boot.manifest), meta.buildSha256, 'Build manifest changed');
  const hashes = new Map(boot.manifest.trim().split('\n').map(line => line.split('  ').reverse()));
  assert.equal(sha(boot.launch), hashes.get('src/post_start.custom'), 'Guest commands changed');
  for (const file of ['platform.c', 'transport.h', 'probes.c']) {
    const source = read(file === 'probes.c' ? '../probes.c' : file);
    assert.equal(sha(source), hashes.get('src/' + file), 'Source mismatch for ' + file);
  }
  const lines = boot.serial.replaceAll('\r\n', '\n').split('\n');
  const key = 'HUB8-' + meta.nonce + '-';
  function index(label) {
    const i = lines.indexOf(key + label);
    assert.ok(i > 0 && i === lines.lastIndexOf(key + label), 'Missing or duplicate ' + label);
    return i;
  }
  const begin = index('BEGIN'), end = index('END');
  assert.ok(begin < end && lines.includes('HUB-SERIAL-ONLY-v1') && meta.status === 'pass');
  assert.deepEqual(lines.slice(begin + 1, begin + 4), ['QNX', '8.0.0', 'x86_64']);
  const commands = boot.launch.split('\n');
  function block(label) {
    const i = index(label);
    assert.ok(i > begin && i < end);
    const next = lines.findIndex((s, j) => j > i && s.startsWith(key));
    return lines.slice(i + 1, next);
  }
  function input(mode) {
    const cmd = commands.find(s => s.endsWith('/system/bin/hub-platform x86_64 ' + mode + ' || exit 1'));
    const rows = [...cmd.matchAll(/'([0-9][0-9 ]*)'/g)].map(m => m[1].split(' ').map(Number));
    assert.deepEqual(rows.shift(), [8]);
    assert.equal(rows.length, 8);
    return rows;
  }
  const events = input('legacy');
  assert.deepEqual(input('fixed'), events);
  const legacy = block('platform-legacy').map(Number), fixed = block('platform-fixed').map(Number);
  assert.equal(legacy.length, events.length);
  assert.equal(fixed.length, events.length);
  const [mailbox] = block('mailbox-pair');
  const report = JSON.parse(mailbox);
  assert.deepEqual([report.system, report.arch, report.samples, ...report.results.map(r => r.id)],
    ['QNX', 'x86_64', 500, 'ipc', 'pulse']);
  return { digest, at: meta.timestamp, events, legacy, fixed, report,
    platformBinary: hashes.get('bin/platform'), probeBinary: hashes.get('bin/probes') };
}

export function recordings(data = JSON.parse(read('boots.json'))) {
  assert.equal(data.length, 2);
  const runs = data.map((item, i) => verify(item, captures[i]));
  for (const key of ['events', 'legacy', 'fixed', 'platformBinary', 'probeBinary']) {
    assert.deepEqual(runs[0][key], runs[1][key], 'Boots differ on ' + key);
  }
  return runs;
}

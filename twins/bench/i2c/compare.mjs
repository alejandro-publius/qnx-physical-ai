// Compile only the reviewed helpers, with the real I/O replaced before compilation.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const source = 'common/rpi_i2c/rpi_i2c.c';
const raw = 'https://raw.githubusercontent.com/';
const upstream = 'qnx/Raspberry-Pi-Hardware-Component-Samples/';
const fork = 'Mohit242-bit/Raspberry-Pi-Hardware-Component-Samples/';
const main = '4d3db29046f3a732508f976bcb94970326838aba';
const proposed = 'da92b8628e80d15c1716afc2cf945e75d8936316';
const hash = s => createHash('sha256').update(s).digest('hex');
const dir = process.argv[2];
assert.ok(process.argv.length === 3, 'Supply a local input folder or --download');
async function pinned(name, url, digest) {
  let bytes;
  if (dir === '--download') {
    const response = await fetch(raw + url, { signal: AbortSignal.timeout(20000) });
    assert.ok(response.ok, 'Could not read ' + name);
    bytes = Buffer.from(await response.arrayBuffer());
  } else bytes = readFileSync(join(dir, name));
  assert.equal(hash(bytes), digest, 'Unexpected input ' + name);
  return bytes.toString('utf8');
}
const original = await pinned('upstream.c', upstream + main + '/' + source,
  '285bb7f32fbe5aaf8d9b6f2866a33319aeb91082c06af0680c336e6280ab10f9');
const review = await pinned('pr3.c', fork + proposed + '/' + source,
  '548a10b8bb5d5bc3f59df173d9ad411fe0a1780d35107c29e206178edb41ea83');
const header = await pinned('rpi_i2c.h', upstream + main + '/common/rpi_i2c/public/rpi_i2c.h',
  'd58e077b553f187ba939f71a65037a321a5703500bf91beeaffcef2b04be5cc6');
const work = mkdtempSync(join(tmpdir(), 'hub-i2c-'));
const options = { cwd: work, encoding: 'utf8', timeout: 15000 };
function check(text) {
  const constants = header.match(/^#define I2C_(?:SUCCESS|ERROR_[A-Z_]+) -?\d+$/gm);
  assert.equal(constants.length, 5);
  const from = text.indexOf('#define I2C_FILENAME_FORMAT');
  const to = text.indexOf('int smbus_read_byte_data');
  const cleanup = text.match(/int smbus_cleanup\(unsigned bus_number\)\n\{[^]*?\n\}/);
  assert.ok(from > 0 && to > from && cleanup);
  writeFileSync(join(work, 'helpers.inc'), [...constants, text.slice(from, to), cleanup[0], ''].join('\n'));
  execFileSync('cc', ['-std=c11', '-Wall', '-Wextra', '-Werror', 'contract.c', '-o', 'contract'], options);
  return execFileSync(join(work, 'contract'), [], options).trim().split(' ').map(Number);
}
try {
  mkdirSync(join(work, 'common/rpi_i2c'), { recursive: true });
  writeFileSync(join(work, 'contract.c'), readFileSync(new URL('contract.c', import.meta.url)));
  writeFileSync(join(work, source), review);
  execFileSync('git', ['apply', resolve(import.meta.dirname, 'cleanup.patch')], options);
  const amended = readFileSync(join(work, source), 'utf8');
  assert.equal(hash(amended), 'bc99d0c6e5101d54e2a43c0e2e887403e0f5f47d5de037bccfce14edc1ae7cf7');
  const results = { upstream: check(original), pr3: check(review), withFollowup: check(amended) };
  assert.deepEqual(results.upstream, [0, 0, 0, 0, 0]);
  assert.deepEqual(results.pr3, [1, 1, 1, 1, 0]);
  assert.deepEqual(results.withFollowup, [1, 1, 1, 1, -4]);
  console.log(JSON.stringify({ scope: 'host C with simulated I/O and lock accounting',
    columns: ['openUnlock', 'closeUnlock', 'forgetDescriptor', 'reopen', 'cleanupStatus'], results }, null, 2));
} finally {
  rmSync(work, { recursive: true, force: true });
}

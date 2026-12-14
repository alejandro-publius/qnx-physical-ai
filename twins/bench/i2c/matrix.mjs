import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { verdict } from './policy.mjs';

export const home = import.meta.dirname;
export const read = file => readFileSync(join(home, file), 'utf8');
export const sha = input => createHash('sha256').update(input).digest('hex');
export const pins = JSON.parse(read('pins.json'));
export const samples = [
  [1, '10K potentiometer', 74], [5, 'GG board', 127], [6, 'LED control', 83],
  [2, 'LCD 1602', 66], [4, 'BH1750 light sensor', 93], [7, 'SHT3x sensor', 142],
  [8, 'PCA9685 controller', 137],
].map(([id, name, line]) => ({ id, name, line, file: id === 8 ? 'servo.c' : 'program' + id + '.c' }));
export const variants = ['upstream', 'pr3', 'library', 'clients', 'direct', 'checked'];
export const modes = ['mock', 'os'];
export const patches = ['cleanup.patch', 'clients.patch', 'wrapper.patch'];
export const runnerFiles = ['bench.c', 'image.sh', 'pins.json', 'policy.mjs', 'matrix.mjs', 'run.mjs', ...patches];

export function inputs() {
  const sources = {};
  for (const [file, pin] of Object.entries(pins)) {
    const src = read('sources/' + file);
    if (sha(src) !== pin.sha256) throw Error('Source mismatch: ' + file);
    sources[file] = src;
  }
  const digest = sha(JSON.stringify(runnerFiles.map(name => [name, sha(read(name))])));
  return { sources, digest };
}

export function* cases() {
  for (const variant of variants) for (const {id} of samples)
    for (const mode of modes) for (const close of ['clean', 'failed'])
      yield { variant, id, mode, close };
}

// Keep expected outcomes independent of the code that builds the binaries.
export function verify(log, target = 'host', token = 'local') {
  const { digest } = inputs();
  if (target !== 'host' && target !== 'qnx') throw Error('Unknown target');
  if (target === 'qnx' && !/^[0-9a-f]{32}$/.test(token)) throw Error('Invalid boot ID');
  const lines = log.replaceAll('\r','').trim().split('\n');
  const start = 'HUB-I2C ' + token + ' ' + digest;
  const end = 'HUB-END ' + token;
  const from = lines.indexOf(start), to = lines.indexOf(end);
  if (from < 0 || to <= from || lines.filter(l=>/^HUB-(I2C|END) /.test(l)).length !== 2 ||
      (target === 'host' && (from !== 0 || to !== lines.length - 1))) throw Error('Wrong or incomplete run');
  const data = lines.slice(from + 1, to);
  const platform = data.shift();
  const expected = target === 'host' ? /^(Darwin|Linux) [\w.\-+]+ [\w-]+$/ : /^QNX 8\.0(?:\.\d+)* (?:x86_64|amd64)$/;
  if (!expected.test(platform)) throw Error('Unexpected target: ' + platform);
  const rows = [];
  for (const spec of cases()) {
    const { variant, id, mode, close } = spec;
    const line = data.shift() ?? '';
    const [v, i, m, f, , calls, , bad, status, returned, processExit] = line.split(' ');
    if (!/^\w+ \d+ \w+ \w+ OBS [1-9]\d{0,6} 1 [01] (-4|0) [01] [01]$/.test(line) ||
        v !== variant || i !== String(id) || m !== mode || f !== close ||
        bad !== (close === 'failed' ? '1':'0') || returned !== processExit)
      throw Error('Missing or inconsistent process result for ' + [variant, id, mode, close].join('/'));
    const row = { ...spec, calls: Number(calls), cleanup: Number(status), exit: Number(processExit) };
    row.result = verdict(row);
    const required = close === 'clean' ? 'clean' :
      ['upstream','pr3','clients'].includes(variant) ? 'library' :
      (variant === 'library' && ![1,5,6].includes(id)) || (variant === 'direct' && id === 8)
        ? 'caller' : 'reported';
    if (row.result !== required || (required === 'library' && (row.cleanup || row.exit)))
      throw Error('Changed outcome: ' + line);
    rows.push(row);
  }
  if (data.length) throw Error('Unexpected extra observations');
  for (const { id } of samples) {
    if (new Set(rows.filter(row => row.id === id).map(row => row.calls)).size !== 1)
      throw Error('Transfer count changed between controls and faults');
  }
  return { target, platform, digest, rows };
}

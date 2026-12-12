// Only compile the two pinned file contents. No build scripts or headers
// from the supplied project can affect the test executable.
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { readText } from '../lib/installed-run.mjs';
import { isDeepStrictEqual } from 'node:util';

export const repository = 'qnx/Raspberry-Pi-Hardware-Component-Samples';
export const revision = '4d3db29046f3a732508f976bcb94970326838aba';
export const folder = 'pca9685-servo-controller/c/';
const sha = (text) => createHash('sha256').update(text).digest('hex');
const pins = {
  'lib/pca9685.c': '95e3e23c2bc1899fea4591af4faadf0dcf11abb457f75c8adaf7ca51983c69ee',
  'public/pca9685.h': '22871e263765d8847d7bc1f66368c33af70307194deafa1939dce537cc9d65e7',
};

// Explicit expectations document the behavior of this revision. A different
// cleanup policy on a new revision calls for review, not an automatic failure label.
export function checkStartup(runs) {
  if (!Array.isArray(runs) || runs.length !== 6) throw Error('Expected six recorded startup cases.');
  for (let i = 0; i < 6; i++) {
    const early = i === 1;
    const sample = i === 3 ? 0 : 1;
    const transfers = [
      ['write', 250, [0, 0, 0, 0]],
      ['write', 1, [36]],
      ['write', 0, [1]],
      ['read', 0, i === 4 ? [] : [sample]],
      ['write', 0, [i === 4 ? 0 : sample]],
    ]
      .slice(0, early ? 1 : 5)
      .map(([op, reg, bytes], j) => ({ op, reg, bytes, ok: j + 1 !== i }));
    const expected = {
      failAt: i,
      transfers,
      result: i ? 'EIO' : 'OK',
      waits: early ? 0 : 2,
      cleanupCalls: i > 1 ? 1 : 0,
      busField: i > 1 ? -1 : 1,
    };
    if (!isDeepStrictEqual(runs[i], expected))
      throw Error('Recorded startup differed for fault ' + i);
  }
}

export function studyBus(repo) {
  const local = {};
  for (const [path, expected] of Object.entries(pins)) {
    const text = readText(join(repo, folder, path));
    if (sha(text) !== expected) throw Error('Wrong pinned contents for ' + path);
    local[path.split('/').at(-1)] = text;
  }
  const model = {};
  for (const file of ['rpi_i2c.h', 'record.c']) {
    local[file] = readText(new URL('../lab/i2c/' + file, import.meta.url));
    model[file] = sha(local[file]);
  }
  const cwd = mkdtempSync(join(tmpdir(), 'qnx-i2c-'));
  try {
    for (const [path, text] of Object.entries(local))
      writeFileSync(join(cwd, path), text, { flag: 'wx' });
    const options = { cwd, encoding: 'utf8', timeout: 20000, maxBuffer: 65536 };
    execFileSync(
      'cc',
      [
        '-std=c11',
        '-O2',
        '-Wall',
        '-Wextra',
        '-Werror',
        '-I.',
        'record.c',
        'pca9685.c',
        '-o',
        'check',
      ],
      options,
    );
    const rows = execFileSync(join(cwd, 'check'), [], options)
      .trim()
      .split('\n')
      .map((row) => JSON.parse(row));
    const sweep = rows.pop();
    checkStartup(rows);
    if (!isDeepStrictEqual(sweep, { channelChecks: 16 * 4096 * 2, rejectedIndices: 240 }))
      throw Error('Incomplete channel sweep.');
    return {
      schema: 'qnx-hub/i2c-study-v1',
      repository,
      revision,
      folder,
      pins: { ...pins },
      model,
      source: 'Host C with a virtual I²C register map',
      runs: rows,
      sweep,
    };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    if (process.argv.length !== 3)
      throw Error('Usage: node scripts/i2c-study.mjs <pinned-samples-directory>');
    console.log(JSON.stringify(studyBus(process.argv[2]), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}

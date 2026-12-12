// The build step runs only the two source snapshots listed below. Copy just
// the verified bytes and our pin model into a new directory before invoking cc.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const pinned = [
  {
    digits: 1,
    name: '7-segment-display',
    sha: '8b1548ab2e7eea7b67d5dc36ea61e04c540040219024b20e95e1135004ca5cfe',
  },
  {
    digits: 4,
    name: '4-digit-7-segment-display',
    sha: '6dd5c5745eaea0db5c8e824b1c1fff677ed9db7afac37dd0555cc17eedc7d68c',
  },
];
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const header = readFileSync(new URL('rpi_gpio.h', import.meta.url));

// Conventional seven-segment glyphs indexed by the visible digit, not by pin.
const masks = [0x3f, 0x06, 0x5b, 0x4f, 0x66, 0x6d, 0x7d, 0x07, 0x7f, 0x6f];
export function decode(trace, digits) {
  assert.ok(digits === 1 || digits === 4);
  const values = 10 ** digits;
  const scans = digits === 1 ? 1 : 10;
  assert.equal(trace.length, values * digits * scans, 'Incomplete display sweep');
  let mismatches = 0,
    first,
    next,
    i = 0;
  for (let count = 0; count < values; count++) {
    let observed;
    for (let scan = 0; scan < scans; scan++) {
      let value = '';
      for (let pos = 0; pos < digits; pos++) {
        const bits = trace[i++];
        const n = masks.indexOf(bits & 127);
        assert.ok(n >= 0, 'Unrecognized seven-segment pattern');
        // In the one-digit sample only the final nine has its decimal point lit.
        assert.equal(bits >> 7, Number(digits === 1 && count === 9), 'Unexpected decimal point');
        value += n;
      }
      if (scan) assert.equal(value, observed, 'Inconsistent multiplexed scans');
      observed = value;
    }
    if (first && next === undefined) next = observed;
    const expected = String(count).padStart(digits, '0');
    if (expected !== observed) {
      mismatches++;
      first ??= { expected, observed };
    }
  }
  return {
    values,
    mismatches,
    ...first,
    ...(first ? { next } : {}),
    captures: trace.length,
    traceSha256: hash(trace),
  };
}

export function runDisplays(root) {
  if (!root) throw Error('Provide a checkout of the pinned QNX hardware samples.');
  const inputs = pinned.map(({ digits, name, sha }) => {
    const path = name + '/c/src/' + name + '.c';
    const bytes = readFileSync(join(root, path));
    assert.equal(hash(bytes), sha, 'Unexpected sample revision at ' + path);
    return { digits, path, sha, bytes };
  });
  const cwd = mkdtempSync(join(tmpdir(), 'qnx-virtual-display-'));
  try {
    const options = { cwd, timeout: 20000, maxBuffer: 1024 * 1024 };
    writeFileSync(join(cwd, 'rpi_gpio.h'), header);
    const displays = inputs.map(({ digits, path, sha, bytes }) => {
      writeFileSync(join(cwd, 'display.c'), bytes);
      const capture = (flag) => {
        execFileSync(
          'cc',
          [
            '-std=c11',
            '-O2',
            '-Wall',
            '-Wextra',
            '-Werror',
            '-DWIDTH=' + digits,
            '-DFAULT=' + flag,
            'display.c',
            '-o',
            'display',
          ],
          options,
        );
        return decode(execFileSync(join(cwd, 'display'), [], options), digits);
      };
      const control = capture(0);
      const fault = capture(1);
      assert.equal(control.mismatches, 0, 'Unexpected control error');
      assert.equal(fault.mismatches, 1);
      assert.equal(fault.expected, '8'.padStart(digits, '0'));
      assert.equal(fault.observed, '0'.repeat(digits));
      assert.equal(fault.next, '9'.padStart(digits, '0'));
      return { digits, path, sourceSha256: sha, control, fault };
    });
    return {
      target: 'host',
      transport: 'Simulated GPIO and virtual time',
      upstream: 'qnx/Raspberry-Pi-Hardware-Component-Samples',
      revision: '4d3db29046f3a732508f976bcb94970326838aba',
      modelSha256: hash(header),
      displays,
    };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  console.log(JSON.stringify(runDisplays(process.argv[2]), null, 2));
}

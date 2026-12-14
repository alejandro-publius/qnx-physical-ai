import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';
import { measure } from '../../web/release/model.mjs';

// Load only our two immutable Hub models. The directory of recordings is data
// only. No imports from a competitor checkout or a mutable sibling worktree.
const hub = 'b00ebb7a8e107798a7efd4e5488bfc5cc95eabf7';
async function model(name, hash, expose = '') {
  const src = execFileSync('git', ['show', hub + ':web/studio-' + name + '.mjs'],
    { cwd: import.meta.dirname });
  assert.equal(createHash('sha256').update(src).digest('hex'), hash, 'Hub model changed');
  const code = Buffer.concat([src, Buffer.from(expose)]);
  return import('data:text/javascript;base64,' + code.toString('base64'));
}

// Decode the configuration leading to a single measurement. These captures
// use one-shot H or H2. Reject unsupported modes instead of silently rescaling.
export function lightReading({ messages, openBits }) {
  assert.equal(openBits, null);
  for (const message of messages.slice(0, -1)) {
    assert.ok(message.address === 0x23 && !message.read && message.bytes.length === 1);
  }
  const sample = messages.at(-1);
  assert.ok(sample.address === 0x23 && sample.read && sample.bytes.length === 2);
  const { count, mode, time, corrected, compatible } = measure({
    writes: messages.slice(0, -1).map(m => m.bytes[0]), bytes: sample.bytes,
  });
  return { count, mode, time, lux: corrected, fixedScaleApplies: compatible };
}

function checkClimate(trace, expected) {
  assert.equal(trace.openBits, 28, 'Unexpected end of capture');
  const frames = trace.messages.filter(m => m.read);
  assert.equal(frames.length, 12);
  let rejected = 0;
  for (const { address, bytes } of frames) {
    assert.ok(address === 0x45 && bytes.length === 6);
    const result = expected({}, bytes);
    assert.deepEqual(result.computed, [bytes[2], bytes[5]]);
    assert.ok(result.guarded);
    for (let bit = 0; bit < 48; bit++) {
      const changed = [...bytes];
      changed[bit >> 3] ^= 1 << (bit % 8);
      assert.equal(expected({}, changed).guarded, null, 'Accepted a one-bit error');
      rejected++;
    }
  }
  return { frames: frames.length, checksums: 2 * frames.length, injectedErrorsRejected: rejected };
}

async function replay(folder) {
  const traces = JSON.parse(execFileSync('python3', ['-I', join(import.meta.dirname, 'decode.py'), folder],
    { encoding: 'utf8', timeout: 30000 }));
  assert.equal(traces.length, 7);
  const { evaluateLight } = await model('light',
    '40cd9a38b3577d27973318af4e41106456f280ad45650a978ab014d25ba147bb');
  // Expose the existing private frame checker only in this in-memory test copy.
  const { expected } = await model('climate',
    '67468dd8b958f8538f4f788b6955d83c3c197215eacaad413135d9745276084e', '\nexport { expected };\n');
  const excerpts = JSON.parse(readFileSync(new URL('../../runtime/replay/light.json', import.meta.url)));
  const light = traces.slice(0, 2).map((trace, i) => {
    const { path, writes, bytes } = excerpts[i];
    assert.ok(path.endsWith('/' + trace.name));
    assert.deepEqual(writes, trace.messages.slice(0, -1).map(m => m.bytes[0]));
    assert.deepEqual(bytes, trace.messages.at(-1).bytes);
    const reading = lightReading(trace);
    const { reported } = evaluateLight({
      count: reading.count, thresholdTenths: 1000, previous: 0, fault: 'clean',
    });
    if (reading.fixedScaleApplies) assert.equal(reported, Math.floor(reading.lux));
    return { ...reading, fixedScaleOutput: reported };
  });
  assert.deepEqual(light.map(r => [r.count, r.time, r.mode]), [[41, 69, 'H'], [226, 254, 'H2']]);
  const climate = checkClimate(traces[2], expected);
  const displayWrites = traces.slice(3).map(t => t.text[0]);
  assert.deepEqual(displayWrites, ['Hello LCD', ...Array(3).fill('hello, world!')]);
  return { light, climate, displayWrites };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  assert.ok(process.argv[2], 'Pass a directory containing the seven pinned sigrok files');
  console.log(JSON.stringify(await replay(process.argv[2]), null, 2));
}

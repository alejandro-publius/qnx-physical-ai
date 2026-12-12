// Repeat the *same* device workloads on either side of a reviewed source change.
import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { readSmall } from '../lib/files.mjs';
import { prepareRunner, verifyRunner } from '../lib/studio-runner.mjs';
import { referenceRun, studioInput } from '../lib/studio.mjs';
import { savedChanges, changedInput, checkedDelta } from '../lib/studio-changes.mjs';
import { deviceIds, revision } from '../web/studio-sources.mjs';
import { requireRecord } from '../replay/model.mjs';
import { sourceHash } from './studio.mjs';

const usage = `node scripts/studio-pairs.mjs build SAMPLES TARGET NEW_DIR > build.json
node scripts/studio-pairs.mjs verify BUILD.json ORIGINAL_RESULTS ORIGINAL_RESULTS_SHA256 PATCHED_RESULTS PATCHED_RESULTS_SHA256
Run sh run.sh once inside each of original and patched on the intended system.
Use the trusted build.json and each separately recorded console digest.`;
const schema = 'qnx-hub/studio-pair-build-v1';
const sides = ['original', 'patched'];
const digest = (text) => createHash('sha256').update(text).digest('hex');

function sources() {
  const original = referenceRun().devices;
  const changes = savedChanges().devices;
  const patched = structuredClone(original);
  for (const id of deviceIds) patched[id].hashes['sample.c'] = changes[id].patchedSha256;
  return { original, patched };
}

function build(samples, target, out) {
  if (!['host', 'x86_64', 'aarch64le'].includes(target)) throw Error('Unknown target.');
  const inputs = {},
    expected = sources();
  for (const side of sides) {
    const load = side === 'original' ? studioInput : changedInput;
    inputs[side] = deviceIds.map((id) => {
      const input = load(samples, id);
      const hashes = Object.fromEntries(
        Object.entries(input.files).map(([name, text]) => [name, digest(text)]),
      );
      if (!isDeepStrictEqual(hashes, expected[side][id].hashes))
        throw Error('Check ' + id + ' source bytes for ' + side + '.');
      return input;
    });
  }
  // No overwrite. A partial build lacks the required two-sided receipt.
  mkdirSync(out, { mode: 0o700 });
  const receipt = { schema, target, revision };
  for (const side of sides) {
    const sourceSha256 = sourceHash(expected[side]);
    receipt[side] = {
      ...prepareRunner(inputs[side], target, join(out, side), sourceSha256),
      sourceSha256,
    };
  }
  return receipt;
}

async function verify(path, first, firstHash, second, secondHash) {
  const receipt = JSON.parse(readSmall(path, 4096));
  requireRecord(receipt, ['schema', 'target', 'revision', ...sides], 'build receipt');
  if (receipt.schema !== schema || receipt.revision !== revision)
    throw Error('Unexpected paired build or sample revision.');
  const expected = sources();
  const read = (side, dir, hash) => {
    const info = receipt[side];
    requireRecord(info, ['target', 'buildSha256', 'sourceSha256'], side + ' build');
    if (info.target !== receipt.target || info.sourceSha256 !== sourceHash(expected[side]))
      throw Error('The ' + side + ' build has different sources or target.');
    return verifyRunner(dir, receipt.target, info.buildSha256, hash, info.sourceSha256);
  };
  const original = read('original', first, firstHash);
  const patched = read('patched', second, secondHash);
  const { system, release, processor } = original;
  if (patched.system !== system || patched.release !== release || patched.processor !== processor)
    throw Error('Compare runs with the same reported operating system, release and processor.');
  const report = {
    schema: 'qnx-hub/studio-pair-v1',
    status: 'pass',
    revision,
    target: receipt.target,
    scope:
      receipt.target === 'host'
        ? 'Host C · virtual I/O only'
        : 'Runner-reported QNX · virtual I/O · platform unauthenticated',
    system,
    release,
    processor,
    original: { ...receipt.original, resultsSha256: firstHash },
    patched: { ...receipt.patched, resultsSha256: secondHash },
    devices: {},
  };
  for (const id of deviceIds) {
    const before = original.studies[id],
      after = patched.studies[id];
    if (!isDeepStrictEqual(before, expected.original[id].study)) {
      report.status = 'fail';
      report.devices[id] = {
        status: 'fail',
        reason: 'The original recording differs from the pinned host control.',
      };
      continue;
    }
    try {
      const result = await checkedDelta(id, before, after);
      report.devices[id] = { status: 'pass', ...result };
    } catch (error) {
      if (error.code) throw error;
      report.status = 'fail';
      report.devices[id] = {
        status: 'fail',
        reason: 'The patched recording differs from the expected change or a control.',
      };
    }
  }
  return report;
}
try {
  const [command, ...args] = process.argv.slice(2);
  if (command === '--help' && !args.length) console.log(usage);
  else {
    let result;
    if (command === 'build' && args.length === 3) result = build(...args);
    else if (command === 'verify' && args.length === 5) result = await verify(...args);
    else throw Error(usage);
    console.log(JSON.stringify(result, null, 2));
    if (result.status === 'fail') process.exitCode = 1;
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}

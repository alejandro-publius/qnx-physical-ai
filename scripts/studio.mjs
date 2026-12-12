import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';
import { devices, deviceIds, revision, runSchema } from '../web/studio-sources.mjs';
import { readSmall } from '../lib/files.mjs';
import { prepareRunner, verifyRunner } from '../lib/studio-runner.mjs';
import { studioInput, observeDevice, referenceRun } from '../lib/studio.mjs';
import {
  checkRecording,
  deviceObservation,
  deviceCase,
  validateDeviceCase,
} from '../web/studio-case.mjs';

const usage = `node scripts/studio.mjs check [SAMPLES]
node scripts/studio.mjs record SAMPLES DEVICE
node scripts/studio.mjs inspect CASE.json
node scripts/studio.mjs build SAMPLES TARGET NEW_DIR
node scripts/studio.mjs verify TARGET RESULTS_DIR BUILD_SHA256 RESULTS_SHA256
node scripts/studio.mjs compare VERIFIED.json
Devices: ${deviceIds.join(', ')}. Targets: host, x86_64, aarch64le.
Use the official hardware samples at ${revision}.
All I/O is virtual. Only the pinned samples are compiled. See docs/studio.md.`;
export const sourceHash = (entries) =>
  createHash('sha256')
    .update(
      JSON.stringify(
        deviceIds.map((id) => {
          const { source, hashes } = entries[id];
          return [
            id,
            revision,
            source,
            Object.entries(hashes).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
          ];
        }),
      ),
    )
    .digest('hex');

function summaries(reference) {
  return deviceIds.map((id) => {
    const entry = reference.devices[id];
    const { summary, message } = deviceObservation(entry, deviceCase(id));
    return { id, part: devices[id].part, ...summary, example: message };
  });
}

export async function studioCommand(args) {
  const [op, a, b, c, d] = args;
  if (args.length === 1 && op === '--help') return { help: usage };
  if (op === 'record' && args.length === 3) {
    const entry = observeDevice(a, b);
    checkRecording(b, entry);
    return entry;
  }
  const reference = referenceRun();
  const sourceSha256 = sourceHash(reference.devices);
  const metrics = summaries(reference);
  if (op === 'check' && (args.length === 1 || args.length === 2)) {
    if (a) {
      for (const id of deviceIds) {
        if (!isDeepStrictEqual(observeDevice(a, id), reference.devices[id]))
          throw Error('Recording changed for ' + id);
      }
    }
    return {
      revision,
      sourceSha256,
      scope: a
        ? 'Recompiled pinned C on host · virtual I/O'
        : 'Checked saved host recordings · no compilation',
      devices: metrics,
    };
  }
  if (op === 'inspect' && args.length === 2) {
    const scenario = validateDeviceCase(JSON.parse(readSmall(a, 4096)));
    return {
      scenario,
      scope: 'Recorded host studies and virtual inputs only.',
      ...deviceObservation(reference.devices[scenario.device], scenario),
    };
  }
  if (op === 'build' && args.length === 4) {
    const inputs = deviceIds.map((id) => studioInput(a, id));
    for (const input of inputs) {
      for (const [name, bytes] of Object.entries(input.files)) {
        if (
          createHash('sha256').update(bytes).digest('hex') !==
          reference.devices[input.id].hashes[name]
        )
          throw Error('Source changed while preparing the run.');
      }
    }
    return { ...prepareRunner(inputs, b, c, sourceSha256), revision, sourceSha256 };
  }
  if (op === 'verify' && args.length === 5) {
    const { studies, ...record } = verifyRunner(b, a, c, d, sourceSha256);
    const result = {
      schema: runSchema,
      target: a,
      ...record,
      devices: Object.fromEntries(
        deviceIds.map((id) => [id, { ...reference.devices[id], study: studies[id] }]),
      ),
    };
    // Preserve genuine differences for inspection, but reject malformed evidence.
    const { compareBoard } = await import('../web/studio-compare.mjs');
    compareBoard(reference, result);
    return result;
  }
  if (op === 'compare' && args.length === 2) {
    const { compareBoard } = await import('../web/studio-compare.mjs');
    return compareBoard(reference, JSON.parse(readSmall(a, 2 * 1024 * 1024)));
  }
  throw Error(usage);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const result = await studioCommand(process.argv.slice(2));
    console.log(result.help || JSON.stringify(result, null, 2));
    if (result.equal === false) process.exitCode = 1;
  } catch (e) {
    console.error(e.message);
    process.exitCode = 2;
  }
}

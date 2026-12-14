import { buildRun } from '../web/twins/engine.mjs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSmall } from './files.mjs';
import { zip } from './archive.mjs';
import { recordings, sha } from '../runtime/replay/record.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));

export function releaseData() {
  const light = JSON.parse(readSmall(join(root, 'runtime/replay/light.json')));
  const twins = {};
  for (const device of ['monitor', 'robot', 'scanner', 'sequencer']) {
    twins[device] = {};
    for (const scenario of ['clean', 'incident', 'burst']) {
      const { frames } = buildRun(device, scenario, 42);
      twins[device][scenario] = {
        held: frames.map(f => f.held),
        sample: frames.find(f => f.held) ?? frames[45],
      };
    }
  }
  return { boots: recordings(), light, twins };
}

// Fixed allowlist only. The archive includes no private state or SDK files.
export function releaseKit() {
  recordings();
  const paths = [
    'runtime/replay/guard.mjs', 'runtime/replay/boots.json', 'runtime/replay/platform.c', 'runtime/replay/transport.h',
    'runtime/replay/check.mjs', 'runtime/replay/record.mjs', 'runtime/replay/light.json',
    'runtime/probes.c', 'web/release/model.mjs', 'web/twins/engine.mjs', 'web/twins/evidence.mjs',
    'twins/receiver.c', 'LICENSE',
  ];
  const files = Object.fromEntries(paths.map(path => [path, readSmall(join(root, path))]));
  files['README.md'] = readSmall(join(root, 'docs/release-replay.md')).replaceAll('](../runtime/', '](runtime/');
  files['SHA256SUMS'] = Object.keys(files).sort().map(p => sha(files[p]) + '  ' + p + '\n').join('');
  return zip(files);
}

// Build from the same trusted workflow templates as the CLI. Only fixed,
// first-party examples are embedded. Private recipes, runs and notes stay local.
import { readFileSync } from 'node:fs';
import { compileBundle } from '../lib/engine.mjs';
import { replayBundle } from '../lib/replay-export.mjs';
import { validateRecipe, STEPS } from '../web/recipe.mjs';

const read = (file) => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const ids = [
  'posix-baseline',
  'mailbox-pair',
  'clock-check',
  'shared-memory',
  'pulse-delivery',
  'pipe-check',
  'lock-path',
  'message-reply',
  'board-bringup',
];
const json = (file) => JSON.parse(read(file));
const version = (id, v) => validateRecipe(json(`registry/${id}/${v}.json`));

export async function offlineKit() {
  const versions = Object.fromEntries(ids.map((id) => [id, [version(id, '1.0.0')]]));
  versions['clock-check'].unshift(version('clock-check', '1.1.0'));
  const recipes = Object.values(versions).map((rows) => rows[0]);
  const catalog = { recipes, versions, steps: STEPS, reviews: [] };
  const outputs = {};
  const payload = {};
  for (const target of ['host', 'x86_64', 'aarch64le']) {
    const { files, digest, workflow } = await compileBundle(recipes[0], target);
    const { sha256 } = JSON.parse(files['.qnxhub/manifest.json']);
    const paths = Object.keys(sha256);
    if (paths[0] !== '.qnxhub/recipe.json' || workflow.split(digest).length !== 2)
      throw Error('Update offline workflow template.');
    for (const path of paths.slice(1)) payload[path] = files[path];
    outputs[target] = workflow.replace(digest, '@DIGEST@');
  }
  const replay = {},
    code = {};
  for (const consumer of ['scoreboard', 'platform']) {
    const { files, digest, workflow } = replayBundle(json('replay/late-score.json'), consumer);
    const { sha256 } = JSON.parse(files['.qnx-replay/manifest.json']);
    const paths = Object.keys(sha256),
      first = sha256[paths[0]];
    if (
      paths[0] !== '.qnx-replay/case.json' ||
      paths[1] !== '.qnx-replay/README.md' ||
      workflow.split(digest).length !== 2 ||
      workflow.split(first).length !== 2
    )
      throw Error('Update offline replay template.');
    for (const path of paths.slice(2)) code[path] = files[path];
    replay[consumer] = {
      guide: files[paths[1]],
      template: workflow.replace(digest, '@DIGEST@').replace(first, '@CASE@'),
    };
  }
  return { catalog, outputs, payload, replay, code, example: read('examples/mailbox.c') };
}

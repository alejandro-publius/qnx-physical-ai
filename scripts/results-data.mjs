// Pin the same recipe and runtime bytes as a local target-check campaign.
// This is a consistency check. No runner or operating system is authenticated.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { compileBundle } from '../lib/engine.mjs';
import { readText } from '../lib/installed-run.mjs';
import { verifyTargetCheck } from '../lib/target-check.mjs';
import { validateCase } from '../replay/model.mjs';
import { offlineKit } from './offline-kit.mjs';

export async function resultPins() {
  const { catalog } = await offlineKit();
  const recipes = {},
    bundles = { host: {}, x86_64: {}, aarch64le: {} };
  for (const recipe of catalog.recipes) {
    const ref = recipe.id + '@' + recipe.version;
    recipes[ref] = recipe;
    for (const [target, row] of Object.entries(bundles)) {
      if (target === 'host' && recipe.steps.some((id) => catalog.steps[id].native)) continue;
      row[ref] = (await compileBundle(recipe, target)).digest;
    }
  }
  const read = (name) => readText(new URL('../replay/' + name, import.meta.url));
  const scenario = validateCase(JSON.parse(read('late-score.json')));
  const hashes = {};
  for (const name of ['model.mjs', 'run.sh', 'transport.h', 'scoreboard.c', 'platform.c'])
    hashes[name] = createHash('sha256').update(read(name)).digest('hex');
  return { recipes, bundles, scenario, hashes };
}

export async function collectStudy(dir, sha256) {
  const meta = await verifyTargetCheck(dir, { sha256 });
  const names = ['manifest.json', ...meta.checks.filter((c) => c.sha256).map((c) => c.file)];
  const study = Object.fromEntries(names.map((name) => [name, readText(join(dir, name))]));
  for (const item of [
    { file: 'manifest.json', sha256: meta.manifestSha256 },
    ...meta.checks.filter((c) => c.sha256),
  ]) {
    if (createHash('sha256').update(study[item.file]).digest('hex') !== item.sha256)
      throw Error('Report changed while reading the campaign.');
  }
  return { study, pins: await resultPins() };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [dir, ...other] = process.argv.slice(2);
    if (!dir || other.length) throw Error('Usage: node scripts/results-data.mjs DIRECTORY | --check');
    if (dir === '--check') {
      const input = JSON.parse(
        readFileSync(new URL('../web/results-data.json', import.meta.url), 'utf8'),
      );
      if (!isDeepStrictEqual(input.pins, await resultPins()))
        throw Error('Rebuild pinned results after changing the runtime.');
      const { inspectResults } = await import('../web/results.mjs');
      const outcome = await inspectResults(input.study, input.pins);
      if (outcome.summary.status !== 'pass') throw Error('The embedded campaign must pass.');
      console.log('Verified embedded campaign and workflow pins.');
    } else console.log(JSON.stringify(await collectStudy(dir), null, 2));
  } catch (e) {
    console.error(e.message);
    process.exitCode = 2;
  }
}

import { fileURLToPath } from 'node:url';
import { resolve, join, dirname } from 'node:path';
import { writeFileSync, mkdirSync, readdirSync, lstatSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { listRecipes, listVersions, publishRecipe, validateRecipe, STEPS } from './registry.mjs';
import { listReviews, publishReview } from './reviews.mjs';
import { compileBundle, runHost } from './engine.mjs';
import { verifyReport, compareReports } from './evidence.mjs';

export const ROOT = fileURLToPath(new URL('../', import.meta.url));
export const TARGETS = ['host', 'x86_64', 'aarch64le'];

import { readSmall } from './files.mjs';
export { readSmall };

function safeDir(dir) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (!lstatSync(dir).isDirectory()) throw new Error('Local state must be a directory, not a symlink.');
}
function hasTool(cmd) {
  try {
    execFileSync('/bin/sh', ['-c', 'command -v "$1"', 'sh', cmd], { stdio: 'ignore', timeout: 2000 });
    return true;
  } catch {
    return false;
  }
}
export function environment() {
  return {
    platform: process.platform,
    arch: process.arch,
    node: process.version,
    compiler: hasTool('cc'),
    bash: hasTool('bash'),
    qcc: hasTool('qcc'),
    sdp: Boolean(process.env.QNX_HOST && process.env.QNX_TARGET),
    sshAlias: Boolean(process.env.QNXHUB_SSH),
  };
}

export function createHub({
  registry = join(ROOT, 'registry'),
  data = join(ROOT, '.hub-local'),
  reviews = join(dirname(registry), 'reviews'),
} = {}) {
  const env = environment();
  let active = false;
  const versions = (id) => {
    if (typeof id !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/.test(id))
      throw new Error('Invalid workflow ID.');
    return listVersions(id, registry);
  };
  function recipe(ref) {
    if (typeof ref !== 'string' || ref.split('@').length > 2) throw new Error('Use id or id@version.');
    const [id, v] = ref.split('@');
    const r = versions(id).find((r) => v === undefined || v === r.version);
    if (!r)
      throw new Error('No matching version in this checkout. Add the original recipe and try again.');
    return r;
  }
  const catalog = () => {
    const recipes = listRecipes(registry);
    return {
      recipes,
      reviews: listReviews(registry, reviews),
      versions: Object.fromEntries(recipes.map((r) => [r.id, versions(r.id)])),
      steps: STEPS,
      env,
    };
  };
  const review = (obj) => publishReview(obj, registry, reviews);
  const publish = (obj) => publishRecipe(validateRecipe(obj), registry);
  function history() {
    try {
      if (!lstatSync(data).isDirectory()) throw new Error('Unsafe history directory.');
    } catch (e) {
      if (e.code === 'ENOENT') return [];
      throw e;
    }
    const records = [];
    for (const file of readdirSync(data).sort().reverse()) {
      if (records.length >= 100) break;
      const parts = /^run-([0-9]+)-([0-9a-f-]{36})\.json$/.exec(file);
      if (!parts) continue;
      try {
        const { report, recipe, source, savedAt, key } = JSON.parse(readSmall(join(data, file)));
        if (
          parts[2] !== key ||
          !['preview', 'import'].includes(source) ||
          savedAt !== new Date(Number(parts[1])).toISOString() ||
          (source === 'preview' && report.target !== 'host')
        )
          continue;
        // Prior engine releases stay readable. Imports and comparisons perform
        // the additional digest check against the current compiler.
        const r = validateRecipe(recipe);
        records.push({
          report: verifyReport(report, r, report.target, report.digest),
          recipe: r,
          source,
          savedAt,
          key,
        });
      } catch {
        /* Ignore incomplete or inconsistent local records. */
      }
    }
    return records;
  }
  function save(report, r, source) {
    safeDir(data);
    const now = Date.now();
    const record = {
      report,
      recipe: r,
      source,
      savedAt: new Date(now).toISOString(),
      key: randomUUID(),
    };
    writeFileSync(
      join(data, 'run-' + now + '-' + record.key + '.json'),
      JSON.stringify(record) + '\n',
      { flag: 'wx', mode: 0o600 },
    );
    return record;
  }
  async function check(report, given) {
    if (!report || !TARGETS.includes(report.target))
      throw new Error('Provide a QNX Hub report with a known target.');
    const r = given ? validateRecipe(given) : recipe(report.recipeId + '@' + report.version);
    const { digest } = await compileBundle(r, report.target);
    return { recipe: r, report: verifyReport(report, r, report.target, digest) };
  }
  async function run(input) {
    if (active) throw new Error('One local preview is already running.');
    const r = validateRecipe(input);
    if (r.steps.some((id) => STEPS[id].native))
      throw new Error('This workflow needs QNX 8. Export a native bundle to run it.');
    active = true;
    try {
      const out = await runHost(r);
      if (out.target !== 'host') throw new Error('Unexpected host result.');
      return save((await check(out, r)).report, r, 'preview');
    } finally {
      active = false;
    }
  }
  async function ingest(report, given) {
    const checked = await check(report, given);
    return save(checked.report, checked.recipe, 'import');
  }
  async function compare(a, b) {
    const [first, second] = await Promise.all([check(a.report, a.recipe), check(b.report, b.recipe)]);
    return compareReports(first.report, second.report);
  }
  return {
    catalog,
    publish,
    review,
    recipe,
    history,
    run,
    check,
    ingest,
    compare,
    // Workflow-only checkouts do not carry the Raspberry Pi recording.
    async sampleHead() {
      const dir=join(dirname(resolve(registry)),'sample-releases');
      if(!lstatSync(dir,{throwIfNoEntry:false}))return null;
      const {repairStore}=await import('./repairs.mjs');
      const store=repairStore({registry:resolve(registry)});
      return store.hasReleases() ? (await store.read()).head : null;
    },
    registry: resolve(registry),
  };
}

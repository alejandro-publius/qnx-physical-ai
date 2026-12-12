import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { offlineKit } from '../scripts/offline-kit.mjs';
import { offlineRequest, archive } from '../web/portable.mjs';
import { compileBundle } from '../lib/engine.mjs';
import { replayBundle } from '../lib/replay-export.mjs';
import { zip } from '../lib/archive.mjs';
import { reduceCase } from '../replay/reduce.mjs';

const kit = await offlineKit();
const request = (path, data) => offlineRequest(kit, path, data);
const scenario = JSON.parse(readFileSync(new URL('../replay/late-score.json', import.meta.url)));
async function same(prefix, body, reference) {
  const bundle = await request(prefix + 'bundle', body);
  assert.deepEqual(bundle, reference);
  const file = await request(prefix + 'zip', body);
  assert.equal(file.type, 'application/zip');
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), zip(reference.files));
}

test('Offline Builder produces the same 26 ZIPs as the CLI, including manifests and workflow bytes', async () => {
  const { versions, steps } = await request('catalog');
  let count = 0;
  for (const recipe of Object.values(versions).flat()) {
    for (const target of ['host', 'x86_64', 'aarch64le']) {
      const body = { recipe, target };
      if (target === 'host' && recipe.steps.some((id) => steps[id].native)) {
        await assert.rejects(request('zip', body), /QNX/);
      } else {
        await same('', body, await compileBundle(recipe, target));
        count++;
      }
    }
  }
  assert.equal(count, 26);
});

test('Offline export handles custom data and reduced regressions without turning input into workflow text', async () => {
  const recipe = {
    ...kit.catalog.recipes[0],
    name: 'Custom 井 <textarea> " @DIGEST@',
    steps: ['shm', 'pipe'],
    budgetNs: { pipe: 520 },
  };
  await same('', { recipe, target: 'host' }, await compileBundle(recipe, 'host'));
  for (const input of [scenario, reduceCase(scenario).scenario]) {
    for (const consumer of ['scoreboard', 'platform']) {
      await same('replay/', { scenario: input, consumer }, replayBundle(input, consumer));
    }
  }
  await assert.rejects(
    request('zip', { recipe: { ...recipe, command: 'x' }, target: 'host' }),
    /Unknown/,
  );
  await assert.rejects(request('replay/zip', { scenario, consumer: 'other' }), /Unknown/);
  await assert.rejects(request('run', { recipe }), /local Hub/);
  assert.throws(() => archive({ '../a': 'x' }), /path/);
});

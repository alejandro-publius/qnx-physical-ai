import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { composeMatch, matchSources } from '../web/match.mjs';
import { listRecipes } from '../lib/registry.mjs';
import { compileBundle } from '../lib/engine.mjs';
import { createHub } from '../lib/hub.mjs';

test('source-derived workflow covers complementary APIs without including user code or path', async () => {
  const src = { path: 'private.c', text: 'clock_gettime(clock_id, &t); MsgSend(my_private_payload);' };
  const result = matchSources([src], listRecipes());
  assert.ok(result.matches[0].score < 100);
  const r = composeMatch(result);
  assert.deepEqual(r.steps, ['clock', 'ipc']);
  const bag = await compileBundle(r, 'x86_64');
  assert.doesNotMatch(JSON.stringify(bag), /private\.c|my_private_payload/);
  await assert.rejects(compileBundle(r, 'host'), /QNX/);
  assert.throws(() => composeMatch({ hits: [] }), /No supported/);
});

test('Git-backed review and recipe exchange preserves the exact release across checkouts', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'hub-share-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const copy = (name) =>
    createHub({ registry: join(root, name, 'registry'), data: join(root, name, 'history') });
  const a = copy('a'),
    b = copy('b');
  const r = a.publish(composeMatch(matchSources([{ path: 'a.c', text: 'pipe(p);' }], [])));
  const rev = a.review({
    workflow: r.id + '@' + r.version,
    reviewer: 'test-author',
    rating: 4,
    text: 'A test review only.',
  });
  assert.throws(() => b.review(rev));
  b.publish(JSON.parse(JSON.stringify(r)));
  b.review(JSON.parse(JSON.stringify(rev)));
  b.publish({ ...r, version: '1.1.0' });
  assert.deepEqual(b.catalog().reviews, [rev]);
  assert.equal(b.recipe(r.id).version, '1.1.0');
  assert.deepEqual(b.recipe(rev.workflow), r);
  assert.throws(() => b.review(rev));
});

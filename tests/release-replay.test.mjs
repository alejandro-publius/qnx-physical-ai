import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { once } from 'node:events';
import { hubServer } from '../lib/server.mjs';
import { releaseData, releaseKit } from '../lib/release.mjs';
import { validateRecipe } from '../lib/registry.mjs';
import { recordings } from '../runtime/replay/record.mjs';
import { replay } from '../runtime/replay/check.mjs';
import { study, candidate, display, timing, recipe, measure } from '../web/release/model.mjs';

test('the two published captures are distinct, with identical C binaries and sign replies', () => {
  const [a, b] = recordings();
  assert.notEqual(a.digest, b.digest);
  assert.notEqual(a.report.results[0].p99_ns, b.report.results[0].p99_ns);
  assert.deepEqual(a.legacy, [7, 8, 10, 12, 9, 13, 13, 14]);
  assert.deepEqual(a.fixed, [7, 8, 10, 12, 12, 13, 13, 14]);
  for (const field of ['capture', 'manifest', 'launch', 'serial']) {
    const copies = JSON.parse(readFileSync(new URL('../runtime/replay/boots.json', import.meta.url)));
    copies[1][field] += ' ';
    assert.throws(() => recordings(copies), /changed|differs/);
  }
});

test('smallest hidden fault preserves the divergence and recovers at the end', () => {
  const { events } = recordings()[0];
  const { sets, failing, masked, shortest } = study(events);
  assert.deepEqual([new Set(sets.map(s => s.indices.join())).size, failing, masked], [255, 96, 84]);
  assert.deepEqual(shortest.indices, [3, 4, 5]);
  assert.deepEqual(shortest.legacy, [12, 9, 13]);
  assert.deepEqual(shortest.fixed, [12, 12, 13]);
  assert.equal(sets.filter(s => s.rows.length < 3 && s.bad >= 0 && s.legacy.at(-1) === s.fixed.at(-1)).length, 0);
  // Newer generations can assign smaller platform numbers.
  assert.deepEqual(display([[1, 9, 30], [2, 1, 4], [2, 1, 7], [2, 2, 2]]), [30, 4, 4, 2]);
});

test('external reply verification catches an incorrect middle and rejects missing or extra data', () => {
  const { fixed, legacy } = recordings()[0];
  assert.equal(candidate(fixed.join('\r\n') + '\r\n', fixed).passed, true);
  assert.deepEqual(candidate(legacy.join('\n') + '\n', fixed),
    { passed: false, reply: 5, expected: 12, observed: 9 });
  for (const s of ['', '7\n8\n', fixed.join('\n'), fixed.join('\n') + '\n1\n',
    '07\n' + fixed.slice(1).join('\n') + '\n']) assert.throws(() => candidate(s, fixed), /Malformed/);
});

test('timing reports only what can be inferred from retained order statistics', () => {
  const row = recordings()[0].report.results[0];
  const range = n => { const { min, max } = timing(row, n); return [min, max]; };
  assert.deepEqual(range(row.max_ns), [0, 0]);
  assert.deepEqual(range(row.p99_ns), [1, 5]);
  assert.deepEqual(range(row.p99_ns - 1), [6, 250]);
  assert.deepEqual(range(row.p50_ns - 1), [251, 500]);
  assert.throws(() => timing({ ...row, p99_ns: row.max_ns + 1 }, 1));
  assert.throws(() => timing({ ...row, status: 'fail' }, 1));
  for (const n of [5000, 100000, 260000]) assert.deepEqual(validateRecipe(recipe(n)), recipe(n));
});

test('sensor settings distinguish count conversions', () => {
  const [a, b] = releaseData().light.map(measure);
  assert.equal(a.compatible, true);
  assert.equal(a.original, Math.floor(a.corrected));
  assert.deepEqual([b.compatible, b.original, b.corrected.toFixed(2)], [false, 188, '25.58']);
  assert.throws(() => measure({writes: [33], bytes: [0, 1]}));
});

test('host C executes the full and reduced sign and all twelve twin runs', () => {
  const { host } = replay();
  assert.equal(host.checkedSubsequences, 2);
  assert.equal(host.missedByFinalOnly, 2);
  for (const record of Object.values(host.devices))
    assert.deepEqual(record, { frames: 360, withheld: 38 });
});

test('the viewer exposes only verified records and a deterministic test kit', async t => {
  const app = hubServer();
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  t.after(() => app.close());
  const base = 'http://127.0.0.1:' + app.address().port;
  const html = await (await fetch(base + '/release.html')).text();
  const token = html.match(/name="hub-session" content="([a-f0-9]{48})"/)[1];
  const headers = { 'x-qnx-hub': token };
  for (const asset of ['release/view.css','release/model.mjs','release/view.mjs']) {
    assert.equal((await fetch(base + '/' + asset)).status, 200);
  }
  for (const endpoint of ['/api/replay','/api/replay/kit'])
    assert.equal((await fetch(base + endpoint)).status, 403);
  const result = await fetch(base + '/api/replay', { headers });
  const data = await result.json();
  assert.deepEqual(data, releaseData());
  assert.equal(data.twins.monitor.burst.held.filter(Boolean).length, 26);
  assert.equal(data.twins.monitor.incident.sample.expectedSource, 'B');
  assert.equal(data.twins.monitor.incident.sample.observedSource, 'A');
  assert.equal(data.twins.robot.clean.held.filter(Boolean).length, 0);
  const kit = await fetch(base + '/api/replay/kit', { headers });
  assert.equal(kit.headers.get('content-type'), 'application/zip');
  const bytes = Buffer.from(await kit.arrayBuffer());
  assert.deepEqual(bytes, releaseKit());
  assert.ok(!bytes.includes(token) && !bytes.includes('/Users/') && !bytes.includes('.hub-local'));
});

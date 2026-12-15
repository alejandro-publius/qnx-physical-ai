import assert from 'node:assert/strict';
import test from 'node:test';
import { ports } from '../web/port-catalog.mjs';
import { upstream } from '../web/port-upstream.mjs';

const integrationReport = 'https://github.com/qnx-ports/aports/pull/927';

test('each library links to pinned QNX sources or the original contributor report', () => {
  assert.deepEqual(Object.keys(upstream).sort(), ports.map(p => p.id).sort());
  for (const { id } of ports) {
    assert.ok(upstream[id].length);
    for (const item of upstream[id]) {
      assert.deepEqual(Object.keys(item).sort(), ['label', 'note', 'url']);
      assert.ok(item.label.trim() && item.note.trim());
      assert.doesNotMatch(item.label + item.note, /[<>]/);
      if (item.url === integrationReport) {
        assert.equal(id, 'sqlite');
        continue;
      }
      assert.match(item.url, /^https:\/\/github\.com\/qnx-ports\/(aports|build-files)\/blob\/[0-9a-f]{40}\/(core|extra|ports)\/[a-z]+\/(APKBUILD|test\.result|README\.md)#L\d+(-L\d+)?$/);
      assert.ok(item.url.includes('/' + id + '/'));
    }
  }
});

test('SQLite integration counts stay separate from the engine log and its unknown target', () => {
  const python = upstream.sqlite.find(row => row.url === integrationReport);
  assert.match(python.label, /sqlite-utils 4\.2\.2.*QNX 8\.0\.5/);
  assert.match(python.note, /1,592 passed.*16 skipped per CPU.*x86_64.*AArch64/);
  assert.match(python.note, /two.*files.*excluded.*engine version.*unknown/i);
  const engine = upstream.sqlite.find(row => row.url.includes('/test.result#'));
  assert.match(engine.label, /SQLite 3\.50\.0/);
  assert.match(engine.note, /46,391.*zero errors.*omits the OS and CPU/);
});

test('recipe notes match catalog revisions and describe limits on interpreting a build', () => {
  for (const { id, recipeUrl, revision } of ports) {
    if (id === 'zlib') continue;
    const recipe = upstream[id].find(row => row.url.startsWith(recipeUrl + '#'));
    assert.ok(recipe.label.includes(revision));
    assert.doesNotMatch(recipe.note, /passed|succeeded/i);
  }
  const exclusions = upstream.curl.find(row => row.label.includes('8.23.0-r0'));
  assert.match(exclusions.note, /762.*1140.*1173.*2072/);
  for (const id of ['zlib', 'libpng']) {
    const report = upstream[id].find(row => row.url.includes('/README.md#'));
    assert.match(report.note, /QNX Ports.*passed.*count.*target/);
  }
});

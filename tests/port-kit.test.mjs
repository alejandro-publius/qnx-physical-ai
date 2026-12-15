import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { portBaselines, portKit } from '../lib/port-kits.mjs';
import { recordedGuest } from '../ports/guest/recording.mjs';
import { ports } from '../web/port-catalog.mjs';
import { checkReport } from '../web/port-report.mjs';
import { testHub } from './helpers/http.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');

async function session({ send }) {
  const page = await send('/');
  assert.equal(page.statusCode, 200);
  return { 'x-qnx-hub': page.bytes.toString().match(/name="hub-session" content="([^"]+)"/)[1] };
}

test('port assets load directly and only catalog IDs resolve to kits', async t => {
  const hub = await testHub(t);
  for (const asset of ['ports.mjs', 'ports.css', 'port-batch.mjs', 'port-batch.css', 'port-upstream.mjs', 'port-catalog.mjs',
    'port-report.mjs', 'port-match.mjs', 'port-references.mjs', 'stream-check.mjs']) {
    const file = await hub.send('/' + asset);
    assert.equal(file.statusCode, 200, asset);
    assert.match(file.headers['content-type'], asset.endsWith('.css') ? /^text\/css/ : /^text\/javascript/);
    assert.deepEqual(file.bytes, readFileSync(new URL('../web/' + asset, import.meta.url)));
  }
  const headers = await session(hub);
  const bad = await hub.send('/api/ports/unknown', { headers });
  assert.equal(bad.statusCode, 400);
  assert.deepEqual(JSON.parse(bad.bytes), { error: 'Unknown library.' });
  assert.equal((await hub.send('/api/ports/control', { headers })).statusCode, 400);
  assert.equal((await hub.send('/api/ports/sqlite/probe.c', { headers })).statusCode, 404);
  assert.equal((await hub.send('/api/ports/sqlite/qnx.txt', { headers })).statusCode, 404);
});

test('batch baselines require a current session and pair host and QNX reports for the control and four libraries', async t => {
  const hub = await testHub(t);
  const path = '/api/port-baselines';
  const headers = await session(hub);
  const stale = await session(await testHub(t));
  assert.equal((await hub.send(path)).statusCode, 403);
  assert.equal((await hub.send(path, { headers: stale })).statusCode, 403);
  assert.equal((await hub.send(path, { headers: { ...headers, 'content-type': 'application/json' }, body: '{}' })).statusCode, 404);

  const response = await hub.send(path, { headers });
  assert.equal(response.statusCode, 200);
  assert.match(response.headers['content-type'], /^application\/json/);
  assert.equal(response.headers['cache-control'], 'no-store');
  const read = file => readFileSync(new URL('../ports/' + file, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const { reports, summary } = recordedGuest();
  const expected = [{ id: 'control', name: 'Runner control' }, ...ports].map(({ id, name }) => ({
    id, name, host: read(id + '/host.txt'), qnx: reports[id], digest: sha(read('runner.c') + '\0' + read(id + '/probe.c')),
  }));
  assert.deepEqual(portBaselines(), expected);
  assert.deepEqual(JSON.parse(response.bytes), expected);
  for (const { id, digest, host, qnx } of expected) {
    const record = summary.probes.find(p => p.id === id);
    const result = checkReport(id, digest, qnx, 'qnx-x86_64');
    assert.equal(sha(qnx), record.reportSha256);
    assert.equal(result.version, record.version);
    assert.deepEqual(result.rows, checkReport(id, digest, host, 'host').rows);
    assert.throws(() => checkReport(id, digest, qnx.replace('status=', 'status=wrong_'), 'qnx-x86_64'), /Unexpected result/);
  }
});

test('each kit requires the current session and independently verifies both reports after extraction', async t => {
  const hub = await testHub(t);
  const headers = await session(hub);
  const stale = await session(await testHub(t));
  const { reports } = recordedGuest();
  for (const id of ['sqlite', 'zlib', 'libpng', 'curl']) {
    const path = '/api/ports/' + id;
    assert.equal((await hub.send(path)).statusCode, 403, id);
    assert.equal((await hub.send(path, { headers: stale })).statusCode, 403, id);
    const response = await hub.send(path, { headers });
    assert.equal(response.statusCode, 200, id);
    const kit = JSON.parse(response.bytes);
    assert.deepEqual(kit, portKit(id));
    assert.deepEqual(Object.keys(kit).sort(), ['archive', 'digest', 'host', 'probe', 'qnx', 'sha256']);
    assert.equal(kit.qnx, reports[id]);
    const zip = Buffer.from(kit.archive, 'base64');
    assert.equal(sha(zip), kit.sha256);

    const cwd = mkdtempSync(join(tmpdir(), 'hub-kit-' + id + '-'));
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    writeFileSync(join(cwd, 'kit.zip'), zip);
    const files = ['README.md', 'LICENSE', 'ports/check.mjs', 'web/port-report.mjs', 'ports/runner.c',
      `ports/${id}/probe.c`, `ports/${id}/host.txt`, `ports/${id}/qnx.txt`, `ports/${id}/README.md`].sort();
    const list = execFileSync('unzip', ['-Z1', 'kit.zip'], { cwd, encoding: 'utf8' });
    assert.deepEqual(list.trimEnd().split('\n').sort(), [...files, 'SHA256SUMS'].sort());
    execFileSync('unzip', ['-q', 'kit.zip'], { cwd });
    const read = name => readFileSync(join(cwd, name));
    assert.equal(read('SHA256SUMS').toString(), files.map(f => sha(read(f)) + '  ' + f + '\n').join(''));
    assert.equal(read(`ports/${id}/probe.c`).toString(), kit.probe);
    const notes = read('README.md').toString();
    for (const [file, target, wrong] of [['host', 'host', 'qnx-x86_64'], ['qnx', 'qnx-x86_64', 'host']]) {
      const name = `ports/${id}/${file}.txt`;
      assert.equal(read(name).toString(), kit[file]);
      const result = checkReport(id, kit.digest, kit[file], target);
      assert.ok(notes.includes(`| ${result.system} ${result.release} ${result.arch} | ${result.version} | ${result.rows.length} |`));
      const args = ['ports/check.mjs', id, '--verify', name, '--require'];
      assert.ok(notes.includes(['node', ...args, target].join(' ')));
      const verify = required => spawnSync(process.execPath, [...args, required],
        { cwd, env: { PATH: '' }, encoding: 'utf8', timeout: 10000 });
      const accepted = verify(target);
      assert.equal(accepted.status, 0, accepted.stderr);
      assert.ok(accepted.stdout.includes(kit.digest), id);
      const rejected = verify(wrong);
      assert.equal(rejected.status, 1);
      assert.ok(rejected.stderr.includes('Expected ' + wrong));
    }
  }
});

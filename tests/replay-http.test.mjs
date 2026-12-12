import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';
import { zip } from '../lib/archive.mjs';
import { replayBundle } from '../lib/replay-export.mjs';
import { hubServer } from '../lib/server.mjs';

// Exercise the real handler without opening a socket. Only the HTTP transport is simulated.
async function session(t) {
  const data = mkdtempSync(join(tmpdir(), 'replay http-'));
  t.after(() => rmSync(data, { recursive: true, force: true }));
  const server = hubServer({ data });
  const host = '127.0.0.1:4173';

  async function request(url, { body, headers, status = 200 } = {}) {
    const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
    req.method = body === undefined ? 'GET' : 'POST';
    req.url = url;
    req.socket = { localPort: 4173 };
    req.headers = {
      host, origin: 'http://' + host, 'sec-fetch-site': 'same-origin',
      'content-type': 'application/json', ...headers,
    };
    const { promise, resolve } = Promise.withResolvers();
    const response = {
      headers: {},
      setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
      writeHead(code, fields) {
        this.status = code;
        for (const [name, value] of Object.entries(fields)) this.setHeader(name, value);
      },
      end(bytes) { resolve(Buffer.from(bytes)); },
    };
    assert.equal(server.emit('request', req, response), true);
    const bytes = await promise;
    assert.equal(response.status, status, url + ' ' + bytes.toString('utf8', 0, 200));
    const type = response.headers['content-type'].split(';')[0];
    const json = type === 'application/json' ? JSON.parse(bytes.toString()) : undefined;
    if (status >= 400) assert.ok(json.error);
    return { bytes, type, headers: response.headers, json };
  }

  const home = await request('/');
  const key = home.bytes.toString().match(/name="hub-session" content="([a-f0-9]{48})"/)?.[1];
  assert.ok(key);
  const api = (route, body, status = 200) =>
    request('/api/replay/' + route, { body, status, headers: { 'x-qnx-hub': key } });
  return { request, api, key };
}

test('Replay browser assets are served with the right media types and no session key', async t => {
  const { request, key } = await session(t);
  for (const [path, type] of [
    ['/replay.mjs', 'text/javascript'], ['/replay.css', 'text/css'],
    ['/replay/model.mjs', 'text/javascript'], ['/replay/transport.h', 'text/plain'],
    ['/replay/late-score.json', 'application/json'],
  ]) {
    const asset = await request(path);
    assert.equal(asset.type, type);
    assert.ok(asset.bytes.length > 0);
    assert.equal(asset.bytes.includes(key), false);
  }
  await request('/replay/evidence.mjs', { status: 403 });
});

test('Replay requires the current local session and keeps imported pairs distinct from host runs', async t => {
  const { request, api, key } = await session(t);
  const { json: scenario } = await request('/replay/late-score.json');
  const body = { scenario, consumer: 'scoreboard' };
  await request('/api/replay/run', { body, status: 403 });
  await request('/api/replay/history', { headers: { 'x-qnx-hub': 'stale' }, status: 403 });
  await request('/api/replay/run', {
    body, headers: { 'x-qnx-hub': key, origin: 'http://localhost:8888' }, status: 403,
  });
  await api('run', { ...body, target: 'x86_64' }, 400);
  assert.deepEqual((await api('history')).json, []);

  const { json: preview } = await api('run', body);
  const { legacy, fixed } = preview;
  assert.equal(preview.source, 'preview');
  assert.equal(legacy.firstMismatch, 5);
  assert.equal(legacy.actual[4], 9);
  assert.equal(fixed.actual[4], 12);
  assert.equal(fixed.passed, true);
  await api('import', { legacy: { ...legacy, passed: true }, fixed }, 400);
  const { json: imported } = await api('import', { legacy, fixed }, 201);
  assert.equal(imported.source, 'import');
  assert.notEqual(imported.key, preview.key);
  assert.deepEqual((await api('history')).json, [imported, preview]);
  const existingRuns = await request('/api/history', { headers: { 'x-qnx-hub': key } });
  assert.deepEqual(existingRuns.json, []);
});

test('Replay export serves a workflow preview and the matching portable ZIP', async t => {
  const { request, api } = await session(t);
  const { json: scenario } = await request('/replay/late-score.json');
  const body = { scenario, consumer: 'platform' };
  const { digest, workflow, files } = replayBundle(scenario, body.consumer);
  assert.deepEqual((await api('bundle', body)).json, { digest, workflow });
  const archive = await api('zip', body);
  assert.equal(archive.type, 'application/zip');
  assert.equal(archive.headers['content-disposition'], 'attachment; filename="qnx-replay.zip"');
  assert.equal(Number(archive.headers['content-length']), archive.bytes.length);
  assert.deepEqual(archive.bytes, zip(files));
  await api('zip', { ...body, consumer: 'unknown' }, 400);
  assert.deepEqual((await api('history')).json, []);
});

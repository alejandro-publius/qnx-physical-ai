import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request } from 'node:http';
import { duplexPair } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import { hubServer } from '../../lib/server.mjs';

const transport = process.env.QNX_HUB_TEST_HTTP ?? 'loopback';
assert.ok(['loopback', 'memory'].includes(transport), 'QNX_HUB_TEST_HTTP must be loopback or memory');
export const inMemory = transport === 'memory';
const hostname = '127.0.0.1';
let nextTestPort = 4173;

export async function testHub(t, server = hubServer()) {
  if (!inMemory) {
    server.listen(0, hostname);
    await once(server, 'listening');
    t.after(() => new Promise((resolve) => server.close(resolve)));
    return hubClient(server.address().port);
  }

  // Give each Hub a distinct origin for the session checks. No port is opened.
  const port = nextTestPort++;
  t.diagnostic('HTTP over in-memory streams, no TCP listener');
  t.after(() => assert.equal(server.listening, false));
  return hubClient(port, () => {
    const [client, peer] = duplexPair();
    peer.localPort = port;
    server.emit('connection', peer);
    return client;
  });
}

// A separately launched CLI server uses the same loopback client.
export function hubClient(port, createConnection) {
  const base = 'http://' + hostname + ':' + port;

  async function send(path, { headers, body, method = body === undefined ? 'GET' : 'POST' } = {}) {
    const req = request({
      hostname, port, path, headers, method,
      // agent: false would select a real socket even with createConnection.
      ...(createConnection ? { createConnection } : { agent: false }),
      signal: AbortSignal.timeout(90_000),
    });
    const response = once(req, 'response');
    req.end(body);
    const [res] = await response;
    return { statusCode: res.statusCode, headers: res.headers, bytes: await buffer(res) };
  }

  // Only the page tests use fetch. Keep native fetch for real loopback runs.
  async function memoryFetch(url, init) {
    const { origin, pathname, search } = new URL(url);
    assert.equal(origin, base);
    const { statusCode, headers, bytes } = await send(pathname + search, init);
    return new Response(bytes, { status: statusCode, headers });
  }

  return { base, port, send, fetch: createConnection ? memoryFetch : globalThis.fetch };
}

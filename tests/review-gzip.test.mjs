import test from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { reviewGzip } from '../scripts/review-gzip.mjs';

test('the reviewer has a stable gzip encoding across Node distributions', () => {
  const sample = 'QNX Hub · replay\n'.repeat(158);
  const packed = reviewGzip(sample);
  assert.equal(createHash('sha256').update(packed).digest('hex'),
    'aae3d8f13c8b5fa14379e02f37051284e5db3c2a11909194211dc6124fb3275c');
  assert.equal(gunzipSync(packed).toString(),sample);
});

test('fixed codes preserve literal bytes, partial prefixes, repeated matches and window boundaries', () => {
  const random = Buffer.concat(Array.from({length:1100},(_,i)=>
    createHash('sha256').update(String(i)).digest()));
  const cases = [Buffer.alloc(0),Buffer.from([0]),Buffer.from([255,128]),
    Buffer.from(Array.from({length:256},(_,i)=>i)),Buffer.alloc(66000,255),random];
  for (const length of [3,10,11,18,34,66,130,226,227,257,258,259,32767,32768,32769]) {
    const block = random.subarray(0,length);
    cases.push(Buffer.concat([block,block,block]));
  }
  for (const bytes of cases) assert.deepEqual(gunzipSync(reviewGzip(bytes)),bytes);
});

test('offline payloads include the edit matrix and C kit and round-trip without byte changes', () => {
  const html = readFileSync(new URL('../QNX-Hub-Review.html',import.meta.url),'utf8');
  const packets = [...html.matchAll(/'(H4sIA[A-Za-z0-9+/=]+)'/g)];
  assert.equal(packets.length,14);
  const decoded=packets.map(([,body])=>gunzipSync(Buffer.from(body,'base64')));
  assert.ok(decoded.some(data=>data.includes('"hub.guard/1"')));
  assert.ok(decoded.some(data=>data.includes('challenge.c')&&data.includes('check.c')));
  assert.ok(decoded.some(data=>data.includes('motorkit/host.json')&&data.includes('motorkit/callers.patch')));
  assert.equal(packets.filter(([,body])=>gunzipSync(Buffer.from(body,'base64')).includes('name="hub-request" content="@@REQUEST@@"')).length,1);
  for (const [,body] of packets) {
    const packed = Buffer.from(body,'base64');
    assert.ok(reviewGzip(gunzipSync(packed)).equals(packed));
  }
});

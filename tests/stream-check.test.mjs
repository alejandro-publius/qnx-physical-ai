import assert from "node:assert/strict";
import test from "node:test";
import { checkStream, mountStreamCheck } from "../web/stream-check.mjs";

test("the captured zlib stream decodes to exactly the C probe's three rows", async () => {
  assert.deepEqual(await checkStream("valid"), {
    inputBytes: 29, stagedBytes: 18, finished: true, accepted: true,
    deliveredBytes: 18, delivered: "0,210\n1,211\n2,212\n",
  });
});

test("all 28 incomplete prefixes withhold every byte, even near the checksum", async () => {
  const first = await checkStream("truncated");
  assert.equal(first.inputBytes, 19);
  assert.ok(first.stagedBytes <= 12);
  for (let cut = 1; cut < 29; cut++) {
    const batch = await checkStream("truncated", cut);
    assert.equal(batch.inputBytes, cut);
    assert.equal(batch.accepted, false, "cut " + cut);
    assert.equal(batch.deliveredBytes, 0);
    assert.equal(batch.delivered, "");
  }
});

test("a changed checksum rejects the full input without damaging the next run", async () => {
  const broken = await checkStream("corrupt_tail");
  assert.equal(broken.inputBytes, 29);
  assert.equal(broken.finished, false);
  assert.equal(broken.accepted, false);
  assert.equal(broken.deliveredBytes, 0);
  assert.equal(broken.delivered, "");
  assert.equal((await checkStream("valid")).deliveredBytes, 18);
});

test("invalid selections are refused and unsupported browsers receive a fallback", async () => {
  await assert.rejects(checkStream("unknown"), TypeError);
  for (const offset of [0, -1, 1.5, 29, Infinity, "19"]) {
    await assert.rejects(checkStream("truncated", offset), RangeError);
  }
  const root = {};
  const saved = globalThis.DecompressionStream;
  try {
    globalThis.DecompressionStream = undefined;
    mountStreamCheck(root);
    assert.match(root.textContent, /browser with deflate decompression/);
  } finally {
    globalThis.DecompressionStream = saved;
  }
});

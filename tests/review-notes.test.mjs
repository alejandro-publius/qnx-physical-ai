import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { DEFAULT_CASE } from '../lab/bench.mjs';
import { DEFAULT_LINE } from '../web/line.mjs';
import { makeItem, buildPack } from '../web/pack.mjs';
import { propose } from '../web/proposal.mjs';
import {
  REVIEW_SCHEMA,
  addNote,
  verifyReview,
  readReviewFiles,
  mergeReviews,
  reviewThreads,
  reviewStore,
} from '../web/review-notes.mjs';

const before = await makeItem(DEFAULT_CASE);
const after = await makeItem({ ...DEFAULT_CASE, stuck: DEFAULT_CASE.stuck === 'off' ? 'on' : 'off' });
const shared = await makeItem(DEFAULT_LINE);
const pack = (item) =>
  buildPack({ title: 'Display', author: 'Tester', notes: '', items: [item, shared] });
const base = await pack(before);
const head = await pack(after);
const revision = (summary) => propose({ base, head, author: 'Sky', summary });
const proposal = await revision('Switch the stuck segment.');
const date = '2026-10-11T18:19:20.000Z';
const target = { side: 'head', sha256: after.sha256 };
const draft = { action: 'comment', reviewer: 'River', body: 'Check digit 1.', target, thread: null };
const first = await addNote(proposal, null, draft, date);
const thread = first.events[0].sha256;
const respond = (review, action, body = '') =>
  addNote(proposal, review, { action, reviewer: 'Sky', body, target: null, thread }, date);
const sha = (obj) => createHash('sha256').update(JSON.stringify(obj)).digest('hex');

// Exercise structural checks independently of accidental checksum errors.
function reseal({ sha256, ...review }, entries = true) {
  if (entries) {
    review.events = review.events.map(({ sha256, ...entry }) => ({
      ...entry,
      sha256: sha({ proposalSha256: review.proposalSha256, ...entry }),
    }));
  }
  return { ...review, sha256: sha(review) };
}

test('reviews bind the full proposal, side, exact item and self-reported decision', async () => {
  assert.equal(first.schema, REVIEW_SCHEMA);
  assert.equal(first.proposalSha256, proposal.sha256);
  assert.deepEqual(reseal(first), first);
  const approval = await addNote(proposal, first, {
    ...draft,
    action: 'approve',
    body: '',
    target: null,
  });
  const review = await addNote(proposal, approval, {
    ...draft,
    action: 'request-changes',
    target: { side: 'base', sha256: before.sha256 },
    body: 'Check <script> as text.\nRepeat the test.',
  });
  assert.equal(reviewThreads(review).length, 3);
  assert.deepEqual(await verifyReview(proposal, JSON.stringify(review, null, 2)), review);
  const reverse = (record) => Object.fromEntries(Object.entries(record).reverse());
  assert.deepEqual(
    await verifyReview(proposal, reverse({ ...review, events: review.events.map(reverse) })),
    review,
  );
  assert.equal(first.events.length, 1);
  const anchored = (side) =>
    addNote(proposal, null, { ...draft, target: { side, sha256: shared.sha256 } }, date);
  const [left, right] = await Promise.all(['base', 'head'].map(anchored));
  assert.notEqual(left.events[0].sha256, right.events[0].sha256);
  assert.equal((await mergeReviews(proposal, [left, right])).events.length, 2);
});

test('stale proposals, edited notes, targets, histories and envelope digests fail independently', async () => {
  const edited = await revision('Same packs, new revision.');
  await assert.rejects(verifyReview(edited, first), /different proposal/);
  await assert.rejects(verifyReview({ ...proposal, author: 'Changed' }, first), /Proposal checksum/);
  await assert.rejects(
    verifyReview({ ...proposal, head: { ...head, items: [before] } }, first),
    /Pack checksum/,
  );
  const retargeted = reseal({ ...first, proposalSha256: edited.sha256 }, false);
  await assert.rejects(verifyReview(edited, retargeted), /entry checksum/);
  await assert.rejects(
    verifyReview(proposal, { ...first, sha256: '0'.repeat(64) }),
    /Review checksum/,
  );
  for (const patch of [
    { body: 'Changed' },
    { reviewer: 'Someone else' },
    { target: null },
    { action: 'approve' },
  ]) {
    const changed = reseal({ ...first, events: [{ ...first.events[0], ...patch }] }, false);
    await assert.rejects(verifyReview(proposal, changed), /entry checksum/);
  }
  for (const patch of [
    { side: 'base', sha256: after.sha256 },
    { side: 'head', sha256: before.sha256 },
    { side: 'head', sha256: '0'.repeat(64) },
    { ...target, side: '__proto__' },
    { ...target, index: 0 },
  ]) {
    const changed = reseal({ ...first, events: [{ ...first.events[0], target: patch }] });
    await assert.rejects(verifyReview(proposal, changed), /review target/i);
  }
  const broken = await respond(first, 'reply', 'I checked.');
  broken.events[0].body = 'Changed';
  await assert.rejects(verifyReview(proposal, reseal(broken)), /Missing parent/);
});

test('merges are deterministic and idempotent across branches, replies, resolve and reopen', async () => {
  const resolved = await respond(first, 'resolve');
  assert.equal(reviewThreads(resolved)[0].resolved, true);
  await assert.rejects(respond(resolved, 'resolve'), /transition/);
  await assert.rejects(respond(resolved, 'reply', 'Test'), /Reopen/);
  await assert.rejects(respond(first, 'reopen'), /transition/);
  const reply = await respond(first, 'reply', 'Still happening.');
  const responses = await mergeReviews(proposal, [reply, resolved, first, resolved]);
  assert.deepEqual(responses, await mergeReviews(proposal, [resolved, reply]));
  assert.equal(responses.events.length, 3);
  assert.equal(reviewThreads(responses)[0].resolved, false);
  const done = await respond(responses, 'resolve');
  assert.equal(done.events.at(-1).parents.length, 2);
  assert.equal(reviewThreads(done)[0].resolved, true);
  const again = await respond(done, 'reopen');
  assert.equal(reviewThreads(again)[0].resolved, false);
  assert.deepEqual(await mergeReviews(proposal, [first, done, again, responses]), again);
  assert.deepEqual(await verifyReview(proposal, again), again);
  await assert.rejects(mergeReviews(proposal, [first, { ...reply, sha256: 'wrong' }]), /checksum/);
  assert.deepEqual(await verifyReview(proposal, first), first);
});

test('reject even rehashed cross-thread replies, redundant ancestors and invalid transitions', async () => {
  const second = await addNote(proposal, first, { ...draft, body: 'Another question.' });
  const replied = await respond(second, 'reply', 'Yes.');
  const response = replied.events.at(-1);
  const replace = (patch) =>
    reseal({ ...replied, events: [...second.events, { ...response, ...patch }] });
  const parents = second.events.map((event) => event.sha256).sort();
  await assert.rejects(verifyReview(proposal, replace({ parents })), /mixed review/);
  await assert.rejects(
    verifyReview(proposal, replace({ parents: [thread, thread] })),
    /duplicate review/,
  );
  await assert.rejects(verifyReview(proposal, replace({ target: null })), /change the review target/);
  await assert.rejects(verifyReview(proposal, replace({ body: '', action: 'reopen' })), /transition/);
  const redundant = await respond(replied, 'resolve');
  redundant.events.at(-1).parents = [thread, response.sha256].sort();
  await assert.rejects(verifyReview(proposal, reseal(redundant)), /Redundant/);
  await assert.rejects(
    verifyReview(proposal, { ...replied, events: replied.events.slice().reverse() }),
    /Missing/,
  );
  await assert.rejects(
    verifyReview(proposal, { ...first, events: [...first.events, ...first.events] }),
    /Duplicate/,
  );
});

test('untrusted JSON is bounded, plain and accessor-free', async () => {
  for (const patch of [
    { reviewer: '' },
    { reviewer: 'x'.repeat(65) },
    { reviewer: '\n' },
    { reviewer: 'Alex\u202e!' },
    { body: ' ' },
    { body: '' },
    { body: 'x'.repeat(2001) },
    { body: 'Bad\u0000' },
    { action: 'toString' },
    { action: 'reply' },
    { thread: 'missing' },
    { extra: true },
  ])
    await assert.rejects(addNote(proposal, null, { ...draft, ...patch }, date));
  await assert.rejects(addNote(proposal, null, draft, '2026-02-30T00:00:00.000Z'), /timestamp/);
  for (const input of [
    null,
    'bad json',
    'é'.repeat(132000),
    {},
    { ...first, schema: 'other' },
    { ...first, extra: 1 },
    { ...first, events: [] },
    { ...first, events: new Array(2) },
    { ...first, events: Array(201).fill(first.events[0]) },
    { ...first, events: [{ ...first.events[0], file: 'unknown' }] },
  ])
    await assert.rejects(verifyReview(proposal, input));
  let accessed = false;
  const getter = {
    get() {
      accessed = true;
    },
    enumerable: true,
  };
  const events = Object.defineProperty([...first.events], 0, getter);
  await assert.rejects(verifyReview(proposal, { ...first, events }));
  const entry = Object.defineProperty({ ...first.events[0] }, 'body', getter);
  await assert.rejects(verifyReview(proposal, { ...first, events: [entry] }));
  assert.equal(accessed, false);
});

test('storage merges other tab updates, isolates proposals and preserves invalid data', async () => {
  const data = new Map();
  const storage = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
  };
  const a = await reviewStore(proposal, storage);
  const b = await reviewStore(proposal, storage);
  await a.save(first);
  const independent = await addNote(proposal, null, { ...draft, body: 'Another question.' });
  await b.save(independent);
  assert.equal(b.warning, '');
  assert.deepEqual(
    (await reviewStore(proposal, storage)).review,
    await mergeReviews(proposal, [first, independent]),
  );
  assert.equal((await reviewStore(await revision('Other.'), storage)).review, null);
  await assert.rejects(a.save({ ...first, sha256: 'wrong' }), /checksum/);
  assert.deepEqual(a.review, first);
  const [key] = data.keys();
  data.set(key, 'damaged');
  const blocked = await reviewStore(proposal, storage);
  assert.equal(blocked.review, null);
  assert.match(blocked.warning, /untouched/);
  await blocked.save(first);
  assert.equal(data.get(key), 'damaged');
  assert.deepEqual((await reviewStore(proposal, storage)).review, first);
});

test('unavailable storage keeps edits in this page with an export warning', async () => {
  const denied = {
    getItem: () => null,
    setItem: () => {
      throw Error('Quota exceeded');
    },
  };
  const other = await revision('Blocked storage.');
  const store = await reviewStore(other, denied);
  const review = await addNote(other, null, draft);
  await store.save(review);
  assert.match(store.warning, /Export/);
  assert.deepEqual((await reviewStore(other, denied)).review, review);
});

test('file batches reject stale, invalid, oversized or malformed inputs as a unit', async () => {
  const file = (value) => new File([JSON.stringify(value, null, 2)], 'notes.review.json');
  const reply = await respond(first, 'reply', 'Checked twice.');
  const other = await revision('A different proposal.');
  const stale = await addNote(other, null, draft);
  assert.deepEqual(await readReviewFiles(proposal, [file(first), file(reply), file(first)]), reply);
  await assert.rejects(readReviewFiles(proposal, [file(reply), file(stale)]), /different proposal/);
  await assert.rejects(
    readReviewFiles(proposal, [file(reply), new File(['{'], 'bad.json')]),
    /valid review JSON/,
  );
  await assert.rejects(
    readReviewFiles(proposal, [new File([new Uint8Array([255])], 'broken.json')]),
    /UTF-8/,
  );
  await assert.rejects(
    readReviewFiles(proposal, [new File([' '.repeat(262145)], 'large.json')]),
    /256 KiB/,
  );
  await assert.rejects(readReviewFiles(proposal, Array(9).fill(file(first))), /8 reviews/);
  await assert.rejects(
    readReviewFiles(proposal, Array(5).fill(new File([' '.repeat(262144)], 'full.json'))),
    /1 MiB/,
  );
});

import assert from 'node:assert/strict';
import {
  existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { publishRecipe } from '../lib/registry.mjs';
import { listReviews, publishReview, validateReview } from '../lib/reviews.mjs';

function review(changes = {}) {
  return { workflow: 'test-probe@1.0.0', reviewer: 'test-1', rating: 3, text: 'Test note.', ...changes };
}

function workspace(t) {
  const root = mkdtempSync(join(tmpdir(), 'qnx-reviews-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const registry = join(root, 'registry');
  for (const version of ['1.0.0', '1.1.0']) {
    publishRecipe({
      id: 'test-probe', name: 'Timing test', version, author: 'Test suite',
      description: 'Test clock.', category: 'Timing', steps: ['clock'],
    }, registry);
  }
  return { root, registry, reviews: join(root, 'reviews') };
}

test('review validation normalizes multiline notes and accepts only plain data', () => {
  const input = review({ text: '  First note.\r\nSecond note.  ' });
  assert.deepEqual(validateReview(input), review({ text: 'First note.\nSecond note.' }));
  for (const invalid of [null, [], Object.create(input), review({ extra: true }), review({ ['__proto__']: {} })]) {
    assert.throws(() => validateReview(invalid), /Review/);
  }
  for (const key of Object.keys(input)) {
    const record = review();
    delete record[key];
    assert.throws(() => validateReview(record), new RegExp(key));
  }
  Object.defineProperty(input, 'text', { get: () => assert.fail('getter invoked') });
  assert.throws(() => validateReview(input), /plain JSON/);
});

test('workflow references and reviewer handles cannot introduce unsafe or ambiguous paths', () => {
  for (const workflow of [
    'a', '../a@1.0.0', 'A@1.0.0', 'a--b@1.0.0', 'a@latest', 'a@1.00.0', 'a@1.0.0@',
    'a@9007199254740992.0.0', 'a@1.0.0/../b', 'a'.repeat(65) + '@1.0.0', null,
  ]) assert.throws(() => validateReview(review({ workflow })), /workflow/);
  for (const reviewer of [
    '', 'x'.repeat(40), 'A', '../x', 'x/y', 'x\\y', '@x', 'x--y', 'x-', '-x', '__proto__', 42,
  ]) assert.throws(() => validateReview(review({ reviewer })), /reviewer/);
  for (const reviewer of ['a', '1', 'unit-test-01', 'x'.repeat(39)]) {
    assert.equal(validateReview(review({ reviewer })).reviewer, reviewer);
  }
});

test('ratings are integers from 1 to 5 and notes have 1 to 600 characters', () => {
  for (const rating of [0, 6, 3.5, '4', true, null, NaN]) {
    assert.throws(() => validateReview(review({ rating })), /rating/);
  }
  for (const text of [null, '', ' \n ', '\0', 'a\u202eb', '\ud800', 'a'.repeat(601)]) {
    assert.throws(() => validateReview(review({ text })), /text/);
  }
  for (const rating of [1, 5]) {
    const valid = review({ rating, text: 'x'.repeat(600) });
    assert.deepEqual(validateReview(valid), valid);
  }
});

test('empty lists and rejected publications leave the checkout untouched', t => {
  const { registry, reviews } = workspace(t);
  assert.deepEqual(listReviews(registry, reviews), []);
  for (const workflow of ['missing@1.0.0', 'test-probe@2.0.0']) {
    assert.throws(() => publishReview(review({ workflow }), registry, reviews), /No published workflow/);
  }
  assert.throws(() => publishReview(review({ text: '' }), registry, reviews), /text/);
  assert.equal(existsSync(reviews), false);
});

test('one immutable review per handle and release, including earlier workflow releases', t => {
  const { registry, reviews } = workspace(t);
  const later = review({ workflow: 'test-probe@1.1.0' });
  const other = review({ reviewer: 'test-2' });
  publishReview(later, registry, reviews);
  publishReview(other, registry, reviews);
  const first = publishReview(review({ text: '  Test note.  ' }), registry);
  assert.deepEqual(first, review());
  assert.throws(() => publishReview(review({ rating: 1 }), registry, reviews), /already exists/);
  const folder = join(reviews, 'test-probe', '1.0.0');
  assert.deepEqual(readdirSync(folder).sort(), ['test-1.json', 'test-2.json']);
  assert.equal(readFileSync(join(folder, 'test-1.json'), 'utf8'), JSON.stringify(first, null, 2) + '\n');
  writeFileSync(join(folder, '.publish-leftover.tmp'), 'partial');
  writeFileSync(join(reviews, 'README.md'), 'Notes');
  assert.deepEqual(listReviews(registry, reviews), [first, other, later]);
});

test('listing catches invalid JSON, mismatched paths and removed registry releases', t => {
  const { registry, reviews } = workspace(t);
  publishReview(review(), registry, reviews);
  const file = join(reviews, 'test-probe', '1.0.0', 'test-1.json');
  for (const content of [
    '{', ' '.repeat(131073), JSON.stringify(review({ rating: -1 })),
    JSON.stringify(review({ reviewer: 'test-2' })), JSON.stringify(review({ workflow: 'test-probe@1.1.0' })),
  ]) {
    writeFileSync(file, content);
    assert.throws(() => listReviews(registry, reviews), /test-probe\/1\.0\.0\/test-1\.json/);
  }
  writeFileSync(file, JSON.stringify(review()));
  rmSync(join(registry, 'test-probe', '1.0.0.json'));
  assert.throws(() => listReviews(registry, reviews), /test-probe@1\.0\.0/);
});

test('reading and publishing reject symlinks at every review path component', t => {
  const { root, registry } = workspace(t);
  const outside = join(root, 'outside');
  mkdirSync(outside);
  const target = join(outside, 'file');
  writeFileSync(target, 'unchanged');
  const components = ['test-probe', '1.0.0', 'test-1.json'];
  for (let depth = 0; depth <= components.length; depth++) {
    const reviews = join(root, 'reviews-' + depth);
    const path = join(reviews, ...components.slice(0, depth));
    mkdirSync(dirname(path), { recursive: true });
    symlinkSync(depth === components.length ? target : outside, path);
    assert.throws(() => listReviews(registry, reviews), /symlinks/i);
    assert.throws(() => publishReview(review(), registry, reviews), /symlinks|already exists/i);
  }
  assert.deepEqual(readdirSync(outside), ['file']);
  assert.equal(readFileSync(target, 'utf8'), 'unchanged');
});

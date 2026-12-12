import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { CHROMOSOMES, interval, bedGraph } from '../genome/coordinates.mjs';

function tiles(value = 22) {
  return Array.from({ length: 384 }, (_, id) => ({
    id, value, delay: value === null ? null : 3, state: value === null ? 'missing' : 'ok', reordered: false,
  }));
}

test('the ordered 24 lengths match the UCSC hg38 subset documented in REFERENCE.md', () => {
  assert.equal(CHROMOSOMES.length, 24);
  const rows = CHROMOSOMES.map(c => c.name + '\t' + c.length + '\n').join('');
  assert.equal(createHash('sha256').update(rows).digest('hex'),
    '1901777f65ef618569eabb62967c5ace55a63b4bef8795af7a8838fc7042858b');
  assert.equal(CHROMOSOMES.reduce((n, c) => n + c.length, 0), 3_088_269_832);
});

test('16 adjacent half-open tiles cover each chromosome with widths differing by at most one', () => {
  CHROMOSOMES.forEach(({ name, length }, index) => {
    let cursor = 0;
    for (let i = 0; i < 16; i++) {
      const { chrom, start, end } = interval(16 * index + i);
      assert.equal(chrom, name);
      assert.equal(start, cursor);
      assert.ok(Number.isInteger(end) && end > start);
      assert.ok([Math.floor(length / 16), Math.ceil(length / 16)].includes(end - start));
      cursor = end;
    }
    assert.equal(cursor, length);
  });
  assert.deepEqual(interval(15), { chrom: 'chr1', start: 233396645, end: 248956422 });
  assert.deepEqual(interval(16), { chrom: 'chr2', start: 0, end: 15137095 });
  assert.deepEqual(interval(352), { chrom: 'chrX', start: 0, end: 9752555 });
  assert.deepEqual(interval(383), { chrom: 'chrY', start: 53650701, end: 57227415 });
});

test('bedGraph sorts by genomic position without changing packet order or including telemetry', () => {
  const input = tiles().reverse();
  const lines = bedGraph(input).split('\n');
  assert.equal(input[0].id, 383);
  assert.match(lines.shift(), /^track type=bedGraph .*synthetic/i);
  assert.equal(lines.pop(), '');
  assert.equal(lines.length, 384);
  lines.forEach((line, id) => {
    const { chrom, start, end } = interval(id);
    assert.equal(line, [chrom, start, end, 22].join('\t'));
  });
});

test('null leaves a gap, zero stays explicit and late or repaired values remain visible', () => {
  const input = tiles(null);
  const header = bedGraph(input);
  assert.equal(header.split('\n').length, 2);
  Object.assign(input[0], { value: 0, delay: 2, state: 'ok' });
  input[1].state = 'corrupt';
  Object.assign(input[2], { value: 31, delay: 35, state: 'repaired', reordered: true });
  Object.assign(input[3], { value: 27, delay: 18, state: 'late' });
  assert.equal(bedGraph(input), header +
    'chr1\t0\t15559776\t0\nchr1\t31119552\t46679329\t31\nchr1\t46679329\t62239105\t27\n');
});

test('invalid, incomplete or duplicate tile sets cannot silently change the track', () => {
  for (const id of [-1, 384, 1.25, NaN, Infinity, '0', null, undefined]) {
    assert.throws(() => interval(id), /id/);
    const input = tiles();
    input[0].id = id;
    assert.throws(() => bedGraph(input), /id/);
  }
  for (const invalid of [null, {}, [], new Array(384), tiles().slice(1), [...tiles(), {}]]) {
    assert.throws(() => bedGraph(invalid), /tile/);
  }
  const duplicate = tiles(null);
  duplicate[1].id = 0;
  assert.throws(() => bedGraph(duplicate), /Duplicate/);
  for (const value of [-1, 0.25, NaN, Infinity, 2 ** 53, true, '22', undefined]) {
    const input = tiles();
    input[0].value = value;
    assert.throws(() => bedGraph(input), /value/);
  }
});

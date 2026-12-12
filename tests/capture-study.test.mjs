import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { recordDisplay } from '../scripts/capture-study.mjs';

test('Rebuild the two warehouse recordings and independent clean control from C', () => {
  const saved = readFileSync(new URL('../web/trace-study.json', import.meta.url), 'utf8');
  assert.equal(JSON.stringify(recordDisplay(), null, 2) + '\n', saved);
});

import assert from 'node:assert/strict';
import {
  existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync,
  rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { listRecipes, listVersions, publishRecipe, STEPS, validateRecipe } from '../lib/registry.mjs';

function recipe(changes = {}) {
  return {
    id: 'timing-test', name: 'Timing test', version: '1.0.0', author: 'Test suite',
    description: 'Measure two probes.', category: 'Timing', steps: ['pipe', 'clock'],
    ...changes,
  };
}

function scratch(t) {
  const root = mkdtempSync(join(tmpdir(), 'qnx-hub-registry-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

test('built-in catalog includes a portable starter, its history and all native probes', () => {
  assert.deepEqual(Object.keys(STEPS), ['clock', 'mutex', 'pipe', 'shm', 'ipc', 'pulse']);
  assert.deepEqual(Object.keys(STEPS).filter(id => STEPS[id].native), ['ipc', 'pulse']);
  const latest = listRecipes();
  assert.equal(latest[0].id, 'clock-check');
  assert.equal(new Set(latest.map(r => r.id)).size, latest.length);
  const versions = listVersions('clock-check');
  const first = versions.find(r => r.version === '1.0.0');
  const second = versions.find(r => r.version === '1.1.0');
  assert.deepEqual(first.steps, ['clock']);
  assert.deepEqual(second.steps, first.steps);
  assert.equal(second.samples, first.samples);
  assert.deepEqual(first.budgetNs, {});
  assert.equal(second.budgetNs.clock, 1_000_000);
  const shipped = [
    'clock-check', 'pipe-check', 'shared-memory', 'lock-path',
    'posix-baseline', 'pulse-delivery', 'message-reply', 'mailbox-pair', 'board-bringup',
  ].map(id => listVersions(id).find(r => r.version === '1.0.0'));
  assert.equal(shipped.filter(r => !r.steps.some(id => STEPS[id].native)).length, 5);
  assert.equal(new Set(shipped.map(r => r.steps.join(','))).size, shipped.length);
  assert.ok(shipped.every(r => r.author === 'Hub maintainers'));
  assert.deepEqual(shipped.at(-1).steps, Object.keys(STEPS));
});

test('normalization applies defaults, copies inputs and orders budgets by probe order', () => {
  const defaults = validateRecipe(recipe({ name: ' Timing test ', author: ' Test suite ' }));
  assert.deepEqual(defaults, recipe({ samples: 200, budgetNs: {} }));
  const input = recipe({ budgetNs: { clock: 12, pipe: 42 } });
  const canonical = validateRecipe(input);
  assert.deepEqual(Object.keys(canonical.budgetNs), ['pipe', 'clock']);
  assert.deepEqual(canonical.steps, ['pipe', 'clock']);
  const reordered = Object.fromEntries(Object.entries(input).reverse());
  reordered.budgetNs = { pipe: 42, clock: 12 };
  assert.equal(JSON.stringify(canonical), JSON.stringify(validateRecipe(reordered)));
  input.steps.reverse();
  input.budgetNs.pipe = 8;
  assert.deepEqual(canonical.steps, ['pipe', 'clock']);
  assert.equal(canonical.budgetNs.pipe, 42);
});

test('IDs and versions are safe path components and canonical numeric releases', () => {
  for (const id of ['../a', 'a/b', 'a\\b', '', 'A', 'a_b', 'a-', 'a--b', '1x', 'a'.repeat(65), ['a']]) {
    assert.throws(() => validateRecipe(recipe({ id })), /id/);
    assert.throws(() => listVersions(id), /id/);
  }
  for (const version of ['01.0.1', '1.0', '1.2.3-rc', '1.2.3+build', '1.2.3/json', '9007199254740992.0.0', 123]) {
    assert.throws(() => validateRecipe(recipe({ version })), /version/);
  }
  assert.doesNotThrow(() => validateRecipe(recipe({ id: 'qnx-8-dev', version: '0.0.0' })));
});

test('recipe data is restricted to known fields and single-line display metadata', () => {
  for (const invalid of [null, [], 'recipe', new Date(), Object.create(recipe())]) {
    assert.throws(() => validateRecipe(invalid), /object/);
  }
  for (const field of Object.keys(recipe())) {
    const record = recipe();
    delete record[field];
    assert.throws(() => validateRecipe(record), new RegExp(field));
  }
  for (const [field, limit] of [['name', 80], ['author', 64], ['description', 240]]) {
    for (const value of [' ', 'a\nb', 'x\u202ey', '\ud800', 'a'.repeat(limit + 1), null]) {
      assert.throws(() => validateRecipe(recipe({ [field]: value })), new RegExp(field));
    }
    assert.doesNotThrow(() => validateRecipe(recipe({ [field]: 'a'.repeat(limit) })));
  }
  assert.throws(() => validateRecipe(recipe({ category: 'Other' })), /category/);
  assert.throws(() => validateRecipe(recipe({ command: 'custom' })), /command/);
  assert.throws(() => validateRecipe(recipe({ ['__proto__']: {} })), /__proto__/);
  const getter = Object.defineProperty(recipe(), 'name', { get: () => assert.fail('getter invoked') });
  assert.throws(() => validateRecipe(getter), /plain JSON/);
});

test('probe selection is nonempty, unique and restricted to known IDs', () => {
  for (const steps of [
    [], 'clock', new Array(1), ['clock', 'clock'], ['constructor'], ['__proto__'],
    ['pipe', 'unknown'], [{ id: 'pipe' }], Object.assign(['clock'], { other: true }),
  ]) assert.throws(() => validateRecipe(recipe({ steps })), /steps/);
});

test('samples and p99 limits enforce integer bounds without coercion', () => {
  for (const samples of [20, 5000]) {
    const budgetNs = { pipe: 1, clock: 10_000_000_000 };
    assert.deepEqual(validateRecipe(recipe({ samples, budgetNs })).budgetNs, budgetNs);
  }
  for (const samples of [19, 5001, '200', 200.1, Infinity, NaN, null, undefined]) {
    assert.throws(() => validateRecipe(recipe({ samples })), /samples/);
  }
  for (const budgetNs of [null, [], { shm: 1 }, { unknown: 1 }, { ['__proto__']: 1 }]) {
    assert.throws(() => validateRecipe(recipe({ budgetNs })), /budgetNs/);
  }
  for (const pipe of [0, -1, 1.2, 10_000_000_001, '1', true, Infinity, NaN, null]) {
    assert.throws(() => validateRecipe(recipe({ budgetNs: { pipe } })), /budgetNs\.pipe/);
  }
});

test('publication validates before writing and preserves the first release unchanged', t => {
  const dir = join(scratch(t), 'registry');
  assert.deepEqual(listRecipes(dir), []);
  assert.deepEqual(listVersions('timing-test', dir), []);
  assert.throws(() => publishRecipe(recipe({ steps: [] }), dir), /steps/);
  assert.equal(existsSync(dir), false);
  const first = publishRecipe(recipe(), dir);
  const folder = join(dir, first.id);
  const file = join(folder, '1.0.0.json');
  assert.equal(readFileSync(file, 'utf8'), JSON.stringify(first, null, 2) + '\n');
  assert.throws(() => publishRecipe(recipe({ name: 'Changed' }), dir), /already exists/);
  assert.deepEqual(readdirSync(folder), ['1.0.0.json']);
  assert.deepEqual(listRecipes(dir), [first]);
});

test('latest and history use numeric version order across out-of-order publications', t => {
  const dir = scratch(t);
  for (const version of ['1.10.0', '1.2.10', '10.0.0', '2.0.0', '1.2.9']) {
    publishRecipe(recipe({ version }), dir);
  }
  publishRecipe(recipe({ id: 'clock-check' }), dir);
  assert.deepEqual(listVersions('timing-test', dir).map(r => r.version),
    ['10.0.0', '2.0.0', '1.10.0', '1.2.10', '1.2.9']);
  assert.deepEqual(listRecipes(dir).map(r => r.version), ['1.0.0', '10.0.0']);
});

test('listing identifies damaged, oversized and misplaced files by release path', t => {
  const dir = scratch(t);
  publishRecipe(recipe(), dir);
  const file = join(dir, 'timing-test', '1.0.0.json');
  for (const content of ['{', ' '.repeat(131073), JSON.stringify(recipe({ id: 'another' })),
    JSON.stringify(recipe({ version: '2.0.0' })), JSON.stringify(recipe({ steps: [] }))]) {
    writeFileSync(file, content);
    assert.throws(() => listRecipes(dir), /timing-test\/1\.0\.0\.json/);
  }
});

test('registry reads and writes refuse symlinked roots, recipe folders and releases', t => {
  const root = scratch(t);
  const destination = join(root, 'destination');
  const alias = join(root, 'alias');
  mkdirSync(destination);
  symlinkSync(destination, alias);
  assert.throws(() => publishRecipe(recipe(), alias), /Symlinks/);
  assert.throws(() => listRecipes(alias), /Symlinks/);
  const dir = join(root, 'registry');
  const folder = join(dir, 'timing-test');
  mkdirSync(dir);
  symlinkSync(destination, folder);
  assert.throws(() => publishRecipe(recipe(), dir), /Symlinks/);
  assert.throws(() => listRecipes(dir), /Symlinks/);
  assert.deepEqual(readdirSync(destination), []);
  rmSync(folder);
  mkdirSync(folder);
  const external = join(destination, 'file');
  writeFileSync(external, 'untouched');
  symlinkSync(external, join(folder, '1.0.0.json'));
  assert.throws(() => listRecipes(dir), /Symlinks/);
  assert.throws(() => publishRecipe(recipe(), dir), /already exists/);
  assert.equal(readFileSync(external, 'utf8'), 'untouched');
});

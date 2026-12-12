import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { reviewPacks, summary } from '../scripts/review-packs.mjs';
import { DEFAULT_LINE } from '../web/line.mjs';
import { buildPack, makeItem, MAX_BYTES, readPayload } from '../web/pack.mjs';

const cli = fileURLToPath(new URL('../scripts/review-packs.mjs', import.meta.url));
const warehouse = await readPayload(
  readFileSync(new URL('../packs/warehouse.json', import.meta.url), 'utf8'),
);
const model = async (delayMs, fields = {}) =>
  buildPack({
    title: 'Line ' + delayMs,
    author: 'Test',
    notes: '',
    ...fields,
    items: [await makeItem({ ...DEFAULT_LINE, delayMs })],
  });

function fixture(t, format = 'sha1') {
  const repo = mkdtempSync(join(tmpdir(), 'hub pack review '));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync(
      'git',
      [
        '-C',
        repo,
        '-c',
        'core.hooksPath=/dev/null',
        '-c',
        'user.name=Test',
        '-c',
        'user.email=test@example.invalid',
        ...args,
      ],
      {
        encoding: 'utf8',
        stdio: 'pipe',
        timeout: 10000,
        env: { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' },
      },
    ).trim();
  git('init', '-q', '--template=', '--initial-branch=main', '--object-format=' + format);
  mkdirSync(join(repo, 'packs'));
  const put = (name, value) =>
    writeFileSync(
      join(repo, 'packs', name),
      typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value),
    );
  const remove = (name) => rmSync(join(repo, 'packs', name), { recursive: true });
  function commit() {
    git('add', '-A');
    git('commit', '--quiet', '--allow-empty', '-m', 'Test snapshot');
    return git('rev-parse', 'HEAD');
  }
  const run = (...args) =>
    spawnSync(process.execPath, [cli, repo, ...args], {
      encoding: 'utf8',
      timeout: 60000,
      env: { ...process.env, GIT_DIR: '/dev/null', GIT_OBJECT_DIRECTORY: '/dev/null' },
    });
  return { repo, git, put, remove, commit, run };
}

test('warehouse stale update loss blocks Git review and loses the host reproducer at event 3', async (t) => {
  const { repo, git, put, commit, run } = fixture(t);
  writeFileSync(join(repo, '.gitattributes'), '*.json filter=trap diff=trap export-ignore\n');
  put('warehouse.json', warehouse);
  const base = commit();
  const { title, author, notes, items } = warehouse;
  const input = items[0].data;
  const changed = await makeItem({
    ...input,
    events: input.events.filter((_, index) => index !== 2),
  });
  const next = await buildPack({ title, author, notes, items: [changed, ...items.slice(1)] });
  put('warehouse.json', next);
  const head = commit();
  git('replace', base, head);
  put('warehouse.json', 'uncommitted');
  put('new.json', '{');
  for (const key of [
    'filter.trap.smudge',
    'filter.trap.clean',
    'diff.trap.textconv',
    'core.fsmonitor',
  ])
    git('config', key, 'touch CALLED');
  const index = readFileSync(join(repo, '.git/index'));
  const dry = run(base, head);
  assert.equal(dry.status, 1, dry.stderr);
  assert.match(dry.stdout, /Changes blocked/);
  assert.match(dry.stdout, /reduced stale generations from 1 to 0/);
  assert.match(dry.stdout, /No host or QNX checks ran/);
  const live = run(base, head, '--run', '--json');
  assert.equal(live.status, 1, live.stderr || live.stdout);
  const report = JSON.parse(live.stdout);
  assert.equal(report.status, 'blocked');
  assert.equal(report.schema, 'qnx-hub/git-pack-review-v1');
  assert.deepEqual([report.base, report.head], [base, head]);
  assert.equal(report.changes.length, 1);
  const [{ kind, path, baseSha256, headSha256, review }] = report.changes;
  assert.deepEqual(
    [kind, path, baseSha256, headSha256],
    ['modified', 'packs/warehouse.json', warehouse.sha256, next.sha256],
  );
  assert.equal(review.basePinned, true);
  assert.match(
    review.blockers.join('\n'),
    /lost the legacy scoreboard mismatch seen at base event 3/,
  );
  assert.equal(review.base.results[0].pairs.scoreboard.legacy.firstMismatch, 3);
  assert.equal(review.head.results[0].pairs.scoreboard.legacy.passed, true);
  assert.equal(existsSync(join(repo, 'CALLED')), false);
  assert.deepEqual(readFileSync(join(repo, '.git/index')), index);
  assert.equal(readFileSync(join(repo, 'packs/warehouse.json'), 'utf8'), 'uncommitted');
});

test('reports additions, metadata edits, renames, removals and equivalent encodings separately', async (t) => {
  const { repo, put, remove, commit, run } = fixture(t, 'sha256');
  const empty = commit();
  put('one.json', await model(1));
  put('two.json', await model(2));
  put('three.json', await model(3));
  const base = commit();
  assert.equal((await reviewPacks(repo, empty, base)).status, 'manual-review');
  put('one.json', await model(1, { notes: 'New instructions' }));
  remove('two.json');
  put('two-renamed.pack.json', await model(2, { title: 'Another name' }));
  put('three.json', JSON.stringify(await model(3), null, 2));
  put('new.json', await model(4));
  const head = commit();
  const result = run(base, head, '--run', '--json');
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.status, 'manual-review');
  assert.deepEqual(
    report.changes.map((c) => c.kind),
    ['metadata', 'renamed', 'added'],
  );
  assert.deepEqual(report.changes[0].metadata, ['notes']);
  assert.equal(report.changes[1].previousPath, 'packs/two.json');
  assert.equal(report.changes[1].path, 'packs/two-renamed.pack.json');
  assert.doesNotMatch(summary(report), /checks passed/i);
  remove('one.json');
  put('another.json', await model(5));
  const removal = run(head, commit());
  assert.equal(removal.status, 1, removal.stderr);
  assert.match(removal.stdout, /packs\/one.json.*removed.*Blocked/);
  assert.equal((await reviewPacks(repo, head, empty)).status, 'blocked');
});

test('model changes and dry runs cannot claim a host pass or inject a Markdown heading', async (t) => {
  const { repo, put, commit, run } = fixture(t);
  put('test.json', await model(10));
  const base = commit();
  put('test.json', JSON.stringify(await model(10), null, 2));
  assert.equal((await reviewPacks(repo, base, commit())).status, 'unchanged');
  const fields = {
    title: '` [link](x) | <b>text</b>',
    author: 'Pat ``',
    notes: 'One\n## Forged\n::error::hi',
  };
  put('test.json', await model(20, fields));
  const head = commit();
  const dry = await reviewPacks(repo, base, head);
  assert.equal(dry.status, 'dry-run');
  const observed = run(base, head, '--run');
  assert.equal(observed.status, 0, observed.stderr);
  for (const text of [summary(dry), observed.stdout]) {
    assert.doesNotMatch(text, /^## Forged|^::error|checks passed/im);
    assert.match(text, /↵ ## Forged ↵/);
    assert.match(text, /`` ` \[link\]\(x\) \\\| <b>text<\/b> ``/);
  }
  assert.match(observed.stdout, /Observations only/);
});

test('incomplete native checks and unverifiable or ambiguous revisions exit 2', async (t) => {
  const { git, put, commit, run } = fixture(t);
  const empty = commit();
  const recipe = {
    id: 'ipc-test',
    name: 'IPC',
    version: '1.0.0',
    author: 'Test',
    description: 'Test IPC',
    category: 'IPC',
    steps: ['ipc'],
  };
  const native = async (samples) =>
    buildPack({
      title: 'Messages',
      author: 'Test',
      notes: '',
      items: [await makeItem({ ...recipe, samples })],
    });
  put('native.json', await native(100));
  const base = commit();
  put('native.json', await native(200));
  const head = commit();
  const live = run(base, head, '--run');
  assert.equal(live.status, 2, live.stderr);
  assert.match(live.stdout, /Incomplete evidence/);
  for (const id of ['HEAD', base.slice(0, 7), head, git('rev-parse', 'HEAD^{tree}'), 'a'.repeat(40)])
    assert.equal(run(id, head).status, 2);
  assert.equal(run(base, head, '--run', '--run').status, 2);
  put('native.json', { ...warehouse, title: 'Tampered' });
  const bad = commit();
  assert.equal(run(empty, bad).status, 2);
  assert.equal(run(bad, head).status, 2);
});

test('links, nested trees, malformed bytes, invalid names and duplicate inputs fail closed', async (t) => {
  const { repo, put, remove, commit } = fixture(t);
  const empty = commit();
  const rejects = (pattern) => assert.rejects(reviewPacks(repo, empty, commit()), pattern);
  put('test.json', Buffer.from([255]));
  await rejects(/UTF-8/);
  put('test.json', warehouse);
  put('also.json', warehouse);
  await rejects(/Duplicate title/);
  remove('also.json');
  put('Bad.json', warehouse);
  await rejects(/filename/);
  remove('Bad.json');
  symlinkSync('test.json', join(repo, 'packs/link.json'));
  await rejects(/regular pack/);
  remove('link.json');
  mkdirSync(join(repo, 'packs/sub'));
  put('sub/test.json', warehouse);
  await rejects(/regular pack/);
  remove('');
  symlinkSync('unknown', join(repo, 'packs'));
  await rejects(/regular packs directory/);
});

test('enforces raw blob, count and total byte limits before parsing', async (t) => {
  const { repo, put, commit } = fixture(t);
  const base = commit();
  put('one.json', ' '.repeat(MAX_BYTES + 1));
  await assert.rejects(reviewPacks(repo, base, commit()), /256 KiB/);
  put('one.json', 'x');
  for (let i = 0; i < 8; i++) put('test-' + i + '.json', ' '.repeat(MAX_BYTES));
  await assert.rejects(reviewPacks(repo, base, commit()), /2 MiB/);
  for (let i = 0; i < 64; i++) put('test-' + i + '.json', 'x');
  await assert.rejects(reviewPacks(repo, base, commit()), /64 files/);
});

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkProject, demoArgs, projectFor } from '../scripts/project.mjs';
import { compareAudits } from '../web/audit.mjs';
import { inspectResults } from '../web/results.mjs';
import { TRACE_HEADER, compareTraces } from '../web/traces.mjs';

const demo = fileURLToPath(new URL('../scripts/demo.mjs', import.meta.url));
const results = fileURLToPath(new URL('../scripts/results-data.mjs', import.meta.url));
const read = file => readFileSync(file, 'utf8');
const sample = name => JSON.parse(read(new URL('../web/' + name + '.json', import.meta.url)));
const sha = raw => createHash('sha256').update(raw).digest('hex');
const format = data => JSON.stringify(data, null, 2) + '\n';
const title = 'Cooling loop </script><script>unexpected()</script> & $&';
const sensitive = /PRIVATE_SOURCE_VALUE|PRIVATE_LOG_VALUE|private-compiler-file|PRIVATE_COMMIT_VALUE/;

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'hub source review '));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  function directory(name) {
    const path = join(root, name);
    mkdirSync(path);
    return path;
  }
  function put(path, value) {
    writeFileSync(path, value);
    return path;
  }
  function source(dir, before) {
    put(join(dir, 'loop.c'), '// PRIVATE_SOURCE_VALUE\n' + (before ? 'epoll_wait(0,0,0,0);' : 'pipe(0);'));
    put(join(dir, 'CMakeLists.txt'), 'find_package(OpenSSL ' + (before ? '1.1' : '3.0') + ' REQUIRED)\n');
  }
  return { root, directory, source, put };
}

function projectFixture(t) {
  const { root, directory, source, put } = fixture(t);
  const before = directory('before'), after = directory('after');
  source(before, true);
  source(after, false);
  const args = ['--before', before, '--after', after, '--name', title];
  const log = '/private/private-compiler-file.c:7:1: warning: PRIVATE_LOG_VALUE\n';
  const csv = TRACE_HEADER + '\n1,1,7,7\n2,1,9,9\n1,2,8,';
  const beforeCsv = put(join(root, 'old.csv'), csv + '8\n');
  const afterCsv = put(join(root, 'new.csv'), csv + '9\n');
  const beforeLog = put(join(root, 'old.log'), log);
  const afterLog = put(join(root, 'new.log'), log + 'main.c:9:2: error: PRIVATE_LOG_VALUE\n');

  // Vary the timestamp in a disposable copy to detect substitution of the
  // built-in run in place of the supplied campaign.
  const campaign = directory('host');
  const { study } = sample('results-data');
  const manifest = JSON.parse(study['manifest.json']);
  const check = manifest.checks[0];
  const report = JSON.parse(study[check.file]);
  report.createdAt = '2001-02-03T04:05:06.000Z';
  study[check.file] = format(report);
  check.sha256 = sha(study[check.file]);
  study['manifest.json'] = format(manifest);
  const pin = sha(study['manifest.json']);
  for (const [name, text] of Object.entries(study)) put(join(campaign, name), text);
  const full = [...args, '--before-log', beforeLog, '--after-log', afterLog,
    '--before-csv', beforeCsv, '--after-csv', afterCsv, '--campaign', campaign, '--pin', pin];
  return { root, args, full, afterCsv, afterLog, study, pin };
}

function invoke(args) {
  const result = spawnSync(process.execPath, [demo, ...args], {
    encoding: 'utf8', timeout: 90_000, maxBuffer: 4 * 1024 * 1024,
  });
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  return result;
}

function recordings(html) {
  assert.equal(html.match(/<\/script>/gi)?.length, 1);
  const inline = html.match(/const hostRecordings = (\{.+\});/);
  assert.ok(inline, 'The generated page should include the offline recordings.');
  return JSON.parse(inline[1]);
}

test('review arguments reject ambiguous inputs before reading any project', async () => {
  const help = invoke(['--help']);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /--campaign/);
  assert.doesNotMatch(help.stdout, /<!doctype/i);
  const folders = ['--before', 'one', '--after', 'two'];
  assert.equal(await projectFor(demoArgs([])), undefined);
  assert.equal(await projectFor(demoArgs(['--review'])), undefined);
  for (const args of [
    ['--review', '--review'], ['--unexpected'], ['one'], ['--out', 'page.txt'],
    ['--git', 'repo', '--from', 'id'], ['--before', 'one'], ['--after', 'two'],
    [...folders, '--git', 'repo', '--from', 'old', '--to', 'new'],
    [...folders, '--name', '  '], [...folders, '--name', 'bad\nname'],
    [...folders, '--name', 'x'.repeat(97)], [...folders, '--name', 'a', '--name', 'b'],
    [...folders, '--before-csv', 'a'], [...folders, '--after-log', 'a'],
    ['--name', 'no source'], ['--campaign', 'data'], ['--before-log', 'a', '--after-log', 'b'],
    [...folders, '--pin', '0'.repeat(64)], [...folders, '--campaign', 'data', '--pin', 'not-a-digest'],
  ]) assert.throws(() => demoArgs(args), Error, args.join(' '));
});

test('a Git review reads only the requested commits and preserves a dirty working tree', async t => {
  const { root, source, put } = fixture(t);
  const git = (...args) => execFileSync('git', ['-C', root, '-c', 'core.hooksPath=/dev/null',
    '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', ...args], {
    encoding: 'utf8', timeout: 8000, stdio: 'pipe',
    env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
  }).trim();
  git('init', '-q', '--template=', '--initial-branch=main');
  const ids = [true, false].map(before => {
    source(root, before);
    git('add', 'loop.c', 'CMakeLists.txt');
    git('commit', '-qm', 'PRIVATE_COMMIT_VALUE');
    return git('rev-parse', 'HEAD');
  });
  const dirty = put(join(root, 'loop.c'), 'MsgSend(0);');
  const options = demoArgs(['--git', root, '--from', ids[0], '--to', ids[1]]);
  const review = await projectFor(options);
  assert.deepEqual(review.refs, ids);
  assert.deepEqual(review.after.recipe.steps, ['pipe']);
  const delta = compareAudits(review.before, review.after);
  assert.equal(delta.removed[0].label, 'epoll_wait()');
  assert.equal(delta.dependencies.changed[0].after.version, '3.0');
  assert.doesNotMatch(JSON.stringify(review), sensitive);
  assert.equal(read(dirty), 'MsgSend(0);');
  await assert.rejects(projectFor({ ...options, from: 'HEAD' }), /full lowercase/);
});

test('folder review preserves only selected evidence and refuses mismatched attachments', async t => {
  const { args, full, root, study, afterLog, afterCsv } = projectFixture(t);
  const plain = await projectFor(demoArgs(args));
  assert.equal(plain.refs, null);
  for (const key of ['campaign', 'pair', 'logs']) assert.ok(!Object.hasOwn(plain, key));
  const options = demoArgs(full);
  const data = await projectFor(options);
  assert.equal(data.title, title);
  assert.deepEqual(data.after, plain.after);
  assert.deepEqual(data.campaign, study);
  assert.equal(data.logs.buildOutcome, 'unknown');
  assert.deepEqual(data.logs.delta, { new: 1, repeated: 1, missing: 0 });
  assert.deepEqual(compareTraces(data.pair.before, data.pair.after).delta.resolved, [3]);
  assert.doesNotMatch(JSON.stringify(data), sensitive);
  assert.ok(!JSON.stringify(data).includes(root));
  await assert.rejects(projectFor({ ...options, pin: '0'.repeat(64) }), /SHA-256 mismatch/);
  writeFileSync(afterCsv, read(afterCsv).replace('1,2,8', '1,2,7'));
  await assert.rejects(projectFor(options), /different inputs/);
  writeFileSync(afterLog, Buffer.from([0xff]));
  await assert.rejects(projectFor(options), /UTF-8/);
});

test('the CLI exports a custom offline review with escaped text and checked evidence', async t => {
  const { root, full, study, pin } = projectFixture(t);
  const path = join(root, 'Review 1.html');
  const command = [...full, '--out', path];
  const built = invoke(command);
  assert.equal(built.status, 0, built.stderr);
  assert.equal(built.stdout, '');
  assert.equal(statSync(path).mode & 0o077, 0);
  const html = read(path);
  assert.doesNotMatch(html, sensitive);
  assert.ok(!html.includes(root));
  assert.ok(!html.includes(title));
  const data = recordings(html);
  assert.equal(data.startReview, true);
  assert.equal(data.custom, true);
  assert.equal(data.bus, null);
  assert.deepEqual(data.project, await projectFor(demoArgs(full)));
  assert.deepEqual(data.traces, sample('trace-study'));
  assert.deepEqual(data.results.study, study);
  const verified = await inspectResults(data.results.study, data.results.pins, { sha256: pin });
  assert.equal(verified.summary.target, 'host');
  const overwrite = invoke(command);
  assert.equal(overwrite.status, 2);
  assert.match(overwrite.stderr, /already exists/);
  assert.equal(read(path), html);
  const invalid = join(root, 'invalid.html');
  assert.equal(invoke(['--before', root, '--out', invalid]).status, 2);
  const rejected = invoke([...full.slice(0, -1), '0'.repeat(64), '--out', invalid]);
  assert.equal(rejected.status, 2);
  assert.equal(rejected.stdout, '');
  assert.match(rejected.stderr, /SHA-256 mismatch/);
  assert.equal(existsSync(invalid), false);
});

test('the sample review uses pinned source reports and the checked-in host campaign', () => {
  execFileSync(process.execPath, [results, '--check'], { encoding: 'utf8', timeout: 15_000 });
  const built = invoke(['--review']);
  assert.equal(built.status, 0, built.stderr);
  const data = recordings(built.stdout);
  assert.equal(data.startReview, true);
  assert.equal(data.custom, false);
  assert.deepEqual(data.project, sample('project-study'));
  assert.deepEqual(data.bus, sample('i2c-study'));
  assert.deepEqual(data.results, sample('results-data'));
  const { refs, before, after } = data.project;
  const revisions = { before: refs[0], after: refs[1] };
  const delta = compareAudits(before, after);
  assert.deepEqual(checkProject({ revisions, before, after, delta }), delta);
  assert.throws(() => checkProject({ revisions, before, after, delta: null }), /pinned Git/);
});

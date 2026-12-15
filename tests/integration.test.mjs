import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { createHub, ROOT } from '../lib/hub.mjs';
import { hubServer } from '../lib/server.mjs';
import { hubClient, inMemory, testHub } from './helpers/http.mjs';

const recipe = {
  id: 'sample-host',
  name: 'Pipe timing',
  version: '1.0.0',
  author: 'Integration tests',
  description: 'Check a pipe and a clock on the local host.',
  category: 'Timing',
  steps: ['pipe', 'clock'],
  samples: 20,
  budgetNs: {},
};
const native = {
  ...recipe,
  id: 'sample-mailbox',
  name: 'Mailbox',
  category: 'IPC',
  steps: ['ipc', 'pulse'],
  description: 'Check local message replies and pulses on QNX 8.',
};
const writeJSON = (path, value) => writeFileSync(path, JSON.stringify(value), { flag: 'wx' });

function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), 'hub integration-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return { dir, registry: join(dir, 'registry'), data: join(dir, '.hub-local') };
}

// Copy only the application. The CLI must never touch the caller's registry or history.
function checkout(t) {
  const { dir } = workspace(t);
  const files = ['hub.mjs', 'lib', 'web', 'examples', 'runtime', 'genome'];
  if (existsSync(join(ROOT, 'medical'))) files.push('medical');
  for (const path of files) {
    cpSync(join(ROOT, path), join(dir, path), { recursive: true });
  }
  writeJSON(join(dir, 'host.json'), recipe);
  writeJSON(join(dir, 'native.json'), native);
  const options = { cwd: dir, env: { HOME: dir, TMPDIR: dir, PATH: process.env.PATH } };
  function command(args, status = 0) {
    const out = spawnSync(process.execPath, ['hub.mjs', ...args], {
      ...options,
      encoding: 'utf8',
      timeout: 90_000,
    });
    assert.ifError(out.error);
    assert.equal(out.status, status, args.join(' ') + '\n' + out.stderr);
    if (status === 2) assert.equal(out.stdout, '');
    return status === 2 ? out.stderr : out.stdout;
  }
  const cli = (...args) => JSON.parse(command(args));
  return { dir, options, command, cli };
}

function isolatedHub(t) {
  return testHub(t, hubServer(workspace(t)));
}

async function send(client, path, { status = 200, ...options } = {}) {
  const res = await client.send(path, options);
  const { bytes } = res;
  assert.equal(res.statusCode, status, path + ' ' + bytes.toString('utf8', 0, 300));
  const json = res.headers['content-type']?.startsWith('application/json')
    ? JSON.parse(bytes.toString())
    : undefined;
  if (status >= 400) assert.ok(json?.error);
  return { headers: res.headers, bytes, json };
}

async function session(client) {
  const page = await send(client, '/');
  const key = page.bytes.toString().match(/name="hub-session" content="([a-f0-9]{48})"/)?.[1];
  assert.ok(key, 'Home page did not provide a session key');
  const headers = {
    'x-qnx-hub': key,
    origin: client.base,
    'sec-fetch-site': 'same-origin',
    'content-type': 'application/json',
  };
  const api = (route, data, status) =>
    send(client, '/api/' + route, { headers, body: JSON.stringify(data), status });
  const json = async (...args) => (await api(...args)).json;
  return { page, headers, api, json };
}

test('a broken sample history blocks new sample releases and leaves the other projects available', async t=>{
  const options=workspace(t);
  const client=await testHub(t,hubServer(options));
  const {json}=await session(client);
  const releases=join(options.dir,'sample-releases');
  mkdirSync(releases);
  writeJSON(join(releases,'raspberry-pi-0002.json'),{});
  const catalog=await json('catalog');
  assert.match(catalog.sampleError,/could not be verified/);
  assert.ok(Array.isArray(catalog.recipes));
  assert.equal(catalog.sampleRelease,undefined);
  assert.match((await json('repairs',undefined,400)).error,/missing revision/);
  assert.match((await json('repairs/accept',{kind:'sensor',digest:'invalid'},400)).error,/missing revision/);
  assert.deepEqual(readdirSync(releases),['raspberry-pi-0002.json']);
});

test('HTTP sessions reject foreign hosts, origins, request sites and stale keys before writes', async (t) => {
  const client = await isolatedHub(t);
  const { port } = client;
  const { page, headers, json } = await session(client);
  assert.equal(page.headers['cache-control'], 'no-store');
  assert.equal(page.headers['x-content-type-options'], 'nosniff');
  assert.equal(page.headers['cross-origin-resource-policy'], 'same-origin');
  assert.equal(page.headers['referrer-policy'], 'no-referrer');
  assert.match(page.headers['content-security-policy'], /frame-ancestors 'none'/);
  assert.match(page.headers['content-security-policy'], /connect-src 'self'/);
  assert.equal(
    (await send(client, '/mailbox.c')).bytes.toString(),
    readFileSync(join(ROOT, 'examples/mailbox.c'), 'utf8'),
  );
  assert.match((await send(client, '/match.mjs?v=1')).headers['content-type'], /javascript/);
  await send(client, '/', { headers: { host: 'other.invalid:' + port }, status: 403 });
  await send(client, '/api/catalog', { status: 403 });
  await send(client, '/lib/hub.mjs', { headers, status: 404 });
  const other = await session(await isolatedHub(t));
  for (const change of [
    { 'x-qnx-hub': other.headers['x-qnx-hub'] },
    { host: 'other.invalid:' + port, origin: 'http://other.invalid:' + port },
    { origin: 'http://localhost:' + port },
    { origin: 'null' },
    { 'sec-fetch-site': 'same-site' },
    { 'sec-fetch-site': 'cross-site' },
  ]) {
    await send(client, '/api/publish', {
      headers: { ...headers, ...change },
      body: JSON.stringify({ recipe }),
      status: 403,
    });
  }
  const host = 'localhost:' + port;
  await send(client, '/api/catalog', { headers: { ...headers, host, origin: 'http://' + host } });
  assert.deepEqual((await json('catalog')).recipes, []);
});

test('API rejects malformed JSON, excess bytes and unsupported requests without creating state', async (t) => {
  const client = await isolatedHub(t);
  const { headers, json } = await session(client);
  await send(client, '/api/publish', { headers, body: '{', status: 400 });
  await send(client, '/api/publish', {
    headers: { ...headers, 'content-type': 'text/plain' },
    body: JSON.stringify({ recipe }),
    status: 400,
  });
  const oversized = await json('publish', { recipe, text: 'é'.repeat(33_000) }, 400);
  assert.match(oversized.error, /64 KiB/);
  await json('publish', { recipe: { ...recipe, script: 'untrusted' } }, 400);
  await json('run', { recipe: native }, 400);
  await json('bundle', { recipe: native, target: 'host' }, 400);
  await json('bundle', { recipe, target: 'unknown' }, 400);
  await json('run', undefined, 404);
  await json('install', { recipe }, 404);
  assert.deepEqual(await json('history'), []);
  assert.deepEqual((await json('catalog')).recipes, []);
});

test('API publishes, measures, imports by exact version, compares and persists verified reports', async (t) => {
  const { json } = await session(await isolatedHub(t));
  const draft = { ...recipe, name: '  ' + recipe.name + '  ' };
  assert.deepEqual(await json('validate', { recipe: draft }), recipe);
  assert.deepEqual(await json('publish', { recipe: draft }, 201), recipe);
  await json('publish', { recipe }, 400);
  const bundle = await json('bundle', { recipe, target: 'host' });
  const preview = await json('run', { recipe });
  const { report } = preview;
  assert.equal(preview.source, 'preview');
  assert.equal(report.digest, bundle.digest);
  assert.equal(report.target, 'host');
  assert.equal(report.passed, true);
  assert.deepEqual(
    report.results.map((row) => row.id),
    recipe.steps,
  );
  const next = { ...recipe, version: '2.0.0', samples: 21 };
  await json('publish', { recipe: next }, 201);
  const catalog = await json('catalog');
  assert.deepEqual(catalog.recipes, [next]);
  assert.deepEqual(catalog.versions[recipe.id], [next, recipe]);
  assert.equal(catalog.steps.pulse.native, true);
  assert.equal(catalog.steps.pipe.native, false);
  await json('import', { report, recipe: next }, 400);
  await json('import', { report: { ...report, passed: false } }, 400);
  await json('import', { report: { ...report, digest: '0'.repeat(64) } }, 400);
  const imported = await json('import', { report }, 201);
  assert.equal(imported.source, 'import');
  assert.notEqual(imported.key, preview.key);
  assert.deepEqual(imported.report, report);
  assert.deepEqual(imported.recipe, recipe);
  assert.deepEqual(
    await json('compare', { before: preview, after: imported }),
    report.results.map(({ id, p99_ns }) => ({
      id,
      beforeNs: p99_ns,
      afterNs: p99_ns,
      deltaNs: 0,
      regressed: false,
    })),
  );
  await json('compare', { before: preview, after: { ...imported, recipe: next } }, 400);
  assert.deepEqual(new Set(await json('history')), new Set([preview, imported]));
});

test('hub permits one preview, isolates unpublished drafts and reads at most 100 private records', async (t) => {
  const paths = workspace(t);
  const hub = createHub(paths);
  assert.deepEqual(hub.history(), []);
  const running = hub.run(recipe);
  await assert.rejects(hub.run(recipe), /already running/);
  const preview = await running;
  await assert.rejects(hub.run(native), /QNX 8/);
  assert.deepEqual(createHub(paths).history(), [preview]);
  await assert.rejects(hub.ingest(preview.report), /version/);
  const imported = await hub.ingest(preview.report, recipe);
  assert.equal(imported.source, 'import');
  assert.deepEqual(hub.catalog().recipes, []);
  const files = readdirSync(paths.data);
  assert.equal(files.length, 2);
  for (const name of files) assert.equal(statSync(join(paths.data, name)).mode & 0o077, 0);
  const entry = () => join(paths.data, 'run-' + Date.now() + '-' + randomUUID() + '.json');
  const bad = entry();
  writeFileSync(bad, '{');
  const link = entry();
  symlinkSync(join(paths.data, files[0]), link);
  writeJSON(join(paths.data, 'other.json'), imported);
  assert.deepEqual(new Set(hub.history()), new Set([preview, imported]));
  rmSync(bad);
  rmSync(link);
  for (let i = 0; i < 100; i++) await hub.ingest(preview.report, recipe);
  // Corrupt records must not displace valid records from the latest 100.
  const now = Date.now() + 1;
  const key = randomUUID();
  writeJSON(join(paths.data, 'run-' + now + '-' + key + '.json'), {
    ...imported,
    key,
    savedAt: new Date(now).toISOString(),
    report: { ...imported.report, passed: false },
  });
  writeJSON(join(paths.data, 'run-' + now + '-' + randomUUID() + '.json'), {});
  const recent = hub.history();
  assert.equal(recent.length, 100);
  assert.ok(recent.every((record) => record.report.passed));
  assert.equal(new Set(recent.map((record) => record.key)).size, 100);
  assert.ok(recent.every((r, i) => !i || recent[i - 1].savedAt >= r.savedAt));
  const elsewhere = join(paths.dir, 'redirected');
  symlinkSync(paths.data, elsewhere);
  const linked = createHub({ ...paths, data: elsewhere });
  assert.throws(() => linked.history(), /directory/);
  await assert.rejects(linked.ingest(preview.report, recipe), /symlink/);
});

test('CLI resolves paths and versions, compiles the catalog and verifies real host reports', (t) => {
  const { dir, cli, command } = checkout(t);
  assert.match(command(['--help']), /QNX Hub/);
  assert.match(command(['serve', '70000'], 2), /port/);
  assert.match(command(['show'], 2), /arguments/);
  const doctor = cli('doctor');
  assert.equal(doctor.platform, process.platform);
  assert.equal(doctor.sshAlias, false);
  assert.deepEqual(cli('history'), []);
  assert.deepEqual(cli('show', 'host.json'), recipe);
  assert.deepEqual(cli('publish', 'host.json'), recipe);
  assert.deepEqual(cli('publish', 'native.json'), native);
  assert.match(command(['publish', 'host.json'], 2), /already exists/);
  assert.deepEqual(cli('show', recipe.id + '@' + recipe.version), recipe);
  assert.equal(cli('list').length, 2);
  assert.equal(cli('match', 'examples/mailbox.c').matches[0].id, native.id);
  assert.match(command(['check']), /Compiled 5 bundles/);
  assert.match(command(['run', native.id], 2), /QNX 8/);
  const report = cli('run', recipe.id);
  assert.equal(report.target, 'host');
  assert.deepEqual(
    cli('history').map((row) => row.report),
    [report],
  );
  writeJSON(join(dir, 'report.json'), report);
  const verdict = { consistent: true, passed: true, target: 'host', digest: report.digest };
  assert.deepEqual(cli('verify', 'report.json'), verdict);
  assert.deepEqual(cli('verify', 'report.json', 'host.json'), verdict);
  assert.deepEqual(
    cli('compare', 'report.json', 'report.json').map((row) => row.deltaNs),
    [0, 0],
  );
  writeJSON(join(dir, 'changed.json'), { ...report, passed: false });
  assert.match(command(['verify', 'changed.json'], 2), /verdict/);
});

test('CLI preserves over-budget measurements and distinguishes them from invalid inputs', (t) => {
  const { dir, command } = checkout(t);
  writeJSON(join(dir, 'strict.json'), { ...recipe, budgetNs: { pipe: 1 } });
  const failed = JSON.parse(command(['run', 'strict.json'], 1));
  assert.equal(failed.passed, false);
  assert.equal(failed.results[0].withinBudget, false);
  writeJSON(join(dir, 'failed.json'), failed);
  assert.match(command(['verify', 'failed.json'], 2), /version/);
  const checked = JSON.parse(command(['verify', 'failed.json', 'strict.json'], 1));
  assert.equal(checked.consistent, true);
  assert.equal(checked.passed, false);
  assert.equal(checked.digest, failed.digest);
});

async function cliHub(t, dir, options) {
  if (inMemory) {
    // Exercise the server from the same isolated checkout as install and export.
    const app = await import(pathToFileURL(join(dir, 'lib/server.mjs')));
    return testHub(t, app.hubServer());
  }
  const child = spawn(process.execPath, ['hub.mjs', 'serve', '0'], options);
  t.after(async () => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const exited = once(child, 'exit');
    child.kill();
    await exited;
  });
  const lines = createInterface({ input: child.stdout });
  const [line] = await once(lines, 'line', { signal: AbortSignal.timeout(10_000) });
  const address = line.match(/http:\/\/127\.0\.0\.1:(\d+)\//);
  assert.ok(address, line);
  return hubClient(Number(address[1]));
}

const exporter = inMemory ? 'In-process API (no CLI listener)' : 'CLI server';
test(exporter + ' exports the same native workflow as CLI install and ZIP, verified offline', async (t) => {
  const { dir, cli, command, options } = checkout(t);
  const { api, json } = await session(await cliHub(t, dir, options));
  const target = 'aarch64le';
  const input = { recipe: native, target };
  const bundle = await json('bundle', input);
  const download = await api('zip', input);
  assert.equal(download.headers['content-type'], 'application/zip');
  assert.equal(Number(download.headers['content-length']), download.bytes.length);
  assert.match(download.headers['content-disposition'], /attachment; filename="qnx-hub.zip"/);
  assert.match(bundle.workflow, /self-hosted, linux, qnx8, aarch64le/);
  assert.equal(bundle.workflow, bundle.files['.github/workflows/qnx-hub.yml']);
  const args = ['export', 'native.json', target, 'bundle.zip'];
  const result = cli(...args);
  assert.equal(result.digest, bundle.digest);
  assert.deepEqual(readFileSync(result.zip), download.bytes);
  command(args, 2);
  assert.deepEqual(readFileSync(result.zip), download.bytes);
  const install = ['install', 'native.json', target, 'project'];
  const { digest, installed } = cli(...install);
  assert.equal(digest, bundle.digest);
  assert.deepEqual(installed.sort(), Object.keys(bundle.files).sort());
  assert.match(command(install, 2), /overwrite/);
  for (const path of installed) {
    assert.equal(readFileSync(join(dir, 'project', path), 'utf8'), bundle.files[path]);
  }
  await t.test(
    'system unzip validates the archive and the extracted runner verifies its digest',
    (sub) => {
      const list = spawnSync('unzip', ['-Z1', 'bundle.zip'], { ...options, encoding: 'utf8' });
      if (list.error?.code === 'ENOENT') return sub.skip('No system unzip utility.');
      assert.ifError(list.error);
      assert.equal(list.status, 0, list.stderr);
      assert.deepEqual(list.stdout.trim().split('\n').sort(), installed);
      const extracted = join(dir, 'unpacked');
      mkdirSync(extracted);
      const unzip = spawnSync('unzip', ['-q', 'bundle.zip', '-d', extracted], options);
      assert.equal(unzip.status, 0, unzip.stderr.toString());
      for (const path of installed)
        assert.equal(readFileSync(join(extracted, path), 'utf8'), bundle.files[path]);
      const check = spawnSync(process.execPath, ['.qnxhub/run.mjs', '--verify', digest], {
        ...options,
        cwd: extracted,
        encoding: 'utf8',
        timeout: 10_000,
      });
      assert.equal(check.status, 0, check.stderr);
      assert.equal(check.stdout.trim(), digest);
    },
  );
});

test('Genome Lab reproduces packet loss, recovers values, verifies receipts and isolates native installs', async (t) => {
  const client = await isolatedHub(t);
  const { json, api } = await session(client);
  for (const path of [
    '/genome.mjs',
    '/genome.css',
    '/genome/model.mjs',
    '/genome/coordinates.mjs',
    '/genome/trace.mjs',
    '/genome/relay.c',
    '/helix.svg',
  ])
    await send(client, path);
  const config = { scenario: 'mixed', seed: 42, budget: 8, repair: false };
  const { report } = await json('genome/run', { config });
  assert.equal(report.summary.count, 384);
  assert.equal(report.summary.accepted, 368);
  assert.equal(report.summary.late, 8);
  const { report: repaired } = await json('genome/run', { config: { ...config, repair: true } });
  assert.equal(repaired.complete, true);
  assert.equal(repaired.passed, false);
  assert.equal(repaired.summary.late, 24);
  await json('genome/run', { config, target: 'x86_64' }, 400);
  await json('genome/import', { report: { ...report, passed: true } }, 400);
  await json('genome/import', { report }, 201);
  assert.equal((await json('genome/history')).length, 3);
  assert.deepEqual(await json('history'), []);
  const data = await json('genome/bundle', { config, target: 'aarch64le' });
  assert.equal(Object.keys(data.files).length, 7);
  const { bytes } = await api('genome/zip', { config, target: 'host' });
  assert.equal(bytes.readUInt32LE(0), 0x04034b50);
  const { simulate } = await import('../genome/model.mjs');
  const { inspect } = await import('../genome/trace.mjs');
  assert.equal(inspect(simulate(config)).lost, 131955478);
  assert.equal(inspect(simulate({ ...config, repair: true })).lost, 0);
});

test('every Hub entry point serves its navigation, scripts and styles locally', async (t) => {
  const client = await isolatedHub(t);
  const assets = new Set(['/icon.svg', '/helix.svg', '/chip.svg', '/icons.mjs']);
  for (const path of ['/', '/patch.html', '/release.html', '/twins.html']) {
    const html = (await send(client, path)).bytes.toString();
    assert.match(html, /<header [^>]*data-hub-nav=/);
    assert.match(html, /class="[^"]*mast-tools/);
    assert.match(html, /href="\/style\.css"/);
    const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]);
    assert.equal(ids.length, new Set(ids).size, path + ' has duplicate IDs');
    for (const [, url] of html.matchAll(/<(?:script|link|img)\s[^>]*?(?:href|src)="([^"]+)"/g)) {
      assert.match(url, /^\/[^/]/, 'Non-local asset in ' + path);
      assets.add(url);
    }
  }
  for (const url of assets) {
    const { bytes, headers } = await send(client, url);
    const type = url.endsWith('.svg') ? 'image/svg+xml' : url.endsWith('.css') ? 'text/css' : 'text/javascript';
    assert.ok(headers['content-type'].startsWith(type), url);
    assert.ok(bytes.length > 0, url);
  }
});

test('the checked-in landing illustration can be reproduced offline', (t) => {
  const { dir } = workspace(t);
  const generator = join(dir, 'draw-stack.mjs');
  cpSync(join(ROOT, 'web/draw-stack.mjs'), generator);
  const result = spawnSync(process.execPath, [generator], { cwd: dir, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(readFileSync(join(dir, 'chip.svg')), readFileSync(join(ROOT, 'web/chip.svg')));
});

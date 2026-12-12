import assert from 'node:assert/strict';
import test from 'node:test';
import { deflateRawSync } from 'node:zlib';
import { zip } from '../lib/archive.mjs';
import { compareAudits } from '../web/audit.mjs';
import { readAuditSelection } from '../web/audit-ui.mjs';

const archive = (data, name = 'app.zip') => new File([data], name, { type: 'application/zip' });
const scan = data => readAuditSelection({ files: [archive(data)] });
const index = (data, commentLength = 0) => data.readUInt32LE(data.length - 6 - commentLength);
const single = () => zip({ 'repo/main.c': 'pipe(0);' });

test('picked and dropped ZIPs compare like folders and never include archive names or source in reports', async () => {
  const project = (root, version) => ({
    [root + '/CMakeLists.txt']: 'find_package(OpenSSL ' + version + ' REQUIRED)',
    [root + '/src/main.c']: '// confidential\n#include <sys/epoll.h>\npipe(0);',
    [root + '/lib/main.c']: 'MsgSend(0);',
    [root + '/vendor/hidden.c']: 'fork();',
    [root + '/data.zip']: 'not another archive',
  });
  const first = project('app-v1', '1.1');
  const folder = Object.entries(first).map(([path, text]) =>
    Object.assign(new File([text], path.split('/').at(-1)), { webkitRelativePath: path }));
  const before = await scan(zip(first));
  assert.deepEqual(before.report, (await readAuditSelection({ files: folder })).report);
  assert.equal(before.report.summary.files, 3);
  assert.doesNotMatch(JSON.stringify(before.report), /confidential|app-v1|app\.zip/);
  const file = archive(zip(project('app-v2', '3.0')), 'release.ZIP');
  const after = await readAuditSelection({ entries: [{ name: file.name, isFile: true, file: done => done(file) }] });
  assert.equal(after.name, 'release.ZIP');
  const diff = compareAudits(before.report, after.report);
  assert.equal(diff.retained, 2);
  assert.equal(diff.dependencies.changed[0].after.version, '3.0');
  assert.equal(diff.incomplete, false);
  await assert.rejects(readAuditSelection({ files: [file, file] }), /one ZIP/);
  await assert.rejects(readAuditSelection({ files: [file, new File([''], 'main.c')] }), /one ZIP/);
  await assert.rejects(scan(zip({ 'vendor/bad.c': 'fork();' })), /C\/C\+\+/);
});

test('scan limits and skipped files use the same paths, order and partial flags as a folder', async () => {
  const { report } = await scan(zip({
    'src/main.c': 'pipe(0);', 'data/b.c': '\0', 'data/c.c': Buffer.from([255]),
    'src/large.c': 'x'.repeat(1048577), 'build/ignored.c': 'fork();',
  }));
  assert.deepEqual(report.skipped, [
    { path: 'data/b.c', reason: 'Binary file' },
    { path: 'data/c.c', reason: 'Invalid UTF-8' },
    { path: 'src/large.c', reason: 'Over 1 MiB' },
  ]);
  assert.equal(report.probes[0].path, 'src/main.c');
  assert.equal(compareAudits(report, report).incomplete, true);
});

// Rewrite both names, including the local copy, to test paths our ZIP writer rejects.
function rename(data, from, to) {
  const name = Buffer.from(to);
  assert.equal(name.length, from.length);
  for (const pos of [data.indexOf(from), data.lastIndexOf(from)]) name.copy(data, pos);
  return data;
}

test('an explicit Git-style directory is stripped once and retains nested source paths', async () => {
  const data = rename(zip({ 'app-': '', 'app/src/main.c': 'pipe(0);' }), 'app-', 'app/');
  data.writeUInt32LE(0x10, index(data) + 38);
  const { report } = await scan(data);
  assert.equal(report.probes[0].path, 'src/main.c');
  data.writeUInt32LE(0o100644 * 65536, index(data) + 38);
  await assert.rejects(scan(data), /regular files/);
});

test('Finder metadata beside the project preserves paths across releases', async () => {
  const text = '#include <sys/epoll.h>';
  const first = zip({ '__MACOSX-': '', '__MACOSX/._app-v1': '', 'app-v1/src/main.c': text });
  rename(first, '__MACOSX-', '__MACOSX/');
  first.writeUInt32LE(0x10, index(first) + 38);
  const before = await scan(first);
  const after = await scan(zip({
    '.DS_Store': 'metadata', '__MACOSX/app-v2/src/main.c': 'fork();', 'app-v2/src/main.c': text,
  }));
  assert.equal(before.report.findings[0].path, 'src/main.c');
  assert.deepEqual(after.report, before.report);
  assert.equal(compareAudits(before.report, after.report).retained, 1);
});

test('metadata alone cannot supply a project or bypass ZIP validation', async () => {
  await assert.rejects(scan(zip({ '__MACOSX/main.c': 'pipe(0);' })), /C\/C\+\+/);
  const paths = zip({ '__MACOSX/ok/file': '', 'app/src/main.c': '' });
  await assert.rejects(scan(rename(paths, '__MACOSX/ok/file', '__MACOSX/../file')), /path/);
  const headers = zip({ '__MACOSX/._file': '', 'app/src/main.c': '' });
  headers[30] ^= 1;
  await assert.rejects(scan(headers), /inconsistent/);
});

test('all names are checked before filtering or root stripping, including implicit parents', async () => {
  for (const path of ['/a.c', '../a.c', 'x/../a.c', 'a//b.c', 'x\\a.c', 'a:b.c', 'a./b.c', 'a /b.c',
    'x/\0.c', 'x/./a.c', 'x/\u202ec.c', 'x/'.repeat(34) + 'a.c']) {
    const source = 'x'.repeat(Buffer.byteLength(path));
    const files = zip({ 'main.c': '', [source]: '' });
    await assert.rejects(scan(rename(files, source, path)), /path|levels/);
  }
  for (const names of [['app/A.c', 'app/a.c'], ['src/a.c', 'SRC/b.c'], ['x', 'x/y.c']])
    await assert.rejects(scan(zip(Object.fromEntries(names.map(s => [s, ''])))), /conflicting/);
  await assert.rejects(scan(rename(zip({ 'a.c': '', 'b.c': '' }), 'b.c', 'a.c')), /Duplicate/);
  await assert.rejects(scan(rename(zip({ 'a.c': '', 'bbb.c': '' }), 'bbb.c', Buffer.from([0xff, 98, 98, 46, 99]))), /UTF-8/);
  const unicode = zip({ 'xx.c': '', 'yyy.c': '' });
  await assert.rejects(scan(rename(rename(unicode, 'xx.c', 'é.c'), 'yyy.c', 'e\u0301.c')), /conflicting/);
});

test('corrupt bodies, mismatched headers, overlapping entries and malformed ZIPs fail atomically', async () => {
  for (const data of [Buffer.alloc(0), single().subarray(0, -1), Buffer.concat([single(), Buffer.of(0)])])
    await assert.rejects(scan(data), /Invalid/);
  for (const change of [
    (b, i) => { b[i - 1] ^= 1; },
    b => { b[30] ^= 1; },
    b => { b[14] ^= 1; },
    b => b.writeUInt16LE(0xffff, 28),
    (b, i) => b.writeUInt32LE(1, i + 42),
    (b, i) => b.writeUInt16LE(0xffff, i + 28),
    (b, i) => b.writeUInt32LE(0, i),
    b => b.writeUInt32LE(0, b.length - 6),
  ]) {
    const data = single();
    change(data, index(data));
    await assert.rejects(scan(data), /Invalid|checksum/);
  }
  const overlap = zip({ 'a.c': 'pipe(0);', 'b.c': 'MsgSend(0);' });
  overlap.writeUInt32LE(0, index(overlap) + 46 + 3 + 42);
  await assert.rejects(scan(overlap), /inconsistent/);
});

test('unsupported metadata and excessive budgets fail before any decompression', async () => {
  await assert.rejects(readAuditSelection({ files: [{ name: 'large.zip', size: 32 * 1024 * 1024 + 1 }] }), /32 MiB/);
  for (const [change, expected] of [
    [(b, i) => b.writeUInt16LE(1, i + 8), /unencrypted/],
    [(b, i) => b.writeUInt16LE(12, i + 10), /deflated/],
    [(b, i) => b.writeUInt32LE(0o120777 * 65536, i + 38), /link/],
    [b => b.writeUInt16LE(1, b.length - 18), /Multi-volume/],
    [b => b.writeUInt32LE(0xffffffff, b.length - 6), /ZIP64/],
    [b => b.writeUInt32LE(20001 * 65537, b.length - 14), /20,000/],
    [b => b.writeUInt32LE(4 * 1024 * 1024 + 1, b.length - 10), /4 MiB/],
    [(b, i) => b.writeUInt32LE(128 * 1024 * 1024 + 1, i + 24), /128 MiB/],
  ]) {
    const data = single();
    change(data, index(data));
    await assert.rejects(scan(data), expected);
  }
});

// Simulate a streaming writer, with Git-style extended timestamps and a comment.
function deflated(source, signed = true) {
  const data = zip({ 'app-v1/main.c': source });
  const local = data.subarray(0, 30 + data.readUInt16LE(26));
  const central = data.subarray(index(data), -22), end = data.subarray(-22);
  const compressed = deflateRawSync(source);
  const extra = Buffer.from([0x55, 0x54, 5, 0, 1, 0, 0, 0, 0]);
  central.writeUInt16LE(8, 8);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(compressed.length, 20);
  central.writeUInt16LE(extra.length, 30);
  central.copy(local, 4, 6, 32);
  local.fill(0, 14, 26);
  const descriptor = central.subarray(16, 28);
  const marker = signed ? Buffer.from([0x50, 0x4b, 7, 8]) : Buffer.alloc(0);
  const header = Buffer.concat([local, extra, compressed, marker, descriptor]);
  const comment = Buffer.from('a'.repeat(40));
  end.writeUInt32LE(central.length + extra.length, 12);
  end.writeUInt32LE(header.length, 16);
  end.writeUInt16LE(comment.length, 20);
  return Buffer.concat([header, central, extra, end, comment]);
}

test('deferred lengths, CRCs and extra fields must match the directory', async () => {
  const data = deflated('pipe(0);');
  const central = index(data, 40);
  data[central - 1] ^= 1;
  await assert.rejects(scan(data), /inconsistent/);
  for (const code of [0x7075, 0x0001, 0x9901]) {
    const bad = deflated('pipe(0);');
    bad.writeUInt16LE(code, 30 + bad.readUInt16LE(26));
    await assert.rejects(scan(bad), /unsupported/);
  }
});

test('raw deflate streams honor signed and unsigned descriptors and reject overproduction', async t => {
  try { new DecompressionStream('deflate-raw'); }
  catch {
    await assert.rejects(scan(deflated('pipe(0);')), /browser/);
    return t.skip('Raw deflate unavailable in this version of Node');
  }
  for (const signed of [false, true]) {
    const { report } = await scan(deflated('pipe(0);', signed));
    assert.equal(report.probes[0].path, 'main.c');
  }
  const bad = deflated('x'.repeat(2 * 1024 * 1024));
  const central = index(bad, 40);
  bad.writeUInt32LE(3, central + 24);
  bad.writeUInt32LE(3, central - 4);
  await assert.rejects(scan(bad), /expanded size/);
});

test('stored files still work without raw deflate support, and discarded imports produce no results', async () => {
  const saved = globalThis.DecompressionStream;
  try {
    globalThis.DecompressionStream = undefined;
    await assert.rejects(scan(deflated('pipe(0);')), /browser/);
    assert.equal((await scan(single())).report.summary.files, 1);
  } finally {
    globalThis.DecompressionStream = saved;
  }
  let active = true;
  const pending = readAuditSelection({ files: [archive(single())] }, () => active);
  active = false;
  assert.equal(await pending, undefined);
});

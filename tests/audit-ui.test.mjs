import assert from 'node:assert/strict';
import test from 'node:test';
import { readAuditSelection } from '../web/audit-ui.mjs';
import { compareAudits } from '../web/audit.mjs';

function file(path, body) {
  const source = new File([body], path.split('/').at(-1));
  Object.defineProperty(source, 'webkitRelativePath', { value: path.includes('/') ? path : '' });
  return source;
}

test('folder inputs compare paths relative to the project root and keep source text out of the result', async () => {
  const scan = (root, version) => readAuditSelection({ files: [
    file(root + '/CMakeLists.txt', 'find_package(OpenSSL ' + version + ' REQUIRED)'),
    file(root + '/src/main.c', '// private detail\n#include <sys/epoll.h>\npipe(0);'),
    file(root + '/build/main.c', 'MsgSend(0);'),
  ] });
  const { name, report } = await scan('project-1', '1.1');
  assert.equal(name, 'project-1');
  assert.equal(report.findings[0].path, 'src/main.c');
  assert.equal(report.findings[0].line, 2);
  assert.deepEqual(report.recipe.steps, ['pipe']);
  assert.doesNotMatch(JSON.stringify(report), /project-1|private detail/);
  const delta = compareAudits(report, (await scan('project-2', '3.0')).report);
  assert.equal(delta.retained, 2);
  assert.equal(delta.dependencies.changed[0].after.version, '3.0');
});

test('a directory drop reads every batch and skips ignored folders without opening them', async () => {
  const entry = (name, text) => ({ name, isFile: true, file: resolve => resolve(file(name, text)) });
  const directory = (name, ...batches) => ({
    isDirectory: true, name,
    createReader: () => ({ readEntries: done => done(batches.shift() || []) }),
  });
  const folder = directory('source',
    [directory('src', [entry('one.c', 'pipe(0);')], [entry('two.c', 'MsgSend(0);')])],
    [{ name: 'vendor', isDirectory: true }, entry('Makefile', 'CC = gcc')],
  );
  const { report } = await readAuditSelection({ entries: [folder] });
  assert.equal(report.summary.files, 3);
  assert.deepEqual(report.probes.map(p => p.path), ['src/one.c', 'src/two.c']);
});

test('incomplete inputs remain visible, duplicate paths fail and cancelled reads cannot replace a report', async () => {
  const valid = file('main.c', 'clock_gettime(0, 0);');
  const { report } = await readAuditSelection({ files: [
    valid, file('large.c', new Uint8Array(1048577)), file('binary.c', '\0'), file('invalid.c', new Uint8Array([255])),
  ] });
  assert.equal(report.summary.files, 1);
  assert.equal(report.summary.skipped, 3);
  assert.deepEqual(report.skipped.map(f => f.reason), ['Binary file', 'Invalid UTF-8', 'Over 1 MiB']);
  assert.equal(compareAudits(report, report).incomplete, true);
  await assert.rejects(readAuditSelection({ files: [valid, valid] }), /Duplicate path/);
  await assert.rejects(readAuditSelection({ files: [file('index.md', '')] }), /C\/C\+\+/);
  assert.equal(await readAuditSelection({ files: [valid] }, () => false), undefined);
});

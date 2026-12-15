import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { probeSources } from '../ports/check.mjs';
import { cases, checkReport, reportLimit } from '../web/port-report.mjs';

const receipt = id => readFileSync(new URL('../ports/' + id + '/host.txt', import.meta.url), 'utf8')
  .replaceAll('\r\n', '\n');
const targets = ['qnx-x86_64', 'qnx-aarch64'];

for (const [id, count] of Object.entries({ sqlite: 4, zlib: 3, curl: 3, libpng: 2 })) {
  test(`${id} host receipt matches the exact runner, probe and ordered observations`, () => {
    const { runner, probe, digest } = probeSources(id);
    assert.equal(digest, createHash('sha256').update(runner + '\0' + probe).digest('hex'));
    const text = receipt(id);
    const result = checkReport(id, digest, text, 'host');
    assert.equal(result.id, id);
    assert.equal(result.source, digest);
    assert.equal(result.target, 'host');
    assert.equal(result.rows.length, count);
    assert.equal(text.split('\n')[1], `library=${id} version=${result.version}`);
    assert.deepEqual(result.rows.map(row =>
      Object.entries(row).map(([key, value]) => key + '=' + value).join(' ')), cases[id]);
    assert.deepEqual(checkReport(id, digest, text.replaceAll('\n', '\r\n')), result);
    for (const target of targets)
      assert.throws(() => checkReport(id, digest, text, target), /host.*Expected/);

    for (const line of cases[id]) {
      const changed = text.replace(line, line.replace('status=', 'status=wrong_'));
      assert.throws(() => checkReport(id, digest, changed), /Unexpected result/);
    }
  });
}

const text = receipt('sqlite');
const { digest } = probeSources('sqlite');
const verify = (input, required) => checkReport('sqlite', digest, input, required);

test('a different source revision, library or malformed version cannot reuse a receipt', () => {
  assert.throws(() => checkReport('toString', digest, text), /Unknown/);
  assert.throws(() => checkReport('sqlite', digest.slice(1), text), /Unknown/);
  assert.throws(() => verify(text.replace(digest, probeSources('zlib').digest)), /source differs/i);
  assert.throws(() => verify(text.replace('library=sqlite', 'library=zlib')), /library/i);
  for (const version of ['', 'v1', '3.2 extra', '1'.repeat(63) + '.2'])
    assert.throws(() => verify(text.replace(/version=.+/, 'version=' + version)), /version/i);
});

test('missing, extra, duplicated and reordered lines fail verification', () => {
  const [first, second] = cases.sqlite;
  for (const invalid of [
    text.slice(0, -1), text.slice(0, text.indexOf('hub_end')), text + '\n', text + text,
    text.replace('hub_end=ok', 'hub_end=error'), text.replace(first + '\n', ''),
    text.replace(second, first), text.replace(first + '\n' + second, second + '\n' + first),
  ]) assert.throws(() => verify(invalid));
});

test('only bounded plain text with a single valid header is accepted', () => {
  assert.equal(reportLimit, 4096);
  for (const invalid of [null, Buffer.from(text), text.padEnd(reportLimit + 1),
    text + '\0', text + '\u007f', text + 'é', text + '\t'])
    assert.throws(() => verify(invalid), /plain text/i);
  for (const invalid of [text.replace('hub_port=1', 'hub_port=2'),
    text.replace('system=', 'extra=1 system='), text.replace('machine=', 'machine=bad/'),
    text.replace(/arch=\S+/, 'arch=invalid'), text.replace('\n', '\r')])
    assert.throws(() => verify(invalid), /header/i);
});

// These synthetic headers exercise the parser only. No target receipt is written.
test('QNX fixtures enforce release, binary architecture and the required target', () => {
  const fixture = (machine, arch, release = '8.0.0') =>
    text.replace(/system=.+/, `system=QNX release=${release} machine=${machine} arch=${arch}`);
  for (const [machine, arch] of [['x86pc', 'x86_64'], ['board', 'aarch64']]) {
    const sample = fixture(machine, arch);
    const target = 'qnx-' + arch;
    assert.equal(verify(sample, target).target, target);
    assert.equal(verify(sample).machine, machine);
    for (const other of ['host', ...targets.filter(t => t !== target)])
      assert.throws(() => verify(sample, other), /Expected/);
  }
  for (const release of ['7.1.0', '8.1.0', '8.0beta', '8.0.'])
    assert.throws(() => verify(fixture('x86pc', 'x86_64', release)));
  assert.throws(() => verify(fixture('board', 'other')));
  const aliases = { x86_64: ['x86pc', 'x86_64', 'amd64'], aarch64: ['arm64', 'aarch64'] };
  for (const [arch, names] of Object.entries(aliases)) {
    const wrong = arch === 'x86_64' ? 'aarch64' : 'x86_64';
    for (const machine of names.flatMap(name => [name, name.toUpperCase()])) {
      assert.equal(verify(fixture(machine, arch), 'qnx-' + arch).machine, machine);
      assert.throws(() => verify(fixture(machine, wrong), 'qnx-' + wrong), /architectures disagree/);
    }
  }
});

test('CLI --require verifies saved text without invoking a compiler', () => {
  const run = target => spawnSync(process.execPath, ['ports/check.mjs', 'sqlite', '--verify',
    'ports/sqlite/host.txt', '--require', target], {
    cwd: new URL('../', import.meta.url), encoding: 'utf8', timeout: 10000, env: { PATH: '' },
  });
  const host = run('host');
  assert.equal(host.status, 0, host.stderr);
  assert.ok(host.stdout.includes(digest));
  for (const target of [...targets, 'any']) {
    const result = run(target);
    assert.equal(result.status, 1, result.stderr);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, target === 'any' ? /Usage/ : /host.*Expected/);
  }
});

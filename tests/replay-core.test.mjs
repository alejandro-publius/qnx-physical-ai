import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { encodeCase, evaluate, validateCase } from '../replay/model.mjs';
import { runReplay, verifyReplay } from '../replay/evidence.mjs';

const example = {
  schema: 'qnx-hub/replay-v1',
  id: 'display-reconnect',
  events: [
    { generation: 1, sequence: 9, value: 20 },
    { generation: 2, sequence: 1, value: 21 },
    { generation: 1, sequence: 10, value: 22 },
    { generation: 2, sequence: 2, value: 23 },
  ],
};
const fixed = [20, 21, 21, 23];
const legacy = [20, 21, 22, 23];

test('replay cases have canonical field order, an independent copy and exact wire bytes', () => {
  const { events, id, schema } = structuredClone(example);
  const input = { events, id, schema };
  input.events[0] = { value: 20, sequence: 9, generation: 1 };
  const copy = validateCase(input);
  assert.equal(JSON.stringify(copy), JSON.stringify(example));
  input.events[0].value = 11;
  assert.equal(encodeCase(copy), '4\n1 9 20\n2 1 21\n1 10 22\n2 2 23\n');
  assert.equal(encodeCase({ ...copy, id: 'a'.repeat(48), events: Array(64).fill({
    generation: 999, sequence: 999, value: 99,
  }) }).length, 707);
});

test('replay cases reject extra data, accessors, noncanonical IDs and out-of-range fields', () => {
  const event = example.events[0];
  for (const id of ['', '0abc', 'A', '-a', 'a-', 'a--b', 'a\n', '../b', 'x'.repeat(49), 1]) {
    assert.throws(() => validateCase({ ...example, id }));
  }
  let read = false;
  const accessor = { ...event, get value() { read = true; return 2; } };
  for (const bad of [
    null, [], { ...example, schema: 1 }, { ...example, command: 'ignored' },
    { ...example, [Symbol()]: 2 }, Object.create(example),
  ]) assert.throws(() => validateCase(bad));
  for (const events of [
    [], new Array(2), Array(65).fill(event), Object.assign([event], { extra: 1 }),
    [accessor], [{ ...event, [Symbol()]: 2 }], [{ ...event, generation: 0 }],
    [{ ...event, sequence: 1000 }], [{ ...event, sequence: '1' }], [{ ...event, value: 100 }],
    [{ ...event, value: 1.1 }], [{ ...event, value: -0 }], [{ ...event, extra: true }],
  ]) assert.throws(() => validateCase({ ...example, events }));
  assert.equal(read, false);
});

test('oracle ignores repeats, backwards sequences and old feeds even with a higher sequence', () => {
  const scenario = { ...example, events: [
    ...example.events, { generation: 2, sequence: 2, value: 83 },
    { generation: 2, sequence: 1, value: 99 }, { generation: 3, sequence: 1, value: 0 },
  ] };
  assert.equal(evaluate(scenario, [...fixed, 23, 23, 0]).passed, true);
  const actual = [...legacy];
  const failed = evaluate(example, actual);
  actual[2] = 21;
  assert.deepEqual(failed, { passed: false, firstMismatch: 3, expected: fixed, actual: legacy });
  assert.equal(evaluate(example, [0, 0, 0, 0]).firstMismatch, 1);
  for (const bad of [
    null, [], fixed.slice(0, 3), [...fixed, 0], [20, '21', 21, 23], [20, 21, 21, -1],
    [20, 21, 21, 100], [20, 21, 21, 1.2], [20, 21, , 23], { actual: fixed },
  ]) assert.throws(() => evaluate(example, bad));
});

test('two independently compiled displays use the same case and expose the same legacy failure', async () => {
  const hashes = new Set();
  const digest = createHash('sha256').update(JSON.stringify(example)).digest('hex');
  for (const consumer of ['scoreboard', 'platform']) {
    for (const mode of ['fixed', 'legacy']) {
      const report = await runReplay(example, consumer, mode);
      assert.equal(report.target, 'host');
      assert.equal(report.consumer, consumer);
      assert.equal(report.mode, mode);
      assert.equal(report.caseSha256, digest);
      hashes.add(report.runtimeSha256);
      assert.deepEqual(report.actual, mode === 'fixed' ? fixed : legacy);
      assert.equal(report.firstMismatch, mode === 'fixed' ? null : 3);
      assert.deepEqual(verifyReplay(report), report);
    }
  }
  assert.equal(hashes.size, 4);
});

test('report verification binds source, application, target, case and verdict', async () => {
  const report = await runReplay(example);
  for (const change of [
    { consumer: 'platform' }, { mode: 'legacy' }, { target: 'x86_64' }, { target: 'QNX' },
    { caseSha256: 'a'.repeat(64) }, { runtimeSha256: null }, { scenario: { ...example, id: 'other' } },
    { expected: legacy }, { actual: legacy }, { firstMismatch: 0 }, { passed: 1 }, { extra: false },
  ]) assert.throws(() => verifyReplay({ ...report, ...change }));
  await assert.rejects(runReplay(example, 'other'), /scoreboard/);
  await assert.rejects(runReplay(example, 'platform', 'other'), /legacy/);
  await assert.rejects(runReplay(example, 'platform', 'fixed', 'other'), /x86_64/);
});

function workspace(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'hub replay CLI-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const source = file => fileURLToPath(new URL('../replay/' + file, import.meta.url));
  const path = file => join(cwd, file);
  function run(code, ...args) {
    const result = spawnSync(process.execPath, ['cli.mjs', ...args], {
      cwd, encoding: 'utf8', timeout: 65_000, env: { PATH: process.env.PATH, TMPDIR: cwd },
    });
    assert.ifError(result.error);
    assert.equal(result.status, code, args.join(' ') + ' ' + result.stderr);
    if (code === 2) {
      assert.equal(result.stdout, '');
      assert.ok(result.stderr);
    } else return JSON.parse(result.stdout);
  }
  for (const file of ['cli.mjs', 'model.mjs', 'evidence.mjs']) copyFileSync(source(file), path(file));
  writeFileSync(path('case.json'), JSON.stringify(example));
  return { run, source, path };
}

test('standalone CLI checks external observations without a compiler or consumer source files', t => {
  const { run, path } = workspace(t);
  for (const [values, status] of [[fixed, 0], [legacy, 1], [[20], 2]]) {
    writeFileSync(path('observed.json'), JSON.stringify(values));
    const result = run(status, 'check', 'case.json', 'observed.json');
    if (status < 2) assert.deepEqual(result, evaluate(example, values));
  }
  writeFileSync(path('observed.json'), ' '.repeat(65537) + JSON.stringify(fixed));
  run(2, 'check', 'case.json', 'observed.json');
  writeFileSync(path('observed.json'), JSON.stringify(fixed));
  symlinkSync(path('case.json'), path('link.json'));
  run(2, 'check', 'link.json', 'observed.json');
  run(2, 'run', 'case.json', 'scoreboard', 'fixed', 'host', 'extra');
});

test('relocated CLI keeps policy misses as reports, rejects stale code and never falls back to host', t => {
  const { run, path, source } = workspace(t);
  for (const name of ['run.sh', 'transport.h', 'scoreboard.c']) copyFileSync(source(name), path(name));
  const report = run(1, 'run', 'case.json', 'scoreboard', 'legacy');
  writeFileSync(path('report.json'), JSON.stringify(report));
  assert.deepEqual(run(1, 'verify', 'report.json'), report);
  run(2, 'run', 'case.json', 'scoreboard', 'legacy', 'aarch64le');
  writeFileSync(path('scoreboard.c'), '/* source changed */\n');
  run(2, 'verify', 'report.json');
  for (const line of ["printf '20\\n'", "printf '20\\n21\\n21\\n023\\n'", "printf '%0200d' 1"]) {
    writeFileSync(path('run.sh'), 'cat >/dev/null\n' + line + '\n');
    run(2, 'run', 'case.json', 'scoreboard', 'fixed');
  }
});

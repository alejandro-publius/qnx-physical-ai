import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {archive, verifyBoot} from '../tools/pulse-guard/target/verify.mjs';
import {gate, parseReport} from '../tools/port-review/gate.mjs';

const dir = fileURLToPath(new URL('../tools/pulse-guard/', import.meta.url));
const boots = archive();
const digest = text => createHash('sha256').update(text).digest('hex');
const scratch = t => {
  const cwd = mkdtempSync(join(tmpdir(), 'qnx sweep '));
  t.after(() => rmSync(cwd, {recursive: true, force: true}));
  return cwd;
};

test('both guests reproduced the same two collisions over four pause schedules', () => {
  assert.deepEqual(boots.map(b => b.cpu), [1, 2]);
  for (const b of boots) {
    const lines = readFileSync(join(dir, 'evidence/x86_64-' + b.cpu, 'serial.log'), 'utf8').split('\r\n');
    assert.equal(b.rows.length, 1026);
    assert.equal(b.trials.length, 100);
    for (const t of b.trials) {
      assert.equal(t.mode, (t.n - 1) % 4);
      assert.deepEqual(t.errors.map(r => r.gap + 41), [553, 1065]);
      for (const r of t.errors) assert.equal(lines[r.line - 1], r.raw);
    }
    assert.equal(b.rows[1023].line, 1049);
    assert.deepEqual(b.rows[1023].decisions, {
      8: {stale: true, valid: true}, 9: {stale: true, valid: true}, lease: {stale: false, valid: true}
    });
    for (const gap of [1023, 1025, 1026]) assert.equal(b.rows[gap - 1].decisions[9].stale, false);
  }
});

test('the sweep parser checks the target, row order, errors, attempts and digest independently of file hashes', () => {
  const b = boots[0];
  const first = b.trials[0], second = b.trials[1];
  const line = second.errors[1].raw + '\n';
  const cut = b.raw.indexOf('TRIAL 2 ');
  const tail = b.raw.slice(cut);
  const edits = [
    b.raw.replace('QNX 8.0.0', 'HOST -'), b.raw.replace('x86_64 1', 'x86_64 2'),
    b.raw.replace(b.source, '0'.repeat(64)), b.raw.replace(b.run, '0'.repeat(32)),
    b.raw.replace(first.sender, b.observer), b.raw.replace(second.sender, first.sender),
    b.raw.replace('TRIAL 2 ', 'TRIAL 1 '), b.raw.replace(/(TRIAL 2 \d+) 1/, '$1 3'),
    b.raw.replace(b.rows[23].raw, b.rows[22].raw), b.raw.replace(b.rows[32].raw, b.rows[32].raw + ' 0'),
    b.raw.replace('1024 0 513 1 1 1 1 1 0 1', '1024 0 513 1 1 1 0 1 0 1'),
    b.raw.slice(0, cut) + tail.replace(line, ''), b.raw.slice(0, cut) + tail.replace(line, line + line),
    b.raw.replace('f5044330', 'f5044331'), b.raw.replace('1026 2 1 0', '1026 2 0 0'),
    b.raw.replace(second.check, first.check), b.raw.replace('END\n', ''), b.raw + 'EXTRA\n'
  ];
  for (const raw of edits) {
    assert.notEqual(raw, b.raw);
    assert.throws(() => PulseSweep.parse({...b, raw}));
  }
  assert.throws(() => PulseSweep.report([], '9'));
});

test('changing a local file, re-hashing a wrong boot, or altering the source breaks verification', t => {
  const cwd = scratch(t);
  const original = join(dir, 'evidence/x86_64-1');
  const utf = name => readFileSync(join(original, name), 'utf8');
  const manifest = utf('verified.sha256');
  for (const [name, pattern, change] of [
    ['serial.log', 'HUB-SERIAL-ONLY-v1', 'HUB-SERIAL-ONLY-v2'],
    ['serial.log', 'HUB-SWEEP-ELF-', 'HUB-SWEEP-ELF-0'],
    ['serial.log', 'PULSE-SWEEP 2 QNX', 'PULSE-SWEEP 2 HOST'],
    ['serial.log', 'PULSE-SWEEP 2 QNX', 'HUB-FAILED\r\nPULSE-SWEEP 2 QNX'],
    ['source.sha256', /^[a-f0-9]{64}/, '0'.repeat(64)],
    ['image.sha256', /^[a-f0-9]{64}/, 'f'.repeat(64)],
    ['finished-utc', /^\d{4}/, '2000'],
    ['run-id', /^[a-f0-9]{32}/, '0'.repeat(32)]
  ]) {
    cpSync(original, cwd, {recursive: true});
    const raw = utf(name), changed = raw.replace(pattern, change);
    assert.notEqual(raw, changed);
    writeFileSync(join(cwd, name), changed);
    assert.throws(() => verifyBoot(cwd), /changed/);
    writeFileSync(join(cwd, 'verified.sha256'), manifest.replace(digest(raw), digest(changed)));
    assert.throws(() => verifyBoot(cwd, boots[0].pin), /manifest changed/);
    assert.throws(() => verifyBoot(cwd));
  }
});

test('saved decisions are checked against both original records including the chosen trial and row', () => {
  const pick = {rule: '9', cpu: 2, trial: 100, gap: 1024};
  const saved = PulseSweep.receipt(boots, pick);
  assert.equal(saved.failedTrials, 200);
  assert.equal(saved.failures.length, 2);
  assert.equal(saved.checks, 4104);
  assert.deepEqual(PulseSweep.restore(boots, JSON.stringify(saved)), saved);
  for (const patch of [
    {selection: {...pick, rule: 'lease'}}, {selection: {...pick, cpu: 1}}, {selection: {...pick, trial: 1}},
    {selection: {...pick, gap: 513}}, {failedTrials: 0}, {failures: []}, {manifests: saved.manifests.slice(1)},
    {line: 1}, {row: 'invented'}, {approved: true}, {source: 'other'}
  ]) assert.throws(() => PulseSweep.restore(boots, JSON.stringify({...saved, ...patch})));
  assert.throws(() => PulseSweep.restore(boots, ' '.repeat(8192)));
});

test('CLI and browser agree on QNX verdict, JUnit identities, losses and restoration', t => {
  const cwd = scratch(t);
  const put = (f, text) => writeFileSync(join(cwd, f), text);
  const read = f => readFileSync(join(cwd, f), 'utf8');
  const run = (args, status) => {
    const r = spawnSync(process.execPath, [join(dir, 'check.mjs'), ...args],
      {cwd, encoding: 'utf8', env: {...process.env, CC: '/no-host-compilation'}, timeout: 15000});
    assert.equal(r.status, status, [r.error, r.stderr, r.stdout].join('\n'));
    return r.stdout;
  };
  const qnx = ['--target', 'qnx'];
  const pick = {rule: '9', cpu: 1, gap: 1024, trial: 1};
  put('review.json', JSON.stringify(PulseSweep.receipt(boots, pick)));
  const bad = run([...qnx, '--review', 'review.json', '--junit', 'nine.xml'], 1);
  assert.match(bad, /Review matches .* R1065 .* line 1049/);
  assert.match(bad, /9-bit +64\/64 through R553 · 200\/200 trials failed · R1065.stale/);
  assert.match(run([...qnx, '--junit', 'tickets.xml'], 0), /Ticket +64\/64 through R553 · 0\/200 trials failed/);
  run([...qnx, '--rule', '8'], 1);
  run([...qnx, '--rule', '9'], 1);
  run([...qnx, '--junit', 'nine.xml'], 2);
  assert.equal(read('nine.xml'), PulseSweep.junit(boots, '9'));
  assert.equal(read('tickets.xml'), PulseSweep.junit(boots, 'lease'));
  const prior = parseReport(read('tickets.xml')), candidate = parseReport(read('nine.xml'));
  assert.equal(gate(prior, candidate).lost, 2);
  assert.equal(gate(prior, candidate, prior).retained, 4104);
  assert.match(read('nine.xml'), /classname="hub.pulse.qnx.x86_64.cpu2" name="R1065.stale"><failure /);
  assert.doesNotMatch(read('nine.xml'), /hub.pulse.host/);
  put('wrong.json', read('review.json').replace('R1065', 'R1'));
  for (const args of [['--guard', 'x.h'], ['--review', 'wrong.json'], ['--target', 'host'],
    ['--review', 'review.json', '--rule', '9']]) run([...qnx, ...args], 2);
  run(['--review', 'review.json'], 2);
  run(['--target', 'other'], 2);
});

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { examplePack, junit, runPack } from '../lib/run-pack.mjs';
import { listVersions } from '../lib/registry.mjs';
import { buildPack, makeItem, readPayload } from '../web/pack.mjs';
import { preset } from '../web/scheduler.mjs';
import { DEFAULT_LINE } from '../web/line.mjs';
import { DEFAULT_CASE } from '../lab/bench.mjs';
import { verifyReplay } from '../replay/evidence.mjs';

const cli = fileURLToPath(new URL('../scripts/run-pack.mjs', import.meta.url));
const example = await examplePack();
const pack = async (data, title = 'Checks') => buildPack({
  title, author: 'Test team', notes: '', items: await Promise.all(data.map(makeItem)),
});
const recipe = id => listVersions(id)[0];

function sandbox(t) {
  const dir = mkdtempSync(join(tmpdir(), 'pack check-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  function stub(name, body = 'echo unexpected >> "$LAB/called"; exit 1') {
    writeFileSync(join(bin, name), '#!/bin/sh\nset -eu\n' + body, { mode: 0o700 });
  }
  stub('ssh');
  stub('qcc');
  function run(...args) {
    const result = spawnSync(process.execPath, [cli, ...args], {
      cwd: dir, encoding: 'utf8', timeout: 90_000,
      env: { PATH: bin + ':' + process.env.PATH, LAB: dir, TMPDIR: '.', QNXHUB_SSH: 'unused' },
    });
    assert.ifError(result.error);
    assert.equal(result.signal, null);
    return result;
  }
  const save = data => writeFileSync(join(dir, 'test.json'), JSON.stringify(data));
  return { dir, stub, run, save };
}

test('the deterministic example exercises all six tools with real host execution', async t => {
  const { dir, run, save } = sandbox(t);
  const first = run('--example');
  assert.equal(first.status, 0, first.stderr);
  assert.equal(run('--example').stdout, first.stdout);
  assert.deepEqual(await readPayload(first.stdout), example);
  save(example);
  const result = run('test.json', '--sha256', example.sha256);
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.packSha256, example.sha256);
  assert.equal(report.status, 'pass');
  assert.deepEqual(report.counts, { pass: 3, fail: 0, observed: 3, incomplete: 0 });
  assert.deepEqual(report.results.map(item => item.sha256), example.items.map(item => item.sha256));
  const [probes, replay, release, bench, scheduler, twin] = report.results;
  assert.equal(probes.report.target, 'host');
  assert.deepEqual(probes.report.results.map(row => row.id), ['clock', 'mutex', 'pipe', 'shm']);
  for (const [item, mismatch] of [[replay, 5], [release, 3]]) {
    assert.equal(item.status, 'pass');
    for (const consumer of ['scoreboard', 'platform']) {
      const { legacy, fixed } = item.pairs[consumer];
      assert.equal(verifyReplay(legacy).firstMismatch, mismatch);
      assert.equal(verifyReplay(fixed).passed, true);
      assert.equal(fixed.consumer, consumer);
      assert.equal(fixed.target, 'host');
    }
  }
  assert.equal(bench.firstDifference.expected, '0008');
  assert.equal(bench.firstDifference.observed, '0000');
  assert.deepEqual(scheduler.baseline.missed, ['Control']);
  assert.deepEqual(scheduler.changed.missed, []);
  assert.equal(twin.fifo.stats.wrong, 2);
  assert.equal(twin.tracked.stats.wrong, 0);
  assert.deepEqual(readdirSync(dir).sort(), ['bin', 'test.json']);
  const xml = junit(report);
  assert.match(xml, /tests="6" failures="0" errors="0" skipped="3"/);
  assert.equal(xml.match(/<testcase /g).length, 6);
  assert.equal(xml.match(/<skipped /g).length, 3);
});

test('rejects loose items, bad pins, malformed packs and symlinks before execution', t => {
  const { dir, run, save, stub } = sandbox(t);
  stub('cc');
  function invalid(...args) {
    const result = run(...args);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, '');
    assert.ok(result.stderr);
  }
  save(example);
  invalid('test.json', '--sha256', '0'.repeat(64));
  invalid('--sha256', 'oops', 'test.json');
  invalid('test.json', '--junit', '--junit');
  invalid('test.json', '--qnx', 'x86_64');
  invalid('', 'test.json');
  symlinkSync('test.json', join(dir, 'link'));
  invalid('link');
  save(example.items[1].data);
  invalid('test.json');
  const altered = structuredClone(example);
  altered.items.at(-1).data.parcel = 2;
  save(altered);
  invalid('test.json');
  altered.items.at(-1).data.command = 'unused';
  save(altered);
  invalid('test.json');
  save(' '.repeat(256 * 1024));
  invalid('test.json');
  assert.equal(existsSync(join(dir, 'called')), false);
});

test('model-only inputs observe selected variants without creating pass verdicts', async () => {
  const selected = await pack([
    { ...DEFAULT_CASE, digits: 1, position: 0, segment: 'a', start: 1, end: 1 },
    preset('preemption'), { ...DEFAULT_LINE, fault: 'outage', policy: 'tracked' },
  ]);
  const report = await runPack(JSON.stringify(selected));
  assert.equal(report.status, 'observed');
  assert.ok(report.results.every(row => row.source === 'model' && row.status === 'observed'));
  const [bench, scheduler, twin] = report.results;
  assert.equal(bench.firstDifference, null);
  assert.ok(scheduler.changed.tasks[0].priority > scheduler.baseline.tasks[0].priority);
  assert.equal(twin.selected, 'tracked');
  assert.equal(twin.tracked.stats.held, 1);
});

test('native recipes remain incomplete without partial host substitution or SSH, including in XML', async t => {
  const { dir, run, save, stub } = sandbox(t);
  stub('cc');
  const input = await pack([recipe('board-bringup'), DEFAULT_LINE], 'A & B < "C" > \'D\'');
  save(input);
  const result = run('test.json');
  assert.equal(result.status, 2);
  const report = JSON.parse(result.stdout);
  assert.equal(report.status, 'incomplete');
  assert.equal(report.results[0].reason, 'requires-qnx');
  assert.equal(report.results[1].status, 'observed');
  const xml = run('--junit', '--sha256', input.sha256, 'test.json');
  assert.equal(xml.status, 2);
  assert.match(xml.stdout, /name="A &amp; B &lt; &quot;C&quot; &gt; &apos;D&apos;"/);
  assert.match(xml.stdout, /tests="2" failures="0" errors="1" skipped="1"/);
  assert.match(xml.stdout, /<error message="This recipe requires QNX/);
  assert.equal(existsSync(join(dir, 'called')), false);
});

test('compiler failure cannot turn an incomplete item into a pass or suppress later observations', async t => {
  const { run, save, stub } = sandbox(t);
  stub('cc', 'echo private-path >&2; exit 1');
  save(await pack([recipe('posix-baseline'), DEFAULT_CASE]));
  const result = run('test.json');
  assert.equal(result.status, 2);
  assert.doesNotMatch(result.stdout, /private-path/);
  const report = JSON.parse(result.stdout);
  assert.equal(report.results[0].reason, 'execution-error');
  assert.equal(report.results[1].status, 'observed');
});

test('controlled host responses expose budget and fixed receiver failures without failing on legacy output alone', async t => {
  const { run, save, stub } = sandbox(t);
  const scenario = { schema: 'qnx-hub/replay-v1', id: 'one', events: [{ generation: 1, sequence: 1, value: 9 }] };
  save(await pack([{ ...recipe('pipe-check'), budgetNs: { pipe: 1 } }, scenario]));
  // These temporary C compiler stand-ins exercise the real output validators.
  stub('cc', `
    while [ "$1" != -o ]; do shift; done
    cat > "$2" <<'SCRIPT'
#!/bin/sh
if [ "$2" = pipe ]; then
  printf '{"schema":1,"target":"host","system":"%s","arch":"%s","samples":500,"results":[{"id":"pipe","status":"pass","p50_ns":1,"p99_ns":2,"max_ns":3}]}\\n' "$(uname -s)" "$(uname -m)"
else
  cat >/dev/null
  if [ "$2" = fixed ]; then echo 3; else echo 9; fi
fi
SCRIPT
    chmod 700 "$2"
  `);
  const result = run('test.json');
  assert.equal(result.status, 1, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.status, 'fail');
  assert.equal(report.counts.fail, 2);
  assert.equal(report.results[0].report.results[0].withinBudget, false);
  assert.equal(report.results[1].pairs.scoreboard.fixed.firstMismatch, 1);
  assert.match(report.results[1].message, /Legacy outputs matched/);
  assert.equal(junit(report).match(/<failure /g).length, 2);

  save(await pack([{ ...recipe('pipe-check'), budgetNs: { pipe: 1 } }, recipe('mailbox-pair'), DEFAULT_LINE]));
  const mixed = run('test.json', '--junit');
  assert.equal(mixed.status, 2, mixed.stderr);
  assert.match(mixed.stdout, /tests="3" failures="1" errors="1" skipped="1"/);
});

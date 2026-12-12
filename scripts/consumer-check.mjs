// Transfer an exported case to a new local Git repository. This authored
// fixture tests portability, not adoption by an independent maintainer.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// A ticket counter starts over on reconnect. The regression treats *any*
// change of generation as a fresh connection, including an older feed.
const display = `
import { readFileSync } from 'node:fs';
const { events } = JSON.parse(readFileSync('.qnx-replay/case.json', 'utf8'));
const regressed = process.argv[2] === 'regressed';
let feed = 0, last = 0, ticket = 0;
const visible = [];
for (const { generation, sequence, value } of events) {
  if (feed !== generation && (regressed || generation > feed)) {
    feed = generation;
    last = 0;
  }
  if (feed === generation && sequence > last) {
    ticket = value;
    last = sequence;
  }
  visible.push(ticket);
}
console.log(JSON.stringify(visible));
`;

const root = realpathSync(mkdtempSync(join(tmpdir(), 'hub-transfer-')));
const project = join(root, 'ticket-counter');
const source = name => fileURLToPath(new URL('../' + name, import.meta.url));
function run(cmd, args, status = 0, cwd = project) {
  const child = spawnSync(cmd, args, {
    cwd, encoding: 'utf8', timeout: 20_000,
    env: { PATH: process.env.PATH, HOME: root, TMPDIR: root },
  });
  assert.ifError(child.error);
  assert.equal(child.status, status, child.stderr || args.join(' '));
  return child;
}

try {
  const exported = run(process.execPath, [
    source('hub.mjs'), 'fork', source('replay/late-score.json'), 'scoreboard', 'case.zip',
  ], 0, root);
  run('git', ['init', '-q', project], 0, root);
  run('unzip', ['-q', '../case.zip']);
  writeFileSync(join(project, 'display.mjs'), display);

  // Only the local display and input are readable by the consumer. The
  // verifier can read the export, but cannot load the original Hub checkout.
  const input = '.qnx-replay/case.json';
  const record = '.qnx-replay/observations.json';
  const check = (mode, status) => {
    const output = run(process.execPath, [
      '--permission', '--allow-fs-read=display.mjs', '--allow-fs-read=' + input,
      'display.mjs', mode,
    ]);
    const values = JSON.parse(output.stdout);
    if (mode === 'incomplete') values.pop();
    writeFileSync(join(project, record), JSON.stringify(values));
    const result = run(process.execPath, [
      '--permission', '--allow-fs-read=.qnx-replay', '.qnx-replay/cli.mjs', 'check', input, record,
    ], status);
    if (status === 2) {
      assert.equal(result.stdout, '');
      assert.match(result.stderr, /one observation per event/);
      return { exit: result.status };
    }
    const report = JSON.parse(result.stdout);
    assert.deepEqual(report.actual, values);
    assert.equal(report.passed, status === 0);
    assert.equal(report.firstMismatch, status === 0 ? null : 5);
    assert.equal(report.expected[4], 12);
    assert.equal(report.actual[4], status === 0 ? 12 : 9);
    return { exit: result.status, firstMismatch: report.firstMismatch, event5: values[4] };
  };
  console.log(JSON.stringify({
    source: 'Authored JavaScript ticket counter fixture in a temporary Git repository',
    digest: JSON.parse(exported.stdout).digest,
    fixed: check('fixed', 0), regressed: check('regressed', 1), incomplete: check('incomplete', 2),
  }));
} finally {
  rmSync(root, { recursive: true, force: true });
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { verifyReplay } from '../replay/evidence.mjs';
import { preview, describeEvents } from '../web/replay.mjs';

const fixture = JSON.parse(readFileSync(new URL('../replay/late-score.json', import.meta.url)));

test('Replay explains the reconnect, delayed update, recovery and duplicate', () => {
  const notes = describeEvents(fixture);
  assert.equal(notes[2][0], 'Reconnect');
  assert.equal(notes[4][0], 'Old session');
  assert.match(notes[4][1], /Keep 12/);
  assert.equal(notes[5][0], 'New value');
  assert.match(notes[6][1], /Keep 13/);
  const fork = structuredClone(fixture);
  fork.events[4].value = 6;
  const { legacy, fixed } = preview(fork);
  assert.deepEqual(legacy.actual, [7, 8, 10, 12, 6, 13, 13, 14]);
  assert.deepEqual(fixed.actual, [7, 8, 10, 12, 12, 13, 13, 14]);
  assert.equal(legacy.firstMismatch, 5);
  assert.equal(fixed.passed, true);
  fork.events.splice(4, 1);
  assert.equal(preview(fork).legacy.passed, true);
});

test('Offline demo embeds four verifiable host recordings that agree with the preview', () => {
  const script = fileURLToPath(new URL('../scripts/demo.mjs', import.meta.url));
  const html = execFileSync(process.execPath, [script], { encoding: 'utf8', maxBuffer: 6 * 1024 * 1024 });
  assert.ok(html.includes('Offline demo'));
  const code = html.match(/<script type="module">([\s\S]+?)<\/script>/)[1];
  assert.doesNotMatch(code, /^import /m);
  execFileSync(process.execPath, ['--input-type=module', '--check'], { input: code });
  const records = JSON.parse(code.match(/const hostRecordings = (\{.+\});/)[1]);
  const expected = preview(fixture);
  const lab = JSON.parse(readFileSync(new URL('../web/sample-report.json', import.meta.url)));
  assert.deepEqual(records.displayLab, lab);
  assert.equal(lab.displays[1].fault.observed, '0000');
  for (const consumer of ['scoreboard', 'platform']) {
    assert.equal(records[consumer].source, 'recording');
    for (const mode of ['legacy', 'fixed']) {
      const run = verifyReplay(records[consumer][mode]);
      assert.equal(run.consumer, consumer);
      assert.equal(run.mode, mode);
      assert.equal(run.target, 'host');
      assert.deepEqual(run.scenario, fixture);
      assert.deepEqual(run.actual, expected[mode].actual);
      assert.equal(run.firstMismatch, expected[mode].firstMismatch);
    }
  }
});

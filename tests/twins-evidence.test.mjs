import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRun } from '../web/twins/engine.mjs';
import { createReport, verifyReport, toCsv, MAX_REPORT_BYTES } from '../web/twins/evidence.mjs';

const sample = () => createReport(buildRun('monitor'));
const devices = ['robot', 'sequencer', 'monitor', 'scanner'];

test('replays round-trip across instruments, scenarios and seed limits', () => {
  for (const device of devices) {
    for (const scenario of ['clean', 'incident', 'burst']) {
      for (const seed of [1, 42, 9999]) {
        const run = buildRun(device, scenario, seed);
        const report = createReport(run);
        assert.equal(report.schema, 'qnx-hub/twins-v1');
        assert.equal(report.provenance.data, 'Synthetic only');
        assert.equal(report.provenance.framesPerSecond, 5);
        assert.notEqual(report.run, run);
        assert.deepEqual(report.run, run);
        const text = JSON.stringify(report, null, 2);
        assert.ok(Buffer.byteLength(text) < MAX_REPORT_BYTES);
        const replay = verifyReport(text);
        assert.deepEqual(replay, run);
        assert.deepEqual(createReport(replay), report);
        const { summary } = report;
        assert.equal(summary.frames, 120);
        assert.equal(summary.frames, summary.accepted + summary.held);
        assert.equal(summary.faults, run.frames.filter(f => f.fault).length);
        assert.equal(summary.events, run.events.length);
        assert.equal(summary.firstFaultIndex, run.frames.find(f => f.fault)?.index ?? null);
        assert.equal(summary.missing, device === 'sequencer' ? summary.faults : 0);
        if (device === 'monitor') assert.equal(summary.equalValueFaults, summary.faults);
      }
    }
  }
});

test('key order and formatting do not affect a valid replay', () => {
  const r = sample();
  const rearrange = (_, value) => value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).reverse()) : value;
  assert.deepEqual(verifyReport(JSON.stringify(r, rearrange, 1)), r.run);
});

test('edited provenance, metadata, traces and conclusions fail verification', () => {
  for (const change of [
    r => { r.schema = 'qnx-hub/twins-v2'; },
    r => { r.provenance.data = 'physical'; },
    r => { r.provenance.clock = 'wall'; },
    r => { r.summary.held--; r.summary.accepted++; },
    r => { r.run.device = 'scanner'; },
    r => { r.run.device = '__proto__'; },
    r => { r.run.scenario = 'clean'; },
    r => { r.run.scenario = 'bad-input'; },
    r => { delete r.run.scenario; },
    r => { delete r.run.seed; },
    r => { r.run.seed++; },
    r => { r.run.seed = '42'; },
    r => { r.run.seed = 0; },
    r => { r.run.seed = 10000; },
    r => { r.run.seed = 42.5; },
    r => { r.run.frames.pop(); },
    r => { r.run.frames.reverse(); },
    r => { r.run.frames = { ...r.run.frames }; },
    r => { r.run.frames[0].t = '0'; },
    r => { r.run.frames[45].observedSource = 'B'; },
    r => { r.run.frames[45].guarded = r.run.frames[45].expected; },
    r => { r.run.frames[45].held = false; },
    r => { r.run.frames[45].detail = '<script>bad input</script>'; },
    r => { r.run.frames[45].extra = true; },
    r => { delete r.run.events[0].kind; },
    r => { r.run.events[0].title = 'Rewritten'; },
    r => { r.run.events[0] = null; },
    r => { r.extra = []; },
  ]) {
    const report = sample();
    change(report);
    assert.throws(() => verifyReport(JSON.stringify(report)), Error, change.toString());
  }
});

test('invalid imports reject dangerous keys, duplicates and excessive input', () => {
  const text = JSON.stringify(sample());
  const inject = fields => '{' + fields + ',' + text.slice(1);
  for (const bogus of [undefined, null, 42, sample(), '', '[', 'null', '[]', '{}'])
    assert.throws(() => verifyReport(bogus));
  assert.throws(() => verifyReport(inject('"__proto__":{"polluted":true}')), /extra/);
  assert.equal({}.polluted, undefined);
  assert.throws(() => verifyReport(inject('"schema":"no"')), /duplicate/);
  assert.throws(() => verifyReport(text.replace('"seed":42', '"s\\u0065ed":1,"seed":42')), /duplicate/);
  assert.throws(() => verifyReport(' '.repeat(MAX_REPORT_BYTES + 1)), /256 KiB/);
  assert.throws(() => verifyReport('界'.repeat(MAX_REPORT_BYTES / 2)), /256 KiB/);
  assert.throws(() => verifyReport(inject('"other":' + '['.repeat(5000) + ']'.repeat(5000))), /extra/);
});

test('exported CSV carries provenance and distinguishes missing and rejected values', () => {
  const rows = device => toCsv(buildRun(device)).trimEnd().split('\r\n');
  const missing = rows('sequencer');
  assert.equal(missing.length, 121);
  assert.equal(missing[0], 'origin,device,scenario,seed,index,t,expectedSource,observedSource,' +
    'expectedSeq,observedSeq,expected,observed,guarded,fault,held,reason,detail');
  assert.match(missing[46], /^synthetic,sequencer,incident,42,45,9,A,,46,,\d+,,,true,true,missing,/);
  const equal = rows('monitor')[46];
  assert.match(equal, /^synthetic,monitor,incident,42,45,9,B,A,46,46,(\d+),\1,,true,true,source,".+,.+"$/);
  const run = buildRun('monitor');
  run.frames[45].detail = '=edited';
  assert.throws(() => createReport(run), /frames.45.detail/);
  assert.throws(() => toCsv(run), /frames.45.detail/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CASE, runBench } from '../lab/bench.mjs';
import { referenceRun } from '../lib/studio.mjs';
import { packageRelease, reference, starterRows } from '../replay/casebook.mjs';
import { impact, replayCoverage } from '../web/impact.mjs';
import { DEFAULT_LINE } from '../web/line.mjs';
import { makeItem } from '../web/pack.mjs';
import { preset } from '../web/scheduler.mjs';
import { deviceCase } from '../web/studio-case.mjs';
import { deviceIds } from '../web/studio-sources.mjs';

const studio = referenceRun();
const [{ bundle }] = await starterRows();
const replay = bundle.release.scenario;
const recipe = {
  id: 'posix-checks',
  name: 'POSIX checks',
  version: '1.0.0',
  category: 'Timing',
  author: 'Test',
  description: 'Measure latency.',
  samples: 500,
  steps: ['clock', 'pipe', 'mutex'],
  budgetNs: { clock: 2000, mutex: 100 },
};

async function compare(a, b) {
  return impact(await makeItem(a), await makeItem(b), studio);
}

function metric(result, label) {
  const found = result.metrics.find((row) => row.label === label);
  assert.ok(found, 'Expected metric ' + label);
  return found;
}

test('comparisons for all seven kinds are synchronous, deterministic and keep their inputs intact', async () => {
  const initial = [
    replay,
    bundle,
    recipe,
    DEFAULT_LINE,
    DEFAULT_CASE,
    preset(),
    ...deviceIds.map((id) => deviceCase(id)),
  ];
  const items = await Promise.all(initial.map(makeItem));
  assert.equal(new Set(items.map((item) => item.kind)).size, 7);
  const original = structuredClone({ items, studio });
  for (const item of items) {
    const same = impact(item, item, studio);
    assert.deepEqual(impact(item, item, studio), same);
    assert.deepEqual(same.concerns, []);
    assert.ok(same.metrics.length);
    assert.ok(same.metrics.every((m) => m.trend === 'same' && m.before === m.after));
    for (const [before, after, missing] of [
      [null, item, 'before'],
      [item, null, 'after'],
    ]) {
      const observation = impact(before, after, studio);
      assert.match(observation.summary, before ? /^Removed/ : /^Added/);
      if (before) assert.match(observation.concerns.join(' '), /drops its coverage/);
      else assert.deepEqual(observation.concerns, []);
      assert.equal(observation.metrics.length, same.metrics.length);
      for (const key of ['title', 'source', 'summary'])
        assert.equal(typeof observation[key], 'string');
      for (const row of observation.metrics) {
        assert.equal(row.trend, 'changed');
        assert.equal(row[missing], '—');
        for (const key of ['label', 'before', 'after']) assert.equal(typeof row[key], 'string');
        assert.equal(row[before ? 'before' : 'after'], metric(same, row.label).before);
      }
    }
  }
  assert.deepEqual({ items, studio }, original);
  assert.throws(() => impact(null, null), /same kind/);
  assert.throws(() => impact(items[0], items[2]), /same kind/);
  assert.throws(() => impact(items.at(-2), items.at(-1), studio), /same device/);
});

test('a shorter stream can keep a visible failure or silently lose the reproducer', async () => {
  const shorter = { ...replay, events: replay.events.slice(1) };
  const kept = await compare(replay, shorter);
  assert.deepEqual(metric(kept, 'First legacy mismatch'), {
    label: 'First legacy mismatch',
    trend: 'changed',
    before: 'Event 5 · 9 instead of 12',
    after: 'Event 4 · 9 instead of 12',
  });
  assert.match(kept.summary, /event 4.*still shows 9 instead of 12/);
  assert.match(kept.concerns.join(' '), /events \(8 → 7\).*add this case separately/);
  assert.doesNotMatch(kept.concerns.join(' '), /no longer reproduces/);
  // A stale message carrying the current value is invisible to the receiver.
  const masked = structuredClone(replay);
  masked.events[4].value = 12;
  const lost = await compare(replay, masked);
  assert.match(lost.concerns.join(' '), /no longer reproduces the legacy failure/);
  assert.equal(metric(lost, 'Legacy mismatches').after, '0');
  assert.equal(metric(lost, 'Legacy mismatches').trend, 'changed');
  assert.equal(metric(lost, 'Fixed mismatches').after, '0');
  assert.match(lost.source, /oracle/);
  const updated = await packageRelease({
    ...bundle.release,
    version: 2,
    scenario: masked,
    parent: reference(bundle),
  });
  const cases = await compare(bundle, updated);
  assert.deepEqual(cases, { ...lost, title: bundle.release.title });
});

test('a retained mismatch can lose reconnect coverage while the oracle still rejects the stale event', async () => {
  const shorter = { ...replay, events: replay.events.slice(2) };
  assert.deepEqual(replayCoverage(shorter), {
    events: 6,
    reconnects: 0,
    'stale generations': 1,
    'late sequences': 0,
    duplicates: 1,
  });
  const result = await compare(replay, shorter);
  assert.match(result.summary, /event 3.*still shows 9 instead of 12/);
  assert.match(result.concerns.join(' '), /reconnects \(1 → 0\)/);
  assert.doesNotMatch(result.concerns.join(' '), /stale generations/);
  const longer = { ...replay, events: [...replay.events, { generation: 2, sequence: 1, value: 10 }] };
  assert.equal(replayCoverage(longer)['late sequences'], 1);
});

test('scheduler keeps task names when the same number of deadlines are missed', async () => {
  const original = preset('preemption');
  const changed = structuredClone(original);
  changed.tasks[0].priority = 26;
  const result = await compare(original, changed);
  assert.deepEqual(metric(result, 'Baseline · misses'), {
    label: 'Baseline · misses',
    before: '1 · Sensor',
    after: '1 · Encoder',
    trend: 'changed',
  });
  assert.match(result.concerns.join(' '), /Encoder finishes at 10 ms, 2 ms past/);
  assert.equal(metric(result, 'With Sensor first · misses').trend, 'same');
  changed.tasks[1].cpu = 5;
  const faster = await compare(original, changed);
  assert.equal(metric(faster, 'With Sensor first · misses').trend, 'better');
  assert.equal(metric(faster, 'With Sensor first · least slack').after, '0 ms · Encoder');
  const different = await compare(original, preset());
  assert.ok(different.metrics.every((row) => ['same', 'changed'].includes(row.trend)));
  assert.match(different.concerns[0], /experiment or task/);
});

test('a deadline regression in the inheritance trial is visible alongside the baseline', async () => {
  const changed = preset();
  changed.tasks[0].deadline = 4;
  const result = await compare(preset(), changed);
  assert.equal(metric(result, 'Baseline · least slack').trend, 'worse');
  assert.equal(metric(result, 'With inheritance · misses').trend, 'worse');
  assert.match(result.summary, /Control misses its deadline by 1 ms/);
  assert.match(result.source, /No OS trace/);
});

test('tracking distinguishes wrong destinations from holds, including the gate boundary', async () => {
  const delayed = { ...DEFAULT_LINE, policy: 'tracked', delayMs: 1881 };
  const result = await compare(DEFAULT_LINE, delayed);
  assert.deepEqual(metric(result, 'Wrong bin'), {
    label: 'Wrong bin',
    before: '2 · #3, #4',
    after: '0',
    trend: 'better',
  });
  assert.deepEqual(metric(result, 'Held'), {
    label: 'Held',
    before: '0',
    after: '1 · #3',
    trend: 'worse',
  });
  assert.match(result.concerns.join(' '), /hold.*#3/);
  const exact = await compare(delayed, { ...delayed, delayMs: 1880 });
  assert.equal(metric(exact, 'Correct').after, '8');
  assert.equal(metric(exact, 'Held').trend, 'better');
  const outage = { ...DEFAULT_LINE, fault: 'outage' };
  const moved = await compare(outage, { ...outage, policy: 'tracked' });
  assert.equal(metric(moved, 'Held').trend, 'changed');
  assert.match(moved.summary, /from 5 to 0.*One parcel is on hold/);
  const cleared = await compare(outage, { ...outage, fault: 'none' });
  assert.match(cleared.concerns.join(' '), /scanner fault was removed/);
});

test('display comparison separates plausible wrong digits from unreadable digits', async () => {
  const unreadable = { ...DEFAULT_CASE, segment: 'f' };
  const result = await compare(DEFAULT_CASE, unreadable);
  assert.equal(metric(result, 'First mismatch').before, '0008 → 0000');
  assert.equal(metric(result, 'First mismatch').after, '0008 → 000?');
  assert.equal(metric(result, 'Wrong but readable').trend, 'better');
  assert.equal(metric(result, 'Unreadable').trend, 'worse');
  const full = { ...DEFAULT_CASE, position: 0, start: 0, end: 9999 };
  const silent = await compare(full, { ...full, end: 0 });
  const { summary } = runBench(full);
  assert.equal(metric(silent, 'Wrong but readable').before, String(summary.wrong));
  assert.equal(metric(silent, 'Unreadable').before, String(summary.unreadable));
  assert.equal(metric(silent, 'First mismatch').after, 'None');
  assert.match(silent.concerns.join(' '), /no longer changes/);
  assert.ok(silent.metrics.every((row) => !['better', 'worse'].includes(row.trend)));
});

test('recipe review reports changed conditions without predicting probe timings', async () => {
  const revision = {
    ...recipe,
    version: '1.0.1',
    samples: 100,
    steps: ['clock', 'pipe', 'pulse'],
    budgetNs: { clock: 1000, pipe: 250, pulse: 1000000 },
  };
  const result = await compare(recipe, revision);
  const notes = result.concerns.join(' ');
  assert.match(notes, /Dropped probes.*mutex/);
  assert.match(notes, /Fewer samples/);
  assert.match(notes, /QNX runner/);
  assert.match(notes, /clock p99 budget tightens to 1000 ns/);
  assert.match(notes, /pipe p99 budget is set to 250 ns/);
  assert.equal(metric(result, 'mutex p99 limit').after, 'No probe');
  assert.equal(metric(result, 'pipe p99 limit').before, 'No limit');
  assert.equal(metric(result, 'Runner').after, 'QNX only');
  assert.match(result.source, /No probes run/);
  assert.ok(result.metrics.every((m) => m.trend === 'changed'));
  const reverse = await compare(revision, recipe);
  assert.match(reverse.concerns.join(' '), /clock p99 limit rises to 2000 ns/);
  assert.match(reverse.concerns.join(' '), /pipe probe no longer checks the 250 ns/);
});

async function deviceChange(id, patch) {
  const a = deviceCase(id);
  return compare(a, deviceCase(id, { ...a.input, ...patch }));
}

test('climate and keypad report the selected readings and scan times from the recordings', async () => {
  const climate = await deviceChange('climate', { bit: 24 });
  assert.match(climate.source, /Host C recording.*No hardware measurements/);
  assert.equal(metric(climate, 'Temperature').before, '30.469 °C');
  assert.equal(metric(climate, 'Temperature').after, '25.000 °C');
  assert.equal(metric(climate, 'CRC guard').after, 'Rejected');
  assert.match(climate.summary, /humidity checksum/);
  const read = await compare(deviceCase('climate'), deviceCase('climate', { mode: 'read' }));
  assert.equal(metric(read, 'Temperature').after, 'No reading');
  const keypad = await deviceChange('keypad', { mode: 'clean' });
  assert.equal(metric(keypad, 'Keys returned').before, '5 → 5');
  assert.equal(metric(keypad, 'Keys returned').after, '5 → None');
  assert.equal(metric(keypad, 'First scan ends').after, '320 ms');
});

test('matrix shows transient rows and final rows separately even with identical exit codes', async () => {
  const result = await deviceChange('matrix', { fault: 0, step: 21 });
  assert.equal(metric(result, 'Exit code').trend, 'same');
  assert.equal(metric(result, 'Rows lit at step').after, '4');
  assert.equal(metric(result, 'Rows lit at exit').before, '4');
  assert.equal(metric(result, 'Rows lit at exit').after, 'None');
  const failed = await deviceChange('matrix', { fault: -1, step: 0 });
  assert.equal(metric(failed, 'Cleanup').after, 'No');
  assert.equal(metric(failed, 'Exit code').after, '1');
});

test('BH1750 distinguishes modeled threshold decisions from the host C sweep', async () => {
  const result = await deviceChange('light', { count: 1, thresholdTenths: 5, fault: 'clean' });
  assert.match(result.source, /Host C sweep and threshold model/);
  assert.equal(metric(result, 'Threshold').after, '0.5 lx');
  assert.equal(metric(result, 'Expected').after, 'Bright');
  assert.equal(metric(result, 'Modeled decision').after, 'Dark');
  assert.equal(metric(result, 'Reported light').after, '0 lx');
  const missing = await deviceChange('light', { fault: 'read' });
  assert.equal(metric(missing, 'Modeled decision').after, 'Unknown');
  assert.equal(metric(missing, 'Reported light').after, 'No reading');
});

test('missing, mislabelled or changed recordings never produce device observations', async () => {
  const item = await makeItem(deviceCase('matrix'));
  const badSource = structuredClone(studio),
    badStudy = structuredClone(studio);
  badSource.devices.matrix.hashes['sample.c'] = '0'.repeat(64);
  badStudy.devices.matrix.study.runs[0].exit = 0;
  for (const reference of [null, { ...studio, target: 'x86_64' }, badSource, badStudy]) {
    const result = impact(item, item, reference);
    assert.deepEqual(result.metrics, []);
    assert.match(result.summary, /unavailable/);
    assert.match(result.concerns.join(' '), /recording/);
  }
});

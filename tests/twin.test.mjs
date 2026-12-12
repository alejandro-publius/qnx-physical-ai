import { strict as assert } from 'node:assert';
import test from 'node:test';
import { DEFAULT_LINE, LINE, lineFrame, simulateLine, validateLine } from '../web/line.mjs';

const simulate = (patch) => simulateLine({ ...DEFAULT_LINE, ...patch });

test('a later scan arrives first even though both messages meet the deadline', () => {
  const run = simulateLine();
  assert.deepEqual(run.stats, { correct: 6, wrong: 2, held: 0 });
  assert.equal(run.parcels[2].messageAt, 3920);
  assert.equal(run.parcels[3].messageAt, 3120);
  assert.deepEqual(lineFrame(run, 3999).queue, [4, 3]);
  const frame = lineFrame(run, 4000);
  assert.deepEqual(
    frame.events.map((event) => event.kind),
    ['scan', 'gate'],
  );
  assert.deepEqual(frame.queue, [3]);
  assert.equal(frame.command.id, 3);
  assert.equal(frame.command.source, 4);
  assert.equal(frame.command.target, 'A');
  assert.equal(frame.command.route, 'B');
  assert.equal(run.parcels[3].source, 3);
  assert.equal(run.parcels[4].source, 5);
  assert.deepEqual(simulate({ policy: 'tracked' }).stats, { correct: 8, wrong: 0, held: 0 });
});

test('simultaneous deliveries retain scan order, and a deadline is inclusive', () => {
  assert.equal(simulate({ delayMs: 1000 }).stats.wrong, 0);
  assert.equal(simulate({ delayMs: 1001 }).stats.wrong, 2);
  const onTime = simulate({ policy: 'tracked', delayMs: 1880 });
  assert.equal(onTime.stats.correct, 8);
  assert.deepEqual(
    lineFrame(onTime, 4000).events.map((e) => e.kind),
    ['scan', 'receive', 'gate'],
  );
  const late = simulate({ policy: 'tracked', delayMs: 1881 });
  assert.deepEqual(late.stats, { correct: 7, wrong: 0, held: 1 });
  assert.equal(late.parcels[2].route, 'H');
  assert.equal(lineFrame(late, 4001).events[0].expired, true);
  assert.deepEqual(lineFrame(late, 4001).queue, [4]);
});

test('a missing scan shifts FIFO routing while the tracked policy isolates one hold', () => {
  const outage = simulate({ fault: 'outage' });
  assert.equal(outage.events.length, 39);
  assert.equal(outage.parcels[2].messageAt, null);
  assert.deepEqual(outage.stats, { correct: 2, wrong: 5, held: 1 });
  assert.equal(outage.parcels[7].source, null);
  const tracked = simulate({ fault: 'outage', policy: 'tracked' });
  assert.deepEqual(tracked.stats, { correct: 7, wrong: 0, held: 1 });
  assert.deepEqual(lineFrame(tracked, tracked.duration).bins, { A: 3, B: 4, H: 1 });
  assert.equal(lineFrame(tracked, 5899).bins.H, 0);
  assert.equal(lineFrame(tracked, 5900).bins.H, 1);
});

test('seeking backward preserves state and the trace includes messages after the last bin', () => {
  const run = simulate({ parcel: 8, delayMs: 4000 });
  const last = run.parcels.at(-1);
  const before = lineFrame(run, last.gateAt);
  assert.equal(run.duration, last.messageAt);
  assert.ok(last.exitAt < run.duration);
  assert.deepEqual(lineFrame(run, run.duration).queue, [8]);
  assert.deepEqual(lineFrame(run, last.gateAt), before);
  for (const time of [-1, 0.1, run.duration + 1]) assert.throws(() => lineFrame(run, time));
});

test('every physical parcel has one exit and each accepted message is consumed at most once', () => {
  for (const spacingMs of [800, 1217, 1600]) {
    for (const parcel of [1, 2, 3, 4, 5, 6, 7, 8]) {
      for (const policy of ['fifo', 'tracked']) {
        for (const fault of ['none', 'delay', 'outage']) {
          for (const delayMs of [0, spacingMs, spacingMs + 1, 1880, 1881, 4000]) {
            const run = simulate({ spacingMs, parcel, fault, delayMs, policy });
            const used = run.parcels.map((p) => p.source).filter(Boolean);
            assert.equal(new Set(used).size, used.length);
            assert.equal(run.events.filter((e) => e.kind === 'exit').length, LINE.manifest.length);
            assert.equal(
              run.stats.correct + run.stats.held + run.stats.wrong,
              LINE.manifest.length,
            );
            if (fault === 'none') assert.equal(run.stats.correct, 8);
            if (policy === 'tracked') {
              assert.equal(run.stats.wrong, 0);
              assert.ok(run.parcels.every((p) => p.source === null || p.source === p.id));
              assert.deepEqual(run.events.at(-1).queue, []);
            }
          }
        }
      }
    }
  }
});

test('scenario JSON round trips exactly and cannot supply a trace, totals, or code', () => {
  const scenario = validateLine(JSON.parse(JSON.stringify(DEFAULT_LINE)));
  assert.deepEqual(simulateLine(scenario), simulateLine());
  for (const patch of [
    { schema: 'other' },
    { events: [] },
    { stats: {} },
    { command: 'run' },
    { fault: 'broken' },
    { policy: null },
    { parcel: 9 },
    { parcel: 0 },
    { delayMs: -0 },
    { delayMs: 4001 },
    { delayMs: '120' },
    { delayMs: NaN },
    { spacingMs: 799 },
    { spacingMs: 1601 },
    { spacingMs: 900.5 },
  ])
    assert.throws(() => simulate(patch));
  for (const input of [null, [], {}, Object.create(DEFAULT_LINE)]) {
    assert.throws(() => validateLine(input));
  }
});

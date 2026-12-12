// Search a validated pack item. Only the winning inputs travel into a fork.
// All observations are recomputed locally, never read from the proposed change.
import { sample, sweep } from '../lab/bench.mjs';
import { validateCase } from '../replay/model.mjs';
import { simulatePair } from '../replay/reduce.mjs';
import { LINE, simulateLine } from './line.mjs';
import { limits, simulate } from './scheduler.mjs';
import { checkRecording, deviceCase } from './studio-case.mjs';
import { runSchema } from './studio-sources.mjs';
import { describeScenario as climateText, recording } from './studio-climate.mjs';
import { describeScenario as keypadText, lookup } from './studio-keypad.mjs';
import { describeScenario as lightText, evaluateLight } from './studio-light.mjs';
import { describeScenario as matrixText } from './studio-matrix.mjs';

// Keep only the nearest witness per outcome. Stable ties follow the scan order.
// examined counts alternative inputs, excluding the starting point.
function search(description, scan) {
  let examined = 0;
  const outcomes = new Map();
  const compare = (a, b) => a.distance - b.distance || a.priority - b.priority || a.order - b.order;
  scan((key, distance, data, label, detail, priority = 0) => {
    ++examined;
    if (key === undefined) return;
    const hit = { distance, priority, order: examined, variant: { label, detail, data } };
    if (!outcomes.has(key) || compare(hit, outcomes.get(key)) < 0) outcomes.set(key, hit);
  });
  const variants = [...outcomes.values()]
    .sort(compare)
    .slice(0, 3)
    .map((hit) => hit.variant);
  if (!variants.length) description += ' No different outcome in this search.';
  return { examined, description, variants };
}

function scheduler(input) {
  const run = (data) => [simulate(data, true).tasks, simulate(data).tasks];
  const misses = (tasks) =>
    tasks
      .filter((t) => t.slack < 0)
      .map((t) => t.name)
      .join(',');
  const baseline = run(input);
  const trial =
    input.experiment === 'inversion' ? 'With inheritance' : 'With ' + input.tasks[0].name + ' first';
  const fields = { cpu: 'CPU', lock: 'lock', release: 'release', priority: 'priority' };
  return search(
    'Changed one job setting at a time in both schedules. Relative deadlines stay fixed.',
    (check) => {
      for (const [field, title] of Object.entries(fields)) {
        const [min, max] = limits[field];
        for (const [index, task] of input.tasks.entries()) {
          for (let n = min; n <= max; ++n) {
            if (
              n === task[field] ||
              (field === 'cpu' && n < task.lock) ||
              (field === 'lock' && n > task.cpu)
            )
              continue;
            // Only the ordering and ties matter for a priority edit. Try each
            // other job's level and its two immediate neighbours.
            if (
              field === 'priority' &&
              !input.tasks.some((t, i) => i !== index && Math.abs(t.priority - n) <= 1)
            )
              continue;
            const tasks = input.tasks.map((t) => ({ ...t }));
            tasks[index][field] = n;
            const data = { ...input, tasks };
            const runs = run(data);
            const side = runs.findIndex((tasks, i) => misses(tasks) !== misses(baseline[i]));
            if (side < 0) {
              check();
              continue;
            }
            const changes = runs[side].filter((t, i) => t.slack < 0 !== baseline[side][i].slack < 0);
            const changed = changes.find((t) => t.slack < 0) ?? changes[0];
            const when = side ? 'In the baseline' : trial;
            const detail =
              when +
              ', ' +
              changed.name +
              (changed.slack < 0 ? ' now misses' : ' now meets') +
              ' its deadline. It finishes at ' +
              changed.finish +
              ' ms and is due at ' +
              changed.due +
              ' ms.';
            const label =
              task.name +
              ' ' +
              title +
              ' ' +
              task[field] +
              ' → ' +
              n +
              (field === 'priority' ? '' : ' ms');
            const priority =
              (changed.slack < 0 ? 0 : 4) + 2 * side + Number(changed.name !== task.name);
            check(
              runs.map(misses).join('|'),
              Math.abs(n - task[field]),
              data,
              label,
              detail,
              priority,
            );
          }
        }
      }
    },
  );
}

// Only receive and gate events can affect routing. Their times are linear
// in the edited setting. Check the integral neighbours of every crossing,
// including exact ties, and let simulateLine resolve delivery order.
function crossings(events, value, min, max, rate) {
  const points = new Set();
  for (const [i, a] of events.entries()) {
    for (const b of events.slice(i + 1)) {
      const slope = rate(a) - rate(b);
      if (!slope) continue;
      const tie = value + (b.at - a.at) / slope;
      for (const n of [Math.ceil(tie) - 1, Math.ceil(tie), Math.floor(tie) + 1]) {
        if (n >= min && n <= max && n !== value) points.add(n);
      }
    }
  }
  return points;
}

function conveyor(input) {
  const { stats, events } = simulateLine(input);
  const routing = events.filter((e) => e.kind === 'receive' || e.kind === 'gate');
  const { fault, delayMs, spacingMs, parcel, policy } = input;
  return search(
    'Compared routing totals at nearby scanner settings and under the other routing policy.',
    (check) => {
      function test(patch, distance, label) {
        const {
          scenario,
          stats: { held, wrong },
          parcels,
        } = simulateLine({ ...input, ...patch });
        if (held === stats.held && wrong === stats.wrong) return check();
        const p = parcels[scenario.parcel - 1];
        const name = scenario.policy === 'fifo' ? 'FIFO' : 'ID tracking';
        const timing =
          scenario.fault === 'delay'
            ? ' Scan ' +
              p.id +
              ' arrives ' +
              (p.messageAt === p.gateAt
                ? 'at the gate deadline.'
                : Math.abs(p.messageAt - p.gateAt) +
                  ' ms ' +
                  (p.messageAt > p.gateAt ? 'late.' : 'early.'))
            : '';
        check(
          [wrong, held].join(),
          distance,
          scenario,
          label,
          name +
            ' misroutes ' +
            wrong +
            ' and holds ' +
            held +
            ' of ' +
            parcels.length +
            ' parcels.' +
            timing,
        );
      }
      // Prefer timing boundaries for an existing delay. For a missing or
      // healthy scan, changing the controller counts as one setting.
      if (fault === 'delay') {
        const moves = (e) => Number(e.id === parcel && e.kind === 'receive');
        for (const n of crossings(routing, delayMs, 0, 4000, moves)) {
          test({ delayMs: n }, Math.abs(n - delayMs), 'Extra delay ' + delayMs + ' → ' + n + ' ms');
        }
      }
      const other = policy === 'fifo' ? 'tracked' : 'fifo';
      test(
        { policy: other },
        fault === 'delay' ? Infinity : 1,
        other === 'tracked' ? 'Track parcel IDs' : 'Use FIFO',
      );
      if (fault !== 'none' && policy === 'fifo') {
        for (const n of crossings(routing, spacingMs, 800, 1600, (e) => e.id - 1)) {
          test({ spacingMs: n }, Math.abs(n - spacingMs), 'Spacing ' + spacingMs + ' → ' + n + ' ms');
        }
        for (let n = 1; n <= LINE.manifest.length; ++n) {
          if (n !== parcel)
            test({ parcel: n }, Math.abs(n - parcel), 'Fault on parcel ' + parcel + ' → ' + n);
        }
      }
      if (fault !== 'delay')
        test({ fault: 'delay' }, Infinity, 'Delay scan ' + parcel + ' by ' + delayMs + ' ms');
      if (fault !== 'outage') test({ fault: 'outage' }, Infinity, 'Drop scan ' + parcel);
    },
  );
}

function display(input) {
  const rows = [];
  for (let position = 0; position < input.digits; ++position) {
    for (const row of sweep({ ...input, position })) {
      const { segment, stuck, wrong, unreadable, firstMismatch } = row;
      const data = { ...input, position, segment, stuck };
      const distance = ['position', 'segment', 'stuck'].filter(
        (key) => data[key] !== input[key],
      ).length;
      const first = firstMismatch === null ? null : sample(data, firstMismatch);
      const key = [wrong, unreadable, firstMismatch, first?.observed].join();
      rows.push({ key, distance, data, first, wrong, unreadable });
    }
  }
  const base = rows.find((row) => !row.distance);
  return search(
    'Tested every segment, position and stuck state over the same count window.',
    (check) => {
      for (const { key, distance, data, first, wrong, unreadable } of rows) {
        if (!distance) continue;
        if (key === base.key) {
          check();
          continue;
        }
        const label =
          'Digit ' +
          (data.position + 1) +
          ' from left · ' +
          data.segment.toUpperCase() +
          ' stuck ' +
          data.stuck;
        const detail = first
          ? 'First mismatch ' +
            first.expected +
            ' → ' +
            first.observed +
            '. ' +
            wrong +
            ' wrong but readable, ' +
            unreadable +
            ' unreadable.'
          : 'The fault is invisible throughout this window.';
        check(key, distance, data, label, detail, wrong ? -wrong : unreadable ? 0 : 1);
      }
    },
  );
}

function replay(input) {
  const original = simulatePair(input).legacy.firstMismatch;
  const { events } = input;
  return search(
    'Tried one-step edits, adjacent swaps and late copies in the Replay model. No C run.',
    (check) => {
      function test(list, label, distance) {
        const data = { ...input, events: list };
        const { legacy, fixed } = simulatePair(data);
        const n = legacy.firstMismatch;
        if (!fixed.passed) throw Error('The fixed model disagrees with the Replay oracle.');
        if (n === original) return check();
        const detail =
          n === null
            ? 'Both models now agree at every event. This masks the original failure.'
            : 'At event ' +
              n +
              ', the legacy display shows ' +
              legacy.actual[n - 1] +
              ' while the fixed display shows ' +
              fixed.actual[n - 1] +
              '.';
        check(n, distance, validateCase(data), label, detail, n === null ? 1 : 0);
      }
      // Start at the end to keep the longest prefix intact for ties.
      for (let i = events.length - 1; i >= 0; --i) {
        const e = events[i];
        for (const field of ['generation', 'sequence', 'value']) {
          const value = field === 'value';
          for (const next of [e[field] - 1, e[field] + 1]) {
            if (next < (value ? 0 : 1) || next > (value ? 99 : 999)) continue;
            const list = events.slice();
            list[i] = { ...e, [field]: next };
            test(list, 'Event ' + (i + 1) + ' · ' + field + ' ' + e[field] + ' → ' + next, 1);
          }
        }
        if (i && JSON.stringify(e) !== JSON.stringify(events[i - 1])) {
          const list = events.slice();
          [list[i], list[i - 1]] = [list[i - 1], list[i]];
          test(list, 'Swap events ' + i + ' and ' + (i + 1), 2);
        }
      }
      if (events.length < 64) {
        const copied = new Set();
        for (const [i, e] of events.entries()) {
          const key = JSON.stringify(e);
          if (copied.has(key)) continue;
          copied.add(key);
          test([...events, e], 'Repeat event ' + (i + 1) + ' at the end', 3);
        }
      }
    },
  );
}

const deviceText = { climate: climateText, keypad: keypadText, light: lightText, matrix: matrixText };

function deviceSearch({ device, input }, reference) {
  const entry = reference?.devices?.[device];
  if (reference?.schema !== runSchema || reference.target !== 'host' || !entry) {
    return unavailable('Load the matching Hardware lab host recording to compare device inputs.');
  }
  try {
    checkRecording(device, entry);
  } catch {
    return unavailable(
      'The Hardware lab recording failed validation. No device comparisons are available.',
    );
  }
  const { study } = entry;
  const description =
    device === 'light'
      ? 'Checked nearby counts and bus faults in the light model against a validated host study.'
      : 'Compared fault settings in the recorded host study. No device was connected.';
  return search(description, (check) => {
    function test(settings, label, distance, classify) {
      const data = deviceCase(device, settings);
      const key = classify(data.input);
      if (key === classify(input)) return check();
      check(key, distance, data, label, deviceText[device](study, data.input));
    }
    if (device === 'matrix') {
      for (const { fault } of study.runs) {
        if (fault <= 0 || input.fault === fault) continue;
        test(
          { fault, step: fault },
          'Refuse write ' + fault,
          Math.abs(input.fault - fault),
          (settings) => {
            const run = study.runs[settings.fault + 1];
            if (!run.fault) return 'clean';
            return run.exit ? 'stopped' : run.writes.at(-1).rows ? 'stuck' : 'missed';
          },
        );
      }
    }
    if (device === 'climate') {
      for (const { bit } of study.flips) {
        if (bit === input.bit) continue;
        test(
          { mode: 'flip', bit },
          'Flip packet bit ' + bit,
          Math.abs((input.bit ?? 0) - bit),
          (settings) => {
            const run = recording(study, settings);
            if (run.mode !== 'flip') return run.mode;
            return run.sample[0] !== study.controls[0].sample[0]
              ? 'temperature'
              : run.sample[1] !== study.controls[0].sample[1]
                ? 'humidity'
                : 'checksum';
          },
        );
      }
    }
    if (device === 'keypad') {
      const classify = (settings) =>
        settings.mode + lookup(study, settings).scans.filter((scan) => scan.key).length;
      const keys = study.runs
        .filter((r) => r.cells[0] >= 0 && r.cells[1] === -1 && !r.refuseAt)
        .map((r) => r.scans[0].key);
      for (const key of keys) {
        if (key === input.second || (key === input.key && input.mode === 'release')) continue;
        test(
          { ...input, mode: 'release', key },
          'Fail the release read for ' + key,
          key === input.key || input.mode === 'release' ? 1 : 2,
          classify,
        );
      }
      if (input.mode !== 'press')
        test({ ...input, mode: 'press' }, 'Fail the press read for ' + input.key, 1, classify);
      if (input.mode !== 'pair')
        test({ ...input, mode: 'pair' }, 'Hold ' + input.key + ' and ' + input.second, 1, classify);
    }
    if (device === 'light') {
      const classify = (settings) => {
        const r = evaluateLight(settings);
        if (r.reported === null) return 'missing';
        if (r.reportedBright !== r.expectedBright)
          return r.reportedBright ? 'false bright' : 'false dark';
        return r.reported === r.reference ? 'same' : 'wrong lux';
      };
      for (let n = Math.max(0, input.count - 256); n <= Math.min(65535, input.count + 256); ++n) {
        if (n !== input.count)
          test(
            { ...input, count: n },
            'Count ' + input.count + ' → ' + n,
            Math.abs(n - input.count),
            classify,
          );
      }
      const labels = {
        swap: 'Swap bytes',
        stale: 'Repeat the previous word',
        clean: 'Remove the bus fault',
        read: 'Refuse the read',
      };
      for (const [fault, label] of Object.entries(labels)) {
        if (fault !== input.fault) test({ ...input, fault }, label, 1, classify);
      }
    }
  });
}

function unavailable(description) {
  return { examined: 0, description, variants: [] };
}

export function challenge({ kind, data }, reference) {
  switch (kind) {
    case 'scheduler':
      return scheduler(data);
    case 'twin':
      return conveyor(data);
    case 'bench':
      return display(data);
    case 'replay':
      return replay(data);
    case 'device':
      return deviceSearch(data, reference);
    case 'recipe':
      return unavailable(
        'A budget needs measured probe times. Run the recipe on a compatible target.',
      );
    case 'cases':
      return unavailable(
        'Casebook releases keep their fingerprint. Export the scenario as a Replay case to edit it.',
      );
    default:
      throw Error('Choose a validated Hub pack item.');
  }
}

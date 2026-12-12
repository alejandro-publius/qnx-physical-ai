// Compare validated Exchange inputs locally. Each trend describes one quantity.
// A changed stimulus can change the outcome without changing the implementation.
import { sample, sweep } from '../lab/bench.mjs';
import { simulatePair } from '../replay/reduce.mjs';
import { simulateLine } from './line.mjs';
import { STEPS } from './recipe.mjs';
import { simulate } from './scheduler.mjs';
import { deviceObservation } from './studio-case.mjs';
import { recording as climateRun } from './studio-climate.mjs';
import { lookup as keypadRun } from './studio-keypad.mjs';
import { evaluateLight } from './studio-light.mjs';
import { devices, runSchema } from './studio-sources.mjs';

function row(label, before, after, trend = 'changed') {
  return {
    label,
    before: String(before),
    after: String(after),
    trend: before === after ? 'same' : trend,
  };
}

function fewer(before, after) {
  return after < before ? 'better' : after > before ? 'worse' : 'changed';
}

function scheduler(a, b) {
  const inversion = b.experiment === 'inversion';
  const title = inversion ? 'Priority inversion' : 'Preemption';
  const policy = inversion ? 'With inheritance' : 'With ' + b.tasks[0].name + ' first';
  const metrics = [],
    concerns = [];
  const comparable =
    a.experiment === b.experiment && a.tasks.every((t, i) => t.name === b.tasks[i].name);
  if (!comparable) {
    const trial = (d) => (d.experiment === 'inversion' ? 'Inheritance' : d.tasks[0].name + ' first');
    metrics.push(row('Priority policy', trial(a), trial(b)));
    concerns.push(
      'The experiment or task list changed. Compare the same jobs to isolate the effect.',
    );
  }
  function compare(label, trial) {
    const left = simulate(a, trial).tasks,
      right = simulate(b, trial).tasks;
    const missed = (tasks) => tasks.filter((t) => t.slack < 0);
    const names = (tasks) =>
      tasks.length ? tasks.length + ' · ' + tasks.map((t) => t.name).join(', ') : '0';
    const worst = (tasks) => tasks.reduce((x, y) => (x.slack <= y.slack ? x : y));
    const margin = (t) => t.slack + ' ms · ' + t.name;
    const old = missed(left),
      next = missed(right);
    const low = worst(left),
      current = worst(right);
    metrics.push(
      row(
        label + ' · misses',
        names(old),
        names(next),
        comparable ? fewer(old.length, next.length) : 'changed',
      ),
      row(
        label + ' · least slack',
        margin(low),
        margin(current),
        comparable ? fewer(current.slack, low.slack) : 'changed',
      ),
    );
    for (const t of next) {
      const previous = left.find((other) => other.name === t.name);
      if (!previous || previous.slack > t.slack) {
        const context = trial ? policy : 'In the baseline';
        concerns.push(
          `${context}, ${t.name} finishes at ${t.finish} ms, ${-t.slack} ms past its deadline.`,
        );
      }
    }
    return current;
  }
  compare('Baseline', false);
  const t = compare(comparable ? policy : 'Trial', true);
  const summary =
    t.slack < 0
      ? `${policy}, ${t.name} misses its deadline by ${-t.slack} ms.`
      : `${policy}, all three tasks meet their deadlines. ${t.name} has ${t.slack} ms to spare.`;
  return { title, source: 'Single CPU model · No OS trace', summary, metrics, concerns };
}

function twin(a, b) {
  const left = simulateLine(a),
    right = simulateLine(b);
  const policy = (d) => (d.policy === 'fifo' ? 'FIFO' : 'Tracking');
  const metrics = [row('Routing', policy(a), policy(b))],
    concerns = [];
  for (const [key, label] of [
    ['wrong', 'Wrong bin'],
    ['held', 'Held'],
  ]) {
    const ids = (run) => run.parcels.filter((p) => p.outcome === key).map((p) => '#' + p.id);
    const show = (list) => (list.length ? list.length + ' · ' + list.join(', ') : '0');
    const before = ids(left),
      after = ids(right);
    metrics.push(row(label, show(before), show(after), fewer(before.length, after.length)));
    const added = after.filter((id) => !before.includes(id));
    if (added.length)
      concerns.push(
        key === 'held'
          ? 'Plan for new holds on ' + added.join(', ') + '.'
          : 'Check new wrong routes for ' + added.join(', ') + '.',
      );
  }
  const { correct, held, wrong } = right.stats;
  metrics.push(
    row('Correct', left.stats.correct, correct, fewer(correct, left.stats.correct)),
    row('Last exit', left.duration + ' ms', right.duration + ' ms'),
  );
  if (a.fault !== 'none' && b.fault === 'none')
    concerns.push('The scanner fault was removed. Keep a run with the original fault.');
  const routes =
    left.stats.wrong === wrong
      ? `${policy(b)} routes ${correct} of ${right.parcels.length} parcels correctly.`
      : `Wrong routes ${wrong < left.stats.wrong ? 'fall' : 'rise'} from ${left.stats.wrong} to ${wrong}.`;
  const hold =
    held === 1
      ? 'One parcel is on hold.'
      : held
        ? `${held} parcels are on hold.`
        : 'No parcels are on hold.';
  const summary = routes + ' ' + hold;
  return {
    title: 'Parcel sorting line',
    source: 'Conveyor model · No hardware measurements',
    summary,
    metrics,
    concerns,
  };
}

function bench(a, b) {
  // The histogram computes the same counts as runBench without allocating
  // 10,000 display frames per side. Decode just the first visible mismatch.
  function read(d) {
    const observed = sweep(d).find((r) => r.segment === d.segment && r.stuck === d.stuck);
    const first = observed.firstMismatch === null ? null : sample(d, observed.firstMismatch);
    return { ...observed, example: first ? first.expected + ' → ' + first.observed : 'None' };
  }
  const left = read(a),
    right = read(b);
  const sameRange = a.digits === b.digits && a.start === b.start && a.end === b.end;
  const range = (d) => (d.start === d.end ? d.start : d.start + '–' + d.end);
  const metrics = [
    row('Fault window', range(a), range(b)),
    row('First mismatch', left.example, right.example),
  ];
  const concerns = [];
  for (const [key, label] of [
    ['wrong', 'Wrong but readable'],
    ['unreadable', 'Unreadable'],
  ]) {
    metrics.push(
      row(label, left[key], right[key], sameRange ? fewer(left[key], right[key]) : 'changed'),
    );
    if (right[key] > left[key])
      concerns.push(`${label} counts increase from ${left[key]} to ${right[key]}.`);
  }
  if (left.firstMismatch !== null && right.firstMismatch === null)
    concerns.push(
      'The fault no longer changes the display. Keep the original window to reproduce the mismatch.',
    );
  const title = 'Segment ' + b.segment.toUpperCase() + ' stuck ' + b.stuck;
  const summary =
    right.firstMismatch === null
      ? 'The display shows every count correctly.'
      : 'The first incorrect display is ' +
        right.example +
        (right.example.includes('?') ? ' (? marks an unreadable digit).' : '.');
  return { title, source: 'Display model · No GPIO measurements', summary, metrics, concerns };
}

// A longer stream of fresh events must not hide lost replay coverage. Compare
// each event with the newest accepted update, including across reconnects.
export function replayCoverage({ events }) {
  const counts = {
    events: events.length,
    reconnects: 0,
    'stale generations': 0,
    'late sequences': 0,
    duplicates: 0,
  };
  let latest = events[0];
  for (const update of events.slice(1)) {
    if (update.generation < latest.generation) counts['stale generations']++;
    else if (update.generation > latest.generation) {
      counts.reconnects++;
      latest = update;
    } else if (update.sequence === latest.sequence) counts.duplicates++;
    else if (update.sequence < latest.sequence) counts['late sequences']++;
    else latest = update;
  }
  return counts;
}

function replay(a, b) {
  function read(data) {
    const scenario = data.release?.scenario ?? data;
    const { legacy, fixed } = simulatePair(scenario);
    const mismatches = (run) => run.actual.filter((v, i) => v !== run.expected[i]).length;
    const n = legacy.firstMismatch;
    const values = n === null ? null : `${legacy.actual[n - 1]} instead of ${legacy.expected[n - 1]}`;
    return {
      coverage: replayCoverage(scenario),
      legacy: mismatches(legacy),
      fixed: mismatches(fixed),
      n,
      values,
    };
  }
  const left = read(a),
    right = read(b);
  const first = (run) => (run.n ? `Event ${run.n} · ${run.values}` : 'None');
  const metrics = [
    row('Events', left.coverage.events, right.coverage.events),
    row('First legacy mismatch', first(left), first(right)),
    row('Legacy mismatches', left.legacy, right.legacy),
    row('Fixed mismatches', left.fixed, right.fixed, fewer(left.fixed, right.fixed)),
  ];
  const concerns = [];
  if (left.legacy && !right.legacy)
    concerns.push(
      'This case no longer reproduces the legacy failure. Keep the original as a regression test.',
    );
  const reduced = Object.keys(left.coverage)
    .filter((key) => left.coverage[key] > right.coverage[key])
    .map((key) => `${key} (${left.coverage[key]} → ${right.coverage[key]})`);
  if (reduced.length) {
    const advice =
      left.legacy && !right.legacy ? '' : ' Keep the original and add this case separately.';
    concerns.push('Replay coverage falls for ' + reduced.join(', ') + '.' + advice);
  }
  if (right.fixed)
    concerns.push('The fixed model disagrees with the oracle. Inspect the event stream.');
  let summary = 'Both models match the oracle on every event.';
  if (right.fixed) summary = 'The fixed model disagrees with the oracle.';
  else if (right.legacy) {
    const still = left.values === right.values && left.n !== right.n ? 'still ' : '';
    summary = `At event ${right.n}, the legacy model ${still}shows ${right.values}. The fixed model matches every event.`;
  } else if (left.legacy) {
    summary = `The legacy model showed ${left.values} at event ${left.n}. Both models now match the oracle.`;
  }
  return {
    title: b.release?.title ?? b.id,
    source: 'Replay model and oracle · Simulated outputs',
    summary,
    metrics,
    concerns,
  };
}

function recipe(a, b) {
  const platform = (d) => (d.steps.some((id) => STEPS[id].native) ? 'QNX only' : 'Host + QNX');
  const metrics = [
    row('Probes', a.steps.join(' → '), b.steps.join(' → ')),
    row('Samples per probe', a.samples, b.samples),
    row('Runner', platform(a), platform(b)),
  ];
  const concerns = [];
  const dropped = a.steps.filter((id) => !b.steps.includes(id));
  if (dropped.length)
    concerns.push('Dropped probes leave gaps in coverage for ' + dropped.join(', ') + '.');
  if (a.samples > b.samples)
    concerns.push(
      'Fewer samples can change the p99 estimate. Repeat the run at the original sample count.',
    );
  if (platform(a) !== platform(b) && platform(b) === 'QNX only')
    concerns.push('The new probe set requires a QNX runner.');
  const limit = (d, id) =>
    !d.steps.includes(id) ? 'No probe' : d.budgetNs[id] ? d.budgetNs[id] + ' ns' : 'No limit';
  for (const id of new Set([...a.steps, ...b.steps])) {
    const old = a.budgetNs[id],
      next = b.budgetNs[id];
    if (!old && !next) continue;
    metrics.push(row(id + ' p99 limit', limit(a, id), limit(b, id)));
    if (old === next || !b.steps.includes(id)) continue;
    if (!next) concerns.push(`The ${id} probe no longer checks the ${old} ns p99 limit.`);
    else if (!old || next < old)
      concerns.push(
        `The ${id} p99 budget ${old ? 'tightens' : 'is set'} to ${next} ns. Verify it on the intended target.`,
      );
    else
      concerns.push(`The ${id} p99 limit rises to ${next} ns. A previously failing run could pass.`);
  }
  const count = b.steps.length;
  const summary =
    `${count} ${count === 1 ? 'probe' : 'probes'} with ${b.samples} samples each. ` +
    (platform(b) === 'QNX only' ? 'Requires QNX.' : 'Can run on the host or QNX.');
  return { title: b.name, source: 'Recipe settings · No probes run', summary, metrics, concerns };
}

function climate(study, a, b) {
  const left = climateRun(study, a),
    right = climateRun(study, b);
  const value = (run, index, unit) =>
    run.sample ? (run.sample[index] / 1000).toFixed(3) + unit : 'No reading';
  const guard = (run) => (run.guarded ? 'Accepted' : 'Rejected');
  return [
    row('Temperature', value(left, 0, ' °C'), value(right, 0, ' °C')),
    row('Relative humidity', value(left, 1, '%'), value(right, 1, '%')),
    row('CRC guard', guard(left), guard(right)),
  ];
}

function matrix(study, a, b) {
  const left = study.runs[a.fault + 1],
    right = study.runs[b.fault + 1];
  const lit = (write) =>
    Array.from({ length: 8 }, (_, i) => i + 1)
      .filter((n) => write?.rows & (1 << (n - 1)))
      .join(', ') || 'None';
  return [
    row('Selected step', a.step, b.step),
    row('Rows lit at step', lit(left.writes[a.step - 1]), lit(right.writes[b.step - 1])),
    row('Rows lit at exit', lit(left.writes.at(-1)), lit(right.writes.at(-1))),
    row('Exit code', left.exit, right.exit),
    row('Cleanup', left.cleanup ? 'Yes' : 'No', right.cleanup ? 'Yes' : 'No'),
  ];
}

function keypad(study, a, b) {
  const left = keypadRun(study, a).scans,
    right = keypadRun(study, b).scans;
  const keys = (scans) => scans.map((s) => s.key || 'None').join(' → ');
  return [
    row('Keys returned', keys(left), keys(right)),
    row('First scan ends', left[0].end + ' ms', right[0].end + ' ms'),
    row('Second scan ends', left[1].end + ' ms', right[1].end + ' ms'),
  ];
}

function light(study, a, b) {
  const left = evaluateLight(a),
    right = evaluateLight(b);
  const lux = (reading) => (reading.reported === null ? 'No reading' : reading.reported + ' lx');
  const state = (bright) => (bright === null ? 'Unknown' : bright ? 'Bright' : 'Dark');
  return [
    row('Threshold', a.thresholdTenths / 10 + ' lx', b.thresholdTenths / 10 + ' lx'),
    row('Reported light', lux(left), lux(right)),
    row('Expected', state(left.expectedBright), state(right.expectedBright)),
    row('Modeled decision', state(left.reportedBright), state(right.reportedBright)),
  ];
}

function device(a, b, reference) {
  if (a.device !== b.device) throw Error('Compare cases for the same device.');
  const id = b.device;
  const title = devices[id].name;
  const entry = reference?.devices?.[id];
  let summary;
  try {
    if (reference?.schema !== runSchema || reference.target !== 'host')
      throw Error('Missing host recording.');
    // Validates the sample pin and the full study before selecting either case.
    summary = deviceObservation(entry, b).message;
  } catch {
    return {
      title,
      source: 'No verified host recording',
      summary: 'Device behavior is unavailable.',
      metrics: [],
      concerns: ['Load the matching Hardware lab recording to review this case.'],
    };
  }
  const source =
    id === 'light'
      ? 'Host C sweep and threshold model · No hardware measurements'
      : 'Host C recording · No hardware measurements';
  const metrics = { climate, matrix, keypad, light }[id](entry.study, a.input, b.input);
  return { title, source, summary, metrics, concerns: [] };
}

const comparisons = { scheduler, twin, bench, cases: replay, replay, recipe, device };

export function impact(before, after, reference) {
  const kind = (after ?? before)?.kind;
  if (!Object.hasOwn(comparisons, kind) || (before && after && before.kind !== after.kind))
    throw Error('Choose one or two Exchange items of the same kind.');
  // For additions and removals describe only the available observation. There
  // is no baseline for a performance or quality judgment on these rows.
  const result = comparisons[kind]((before ?? after).data, (after ?? before).data, reference);
  if (!before || !after) {
    result.summary = (before ? 'Removed. ' : 'Added. ') + result.summary;
    if (!after)
      result.concerns.push('Removing this input drops its coverage. Check for an equivalent test.');
    for (const metric of result.metrics) {
      metric[before ? 'after' : 'before'] = '—';
      metric.trend = 'changed';
    }
  }
  return result;
}

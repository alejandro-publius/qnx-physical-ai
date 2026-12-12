import { evaluate, validateCase } from './model.mjs';

// Index of the last accepted event identifies the entire state of a display.
function advance(events, previous, i, legacy) {
  if (previous === -1) return i;
  const last = events[previous], next = events[i];
  if (next.generation !== last.generation) return legacy || next.generation > last.generation ? i : previous;
  return next.sequence > last.sequence ? i : previous;
}

export function simulatePair(input) {
  const scenario = validateCase(input);
  const simulate = legacy => {
    let current = -1;
    const values = scenario.events.map((_, i) => {
      current = advance(scenario.events, current, i, legacy);
      return scenario.events[current].value;
    });
    return evaluate(scenario, values);
  };
  return { legacy: simulate(true), fixed: simulate(false) };
}

// Preserve which displays visibly changed on the healthy update. A new
// revision can legitimately resend the value one display already showed.
function changes(legacy, fixed, value) {
  return (legacy !== value ? 1 : 0) + (fixed !== value ? 2 : 0);
}

// Independently check freshness from the input stream and visible agreement
// from the replay outputs. An old packet can accidentally match the display.
function signature(scenario, kept) {
  const { legacy, fixed } = simulatePair(scenario);
  if (!fixed.passed) throw new Error('Fixed display disagrees with the replay oracle.');
  if (legacy.passed) throw new Error('No visible failure to reduce. Both displays agree.');
  const fault = legacy.firstMismatch - 1;
  const result = {
    failure: kept[fault], wrong: legacy.actual[fault], correct: fixed.actual[fault],
    recovery: null, changed: 0,
  };
  let newest = 0;
  for (const [i, event] of scenario.events.entries()) {
    const revision = event.generation * 1000 + event.sequence;
    if (revision <= newest) continue;
    newest = revision;
    if (i <= fault || legacy.actual[i] !== event.value || fixed.actual[i] !== event.value) continue;
    const changed = changes(legacy.actual[i - 1], fixed.actual[i - 1], event.value);
    if (changed) return { ...result, recovery: kept[i], changed };
  }
  return result;
}

export function reduceCase(input) {
  const source = validateCase(input);
  const { events } = source;
  const numbers = events.map((_, i) => i + 1);
  const goal = signature(source, numbers);
  const { failure, wrong, correct, recovery } = goal;

  // Dynamic programming over prefixes. Skipping is free except at the two
  // required positions. Identical display states have identical futures, so
  // only the shortest prefix reaching each pair needs to survive.
  let states = new Map([['-1,-1', { a: -1, b: -1, kept: [] }]]);
  let checks = 0;
  for (let i = 0; i < (recovery ?? failure); ++i) {
    const n = i + 1;
    const next = n === failure || n === recovery ? new Map() : new Map(states);
    for (const state of states.values()) {
      ++checks;
      const a = advance(events, state.a, i, true);
      const b = advance(events, state.b, i, false);
      const left = events[a].value, right = events[b].value;
      if (n < failure && left !== right) continue;
      if (n === failure && (left !== wrong || right !== correct)) continue;
      if (n > failure) {
        const changed = a === i && b === i
          ? changes(events[state.a].value, events[state.b].value, events[i].value)
          : 0;
        if (changed !== (n === recovery ? goal.changed : 0)) continue;
      }
      const key = a + ',' + b;
      const best = next.get(key);
      if (!best || state.kept.length + 1 < best.kept.length) {
        next.set(key, { a, b, kept: [...state.kept, n] });
      }
    }
    states = next;
  }

  let kept;
  for (const path of states.values()) {
    if (!kept || path.kept.length < kept.length) kept = path.kept;
  }
  if (!kept) throw new Error('Could not reproduce the original failure.');
  const removed = numbers.filter(n => !kept.includes(n));
  const id = removed.length ? source.id.slice(0, 44).replace(/-$/, '') + '-min' : source.id;
  const scenario = validateCase({ ...source, id, events: kept.map(n => events[n - 1]) });
  const result = signature(scenario, kept);
  if (Object.keys(goal).some(key => goal[key] !== result[key])) {
    throw new Error('Reduced case changed the failure or recovery.');
  }

  const explanation = `Original event ${failure} showed ${wrong} instead of ${correct}. ` +
    (recovery === null
      ? 'No later fresh update visibly restored agreement.'
      : `At event ${recovery}, both displays accepted a fresh update and showed ${events[recovery - 1].value}.`);
  return { scenario, kept, removed, checks, minimality: 'Exact minimum', explanation, recovery };
}

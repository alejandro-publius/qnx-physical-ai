import { evaluate, observations, validateCase } from '../replay/model.mjs';

export const TRACE_HEADER = 'generation,sequence,value,observed';
export const TRACE_BYTES = 16 * 1024;
const fields = TRACE_HEADER.split(',');
const scenarioFor = events => validateCase({ schema: 'qnx-hub/replay-v1', id: 'trace-inputs', events });

// One event per record. Never fill missing observations, reorder rows or discard duplicates.
export function parseTrace(csv) {
  if (typeof csv !== 'string' || !csv.length) throw Error('Provide a CSV recording with at least one event.');
  if (csv.length > TRACE_BYTES || new TextEncoder().encode(csv).length > TRACE_BYTES)
    throw Error('Choose a CSV of 16 KiB or less.');
  const [header, ...lines] = csv.replace(/^\uFEFF/, '').split(/\r?\n/);
  if (header !== TRACE_HEADER) throw Error('The first line must be ' + TRACE_HEADER + '.');
  if (lines.at(-1) === '') lines.pop();
  if (!lines.length || lines.length > 64) throw Error('Record 1 to 64 events after the header.');
  const values = [];
  const events = lines.map((line, i) => {
    const cells = line.split(',');
    if (cells.length !== 4) throw Error(`Event ${i + 1} needs four columns including the observed value.`);
    const [generation, sequence, value, observed] = cells.map((cell, j) => {
      if (!/^\d+$/.test(cell)) throw Error(`Event ${i + 1} needs an unsigned decimal integer for ${fields[j]}.`);
      return Number(cell);
    });
    values.push(observed);
    return { generation, sequence, value };
  });
  return { events: scenarioFor(events).events, observed: observations(values, events.length) };
}

function readSide(csv, side) {
  try {
    return parseTrace(csv);
  } catch (error) {
    throw Error(side + ' — ' + error.message);
  }
}

function inspect(scenario, values) {
  const check = evaluate(scenario, values);
  const mismatches = [], recoveries = [];
  let newest = 0, waiting = false;
  for (const [i, { generation, sequence }] of scenario.events.entries()) {
    // As in compare-targets, a stale repeat or unchanged output cannot establish recovery.
    const rank = generation * 1000 + sequence;
    if (check.actual[i] !== check.expected[i]) {
      mismatches.push(i + 1);
      waiting = true;
    } else if (waiting && rank > newest &&
      (check.actual[i] !== check.actual[i - 1] || check.expected[i] !== check.expected[i - 1])) {
      recoveries.push(i + 1);
      waiting = false;
    }
    newest = Math.max(newest, rank);
  }
  return { ...check, mismatches, recoveries, firstRecovery: recoveries[0] ?? null };
}

// The control is one recording. It must never be treated as a matching pair.
export function inspectTrace(csv) {
  const { events, observed } = readSide(csv, 'Before');
  const scenario = scenarioFor(events);
  return {
    schema: 'qnx-hub/trace-v1', source: 'supplied-csv', scenario,
    before: inspect(scenario, observed), after: null, delta: null,
  };
}

export function compareTraces(beforeCsv, afterCsv) {
  const report = inspectTrace(beforeCsv);
  const { events, observed } = readSide(afterCsv, 'After');
  const inputs = report.scenario.events;
  if (inputs.length !== events.length)
    throw Error(`Incomplete pair. Before has ${inputs.length} events and After has ${events.length}. Record the same inputs in order.`);
  for (const [i, event] of events.entries()) {
    for (const key of Object.keys(event)) {
      if (event[key] !== inputs[i][key])
        throw Error(`Event ${i + 1} has different inputs. ${key} is ${inputs[i][key]} in Before and ${event[key]} in After.`);
    }
  }
  const { before } = report;
  const after = inspect(report.scenario, observed);
  const delta = { changed: [], resolved: [], introduced: [], persistent: [] };
  for (const [i, expected] of before.expected.entries()) {
    if (before.actual[i] !== after.actual[i]) delta.changed.push(i + 1);
    if (before.actual[i] !== expected) {
      if (after.actual[i] === expected) delta.resolved.push(i + 1);
      else delta.persistent.push(i + 1);
    } else if (after.actual[i] !== expected) delta.introduced.push(i + 1);
  }
  return { ...report, after, delta };
}

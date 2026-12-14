// A report can prove consistency with this simulator. It cannot authenticate
// an author, a hardware target or a real measurement.
import { buildRun } from './engine.mjs';

export const MAX_REPORT_BYTES = 256 * 1024;
const SCHEMA = 'qnx-hub/twins-v1';

function replay(input) {
  const { device, scenario, seed } = input ?? {};
  if (!['robot', 'sequencer', 'monitor', 'scanner'].includes(device))
    throw new Error('Choose a supported twin for this replay.');
  if (!['incident', 'clean', 'burst'].includes(scenario))
    throw new Error('The replay scenario is missing or unsupported.');
  if (!Number.isInteger(seed) || seed < 1 || seed > 9999)
    throw new Error('The replay seed must be an integer from 1 to 9999.');
  return buildRun(device, scenario, seed);
}

function reportFor(run) {
  const { frames, events } = run;
  const faults = frames.filter(frame => frame.fault);
  const held = frames.filter(frame => frame.held).length;
  return {
    schema: SCHEMA,
    provenance: {
      generator: 'Genome Lab digital twins',
      data: 'Synthetic only',
      clock: 'Simulated',
      framesPerSecond: 5,
      scope: 'Offline software replay. No physical device, patient data or native QNX run.',
    },
    summary: {
      frames: frames.length,
      accepted: frames.length - held,
      held,
      faults: faults.length,
      missing: frames.filter(frame => frame.observed === null).length,
      equalValueFaults: faults.filter(frame => frame.expected === frame.observed).length,
      firstFaultIndex: faults[0]?.index ?? null,
      events: events.length,
    },
    run,
  };
}

// Only descend along keys of the trusted replay. This keeps the recursion
// bounded and prevents untrusted text from reaching a UI via a mismatch error.
function match(actual, expected, path) {
  if (Object.is(actual, expected)) return;
  if (!actual || typeof actual !== 'object' || !expected || typeof expected !== 'object' ||
      Array.isArray(actual) !== Array.isArray(expected))
    throw new Error(`Replay mismatch at ${path}.`);
  const keys = Object.keys(expected);
  if (keys.length !== Object.keys(actual).length ||
      (Array.isArray(expected) && actual.length !== expected.length))
    throw new Error(`Missing or extra data at ${path}.`);
  for (const key of keys) {
    if (!Object.hasOwn(actual, key)) throw new Error(`Missing field at ${path}.${key}.`);
    match(actual[key], expected[key], `${path}.${key}`);
  }
}

// JSON.parse silently keeps only the last occurrence of an object key. In
// valid JSON the number of colons outside strings equals the key count, even
// with escaped key names, reordered fields, indentation or quoted punctuation.
function keyCount(text) {
  let count = 0, quoted = false;
  for (let i = 0; i < text.length; i++) {
    if (quoted && text[i] === '\\') i++;
    else if (text[i] === '"') quoted = !quoted;
    else if (!quoted && text[i] === ':') count++;
  }
  return count;
}

export function createReport(run) {
  const fresh = replay(run);
  match(run, fresh, 'run');
  return reportFor(fresh);
}

export function verifyReport(text) {
  if (typeof text !== 'string') throw new Error('Select a JSON replay report.');
  if (text.length > MAX_REPORT_BYTES || new TextEncoder().encode(text).length > MAX_REPORT_BYTES)
    throw new Error('This replay report exceeds 256 KiB.');
  let input;
  try {
    input = JSON.parse(text);
  } catch {
    throw new Error('The replay report is not valid JSON.');
  }
  if (input?.schema !== SCHEMA) throw new Error('Unrecognized replay report version.');
  const fresh = replay(input.run);
  const expected = reportFor(fresh);
  match(input, expected, 'report');
  if (keyCount(text) !== keyCount(JSON.stringify(expected)))
    throw new Error('The replay report contains duplicate fields.');
  return fresh;
}

const frameFields = [
  'index', 't', 'expectedSource', 'observedSource', 'expectedSeq', 'observedSeq',
  'expected', 'observed', 'guarded', 'fault', 'held', 'reason', 'detail',
];

function csvField(value) {
  if (value === null) return '';
  if (typeof value !== 'string') return String(value);
  // Even a future simulator label should be treated as text by spreadsheet apps.
  const text = /^\s*[=+@-]/.test(value) ? "'" + value : value;
  return /[",\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}

// Rows include the run identity so a trace still makes sense after filtering.
// An empty numeric cell is a missing or rejected update, never a measured zero.
export function toCsv(run) {
  const { device, scenario, seed, frames } = createReport(run).run;
  const rows = [['origin', 'device', 'scenario', 'seed', ...frameFields].join(',')];
  for (const frame of frames) {
    rows.push(['synthetic', device, scenario, seed, ...frameFields.map(key => frame[key])]
      .map(csvField).join(','));
  }
  return rows.join('\r\n') + '\r\n';
}

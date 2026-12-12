// This module models a count sweep, independently of the upstream C samples.
// Segment A is bit zero. Bit seven is the decimal point, outside the fault set.
export const SEGMENTS = Object.freeze(['a', 'b', 'c', 'd', 'e', 'f', 'g']);
export const DEFAULT_CASE = Object.freeze({
  schema: 'qnx-hub/bench-v1', digits: 4, position: 3, segment: 'g', stuck: 'off', start: 8, end: 8,
});
const glyphs = ['abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg', 'acdefg', 'abc', 'abcdefg', 'abcdfg'];
const bit = segment => 1 << SEGMENTS.indexOf(segment);
const masks = glyphs.map(glyph => [...glyph].reduce((n, segment) => n | bit(segment), 0));

function checkFields(input, keys) {
  if (!input || typeof input !== 'object' ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(input)) ||
      Reflect.ownKeys(input).length !== keys.length ||
      !keys.every(key => {
        const d = Object.getOwnPropertyDescriptor(input, key);
        return d?.enumerable && Object.hasOwn(d, 'value');
      })) throw new Error('Expected precisely these data fields: ' + keys.join(', ') + '.');
}

function checkIndex(n, size, name) {
  if (!Number.isInteger(n) || Object.is(n, -0) || n < 0 || n >= size) {
    throw new Error(name + ' must be a whole number from 0 to ' + (size - 1) + '.');
  }
}

export function validateCase(input) {
  checkFields(input, Object.keys(DEFAULT_CASE));
  const { schema, digits, position, segment, stuck, start, end } = input;
  if (schema !== DEFAULT_CASE.schema) throw new Error('Unsupported bench case version.');
  if (digits !== 1 && digits !== 4) throw new Error('Choose a one- or four-digit display.');
  checkIndex(position, digits, 'Digit position');
  if (!SEGMENTS.includes(segment)) throw new Error('Select a segment from a through g.');
  if (stuck !== 'off' && stuck !== 'on') throw new Error('Select stuck off or on.');
  checkIndex(start, 10 ** digits, 'Start count');
  checkIndex(end, 10 ** digits, 'End count');
  if (start > end) throw new Error('End count must be at least the start count.');
  return { schema, digits, position, segment, stuck, start, end };
}

function force(mask, segment, stuck) {
  return stuck === 'on' ? mask | bit(segment) : mask & ~bit(segment);
}

function decode(mask) {
  return masks.indexOf(mask & 0x7f);
}

function frame({ digits, position, segment, stuck, start, end }, count) {
  const active = count >= start && count <= end;
  const expected = String(count).padStart(digits, '0');
  const controlMasks = [...expected].map(n => masks[n]);
  // The one-digit program lights the decimal point for the last count.
  if (digits === 1 && count === 9) controlMasks[0] |= 128;
  const observedMasks = [...controlMasks];
  if (active) observedMasks[position] = force(controlMasks[position], segment, stuck);
  const observed = observedMasks.map(mask => {
    const n = decode(mask);
    return n === -1 ? '?' : String(n);
  }).join('');
  const kind = !active ? 'clean' : observed === expected ? 'silent' :
    observed.includes('?') ? 'unreadable' : 'wrong';
  return { count, expected, observed, controlMasks, observedMasks, active, kind };
}

export function sample(input, count) {
  const config = validateCase(input);
  checkIndex(count, 10 ** config.digits, 'Count');
  return frame(config, count);
}

export function runBench(input = DEFAULT_CASE) {
  const config = validateCase(input);
  const values = 10 ** config.digits;
  const summary = {
    values, active: config.end - config.start + 1,
    wrong: 0, unreadable: 0, silent: 0, clean: 0, firstMismatch: null, recovery: null,
  };
  const trace = Array.from({ length: values }, (_, count) => {
    const row = frame(config, count);
    summary[row.kind]++;
    if (row.observed !== row.expected) summary.firstMismatch ??= count;
    else if (summary.firstMismatch !== null) summary.recovery ??= count;
    return row;
  });
  return { config, summary, trace };
}

// Only the selected column can change. A histogram over its ten digits avoids
// building fourteen full traces on every edit of the window.
export function sweep(input = DEFAULT_CASE) {
  const { digits, position, start, end } = validateCase(input);
  const divisor = 10 ** (digits - position - 1);
  const counts = Array(10).fill(0);
  const first = Array(10).fill(Infinity);
  for (let n = start; n <= end; n++) {
    const digit = Math.floor(n / divisor) % 10;
    counts[digit]++;
    first[digit] = Math.min(first[digit], n);
  }
  const rows = [];
  for (const segment of SEGMENTS) {
    for (const stuck of ['off', 'on']) {
      const row = { segment, stuck, wrong: 0, unreadable: 0, silent: 0, firstMismatch: null };
      for (let n = 0; n < 10; n++) {
        if (!counts[n]) continue;
        const seen = decode(force(masks[n], segment, stuck));
        if (seen === n) row.silent += counts[n];
        else {
          row.firstMismatch = Math.min(row.firstMismatch ?? Infinity, first[n]);
          if (seen === -1) row.unreadable += counts[n];
          else row.wrong += counts[n];
        }
      }
      rows.push(row);
    }
  }
  // Stable ties follow A through G with off before on.
  return rows.sort((a, b) => b.wrong - a.wrong || b.unreadable - a.unreadable);
}

export function report(input = DEFAULT_CASE) {
  const { config, summary } = runBench(input);
  return { schema: 'qnx-hub/bench-report-v1', target: 'model', config, summary, sweep: sweep(config) };
}

// A report carries model output only. Recheck all derived fields, including
// row order, without trusting a saved verdict or invoking property getters.
function same(actual, expected) {
  if (expected === null || typeof expected !== 'object') return Object.is(actual, expected);
  if (Array.isArray(expected)) {
    if (!Array.isArray(actual) || Object.getPrototypeOf(actual) !== Array.prototype ||
        actual.length !== expected.length || Reflect.ownKeys(actual).length !== expected.length + 1) {
      return false;
    }
    return expected.every((row, i) => {
      const d = Object.getOwnPropertyDescriptor(actual, i);
      return d?.enumerable && Object.hasOwn(d, 'value') && same(d.value, row);
    });
  }
  const keys = Object.keys(expected);
  checkFields(actual, keys);
  return keys.every(key => same(actual[key], expected[key]));
}

export function verifyReport(input) {
  checkFields(input, ['schema', 'target', 'config', 'summary', 'sweep']);
  const rebuilt = report(validateCase(input.config));
  if (!same(input, rebuilt)) throw new Error('Report differs from a fresh model run.');
  return rebuilt;
}

// Expand each counter into the recorder's byte order, including repeated
// multiplex scans. Returned bytes are predictions, never proof of execution.
export function rawPair(input = DEFAULT_CASE) {
  const config = validateCase(input);
  const scans = config.digits === 4 ? 10 : 1;
  const values = 10 ** config.digits;
  const control = new Uint8Array(values * scans * config.digits);
  const observed = new Uint8Array(control.length);
  let i = 0;
  for (let count = 0; count < values; count++) {
    const { controlMasks, observedMasks } = frame(config, count);
    for (let scan = 0; scan < scans; scan++) {
      control.set(controlMasks, i);
      observed.set(observedMasks, i);
      i += config.digits;
    }
  }
  return { control, observed };
}

export function verifyCaptures(input, control, observed) {
  const config = validateCase(input);
  const predicted = rawPair(config);
  const stride = config.digits === 4 ? 40 : 1;
  for (const [name, bytes] of Object.entries({ control, observed })) {
    if (!(bytes instanceof Uint8Array) || bytes.length !== predicted[name].length) {
      throw new Error('Expected ' + predicted[name].length + ' bytes for ' + name + '.');
    }
    for (let i = 0; i < bytes.length; i++) {
      if (bytes[i] !== predicted[name][i]) {
        throw new Error(name + ' differs at byte ' + i + ', count ' + Math.floor(i / stride) +
          ', scan ' + Math.floor((i % stride) / config.digits) + ', position ' + (i % config.digits) + '.');
      }
    }
  }
  return { capturesPerRun: control.length, bytesChecked: control.length + observed.length };
}

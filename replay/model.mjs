// Pure JSON contract shared by the browser, CLI and exported workflows.
const MAX_EVENTS = 64;

function plainField(object, key) {
  const entry = Object.getOwnPropertyDescriptor(object, key);
  return entry?.enumerable && Object.hasOwn(entry, 'value');
}

export function requireRecord(object, keys, label) {
  if (!object || typeof object !== 'object' ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(object)) ||
      Reflect.ownKeys(object).length !== keys.length || !keys.every(key => plainField(object, key))) {
    throw new Error(`Invalid ${label}. Expected only ${keys.join(', ')}.`);
  }
}

function list(values, label, parse) {
  if (!Array.isArray(values) || Object.getPrototypeOf(values) !== Array.prototype ||
      !values.length || values.length > MAX_EVENTS || Reflect.ownKeys(values).length !== values.length + 1) {
    throw new Error(`${label} must be a plain array with 1 to ${MAX_EVENTS} entries.`);
  }
  return Array.from({ length: values.length }, (_, i) => {
    if (!plainField(values, i)) throw new Error(`Invalid ${label} entry ${i + 1}.`);
    return parse(values[i], i);
  });
}

function integer(n, min, max, label) {
  if (!Number.isInteger(n) || Object.is(n, -0) || n < min || n > max) {
    throw new Error(`${label} must be an integer from ${min} to ${max}.`);
  }
  return n;
}

export function validateCase(input) {
  requireRecord(input, ['schema', 'id', 'events'], 'replay case');
  const { schema, id } = input;
  if (schema !== 'qnx-hub/replay-v1') throw new Error('Unknown replay schema.');
  if (typeof id !== 'string' || id.length > 48 || !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(id)) {
    throw new Error('Use a lowercase case ID starting with a letter, up to 48 characters, with optional hyphens.');
  }
  const events = list(input.events, 'Events', (event, i) => {
    const label = `Event ${i + 1}`;
    requireRecord(event, ['generation', 'sequence', 'value'], label);
    return {
      generation: integer(event.generation, 1, 999, label + ' generation'),
      sequence: integer(event.sequence, 1, 999, label + ' sequence'),
      value: integer(event.value, 0, 99, label + ' value'),
    };
  });
  return { schema, id, events };
}

export function encodeCase(input) {
  const { events } = validateCase(input);
  return events.length + '\n' +
    events.map(({ generation, sequence, value }) => `${generation} ${sequence} ${value}\n`).join('');
}

export function observations(values, count) {
  const observed = list(values, 'Observations', (n, i) => integer(n, 0, 99, `Observation ${i + 1}`));
  if (observed.length !== count) throw new Error('Expected one observation per event.');
  return observed;
}

export function evaluate(input, actual) {
  const { events } = validateCase(input);
  const observed = observations(actual, events.length);

  // Independent oracle: keep the greatest (generation, sequence) seen so far.
  // A reconnect supersedes all earlier generations, even if the sequence resets.
  let current = { generation: 0, sequence: 0 };
  const expected = events.map(event => {
    if (event.generation > current.generation ||
        (event.generation === current.generation && event.sequence > current.sequence)) {
      current = event;
    }
    return current.value;
  });
  const i = observed.findIndex((n, j) => n !== expected[j]);
  return { passed: i === -1, firstMismatch: i === -1 ? null : i + 1, expected, actual: observed };
}

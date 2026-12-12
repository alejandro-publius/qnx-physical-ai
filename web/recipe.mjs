// Data-only workflow validation used by the registry, Exchange and offline Builder.
const CATEGORIES = ['Timing', 'Concurrency', 'IPC', 'Diagnostics'];
const REQUIRED = ['id', 'name', 'version', 'author', 'description', 'category', 'steps'];
const FIELDS = [...REQUIRED, 'samples', 'budgetNs'];

function step(name, description, native = false) {
  return Object.freeze({ name, description, native });
}

export const STEPS = Object.freeze({
  clock: step('Clock read', 'Time monotonic clock reads and check that time never goes backward.'),
  mutex: step('Mutex', 'Lock an uncontended POSIX mutex, increment a counter and unlock it.'),
  pipe: step('Pipe', 'Write a 32-bit token to a local pipe and verify the value read back.'),
  shm: step(
    'Shared memory',
    'Write a value through one shared memory mapping and read it through another.',
  ),
  ipc: step(
    'Message passing',
    'Send a request to another thread and verify its reply on a private QNX channel.',
    true,
  ),
  pulse: step(
    'Pulse delivery',
    'Queue a QNX pulse locally and verify the received code and value.',
    true,
  ),
});

export function checkId(id) {
  if (typeof id !== 'string' || id.length > 64 || !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(id)) {
    throw new Error(
      'Recipe id must start with a letter and use lowercase kebab-case, up to 64 characters.',
    );
  }
}

function checkVersion(version) {
  if (
    typeof version !== 'string' ||
    version.length > 50 ||
    !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version) ||
    !version.split('.').every((part) => Number.isSafeInteger(Number(part)))
  ) {
    throw new Error(
      'Use a release version such as 1.0.0 with three safe integers and no leading zeros.',
    );
  }
}

function label(text, field, limit) {
  const clean = typeof text === 'string' ? text.trim() : '';
  if (!clean || clean.length > limit || /[\p{Cc}\p{Cs}\p{Bidi_Control}\u2028\u2029]/u.test(text)) {
    throw new Error(`${field} must be one line of 1–${limit} characters without control characters.`);
  }
  return clean;
}

function checkObject(value, field, allowed) {
  if (
    !value ||
    typeof value !== 'object' ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value))
  ) {
    throw new Error(`${field} must be a JSON object.`);
  }
  for (const key of Reflect.ownKeys(value)) {
    if (!allowed.includes(key)) {
      throw new Error(
        `Unknown ${field} field ${JSON.stringify(String(key))}. Allowed fields are ${allowed.join(', ')}.`,
      );
    }
    const entry = Object.getOwnPropertyDescriptor(value, key);
    if (!entry.enumerable || !Object.hasOwn(entry, 'value')) {
      throw new Error(`${field}.${key} must be a plain JSON field.`);
    }
  }
}

// Copy the collections so later input edits cannot change the validated recipe.
// Preserve probe order and give semantically equal budgets one key order.
export function validateRecipe(input) {
  checkObject(input, 'recipe', FIELDS);
  for (const field of REQUIRED) {
    if (!Object.hasOwn(input, field)) throw new Error(`Recipe is missing ${field}.`);
  }
  const { id, version, category } = input;
  checkId(id);
  checkVersion(version);
  const name = label(input.name, 'name', 80);
  const author = label(input.author, 'author', 64);
  const description = label(input.description, 'description', 240);
  if (!CATEGORIES.includes(category))
    throw new Error(`Choose a category from ${CATEGORIES.join(', ')}.`);

  const ids = Object.keys(STEPS);
  if (
    !Array.isArray(input.steps) ||
    !input.steps.length ||
    input.steps.length > ids.length ||
    Reflect.ownKeys(input.steps).length !== input.steps.length + 1
  ) {
    throw new Error(`steps must contain 1–${ids.length} unique probe IDs.`);
  }
  const steps = [];
  for (let i = 0; i < input.steps.length; i++) {
    const field = Object.getOwnPropertyDescriptor(input.steps, i);
    const id = field?.value;
    if (!field?.enumerable || !ids.includes(id)) {
      throw new Error(`Unknown probe at steps[${i}]. Choose from ${ids.join(', ')}.`);
    }
    if (steps.includes(id)) throw new Error(`Duplicate probe in steps. Select ${id} only once.`);
    steps.push(id);
  }

  const samples = Object.hasOwn(input, 'samples') ? input.samples : 200;
  if (!Number.isInteger(samples) || samples < 20 || samples > 5000) {
    throw new Error('samples must be an integer from 20 to 5000.');
  }
  const limits = Object.hasOwn(input, 'budgetNs') ? input.budgetNs : {};
  checkObject(limits, 'budgetNs', steps);
  const budgetNs = {};
  for (const id of steps) {
    if (!Object.hasOwn(limits, id)) continue;
    const limit = limits[id];
    if (!Number.isInteger(limit) || limit < 1 || limit > 10_000_000_000) {
      throw new Error(`budgetNs.${id} must be an integer from 1 to 10000000000 nanoseconds.`);
    }
    budgetNs[id] = limit;
  }
  return { id, name, version, author, description, category, steps, samples, budgetNs };
}

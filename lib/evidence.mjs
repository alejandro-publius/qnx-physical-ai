// Shipped verbatim with each workflow. The bundle digest identifies the inputs.
// These checks cannot authenticate a runner, its clock, or the measurements.
const RUN = ['schema', 'target', 'system', 'arch', 'samples', 'results'];
const REPORT = [...RUN, 'recipeId', 'version', 'digest', 'createdAt', 'passed'];
const PROBE = ['id', 'status', 'p50_ns', 'p99_ns', 'max_ns'];
const RESULT = [...PROBE, 'budgetNs', 'withinBudget', 'passed'];
const HOST_STEPS = ['clock', 'mutex', 'pipe', 'shm'];
const QNX_STEPS = [...HOST_STEPS, 'ipc', 'pulse'];

function check(ok, message) {
  if (!ok) throw new Error(message);
}

function dataField(object, key) {
  const property = Object.getOwnPropertyDescriptor(object, key);
  return property?.enumerable && Object.hasOwn(property, 'value');
}

// Accept plain JSON data only. In particular an absent field cannot be
// supplied by an inherited property, and validation never invokes a getter.
function record(value, label, required, optional = []) {
  check(value !== null && typeof value === 'object' &&
    [Object.prototype, null].includes(Object.getPrototypeOf(value)),
    `${label} must be an object`);
  for (const key of Reflect.ownKeys(value)) {
    check((required.includes(key) || optional.includes(key)) && dataField(value, key),
      `${label} has an unexpected field`);
  }
  for (const key of required) {
    check(Object.hasOwn(value, key), `${label} is missing ${key}`);
  }
}

function list(value, label) {
  check(Array.isArray(value) && Object.getPrototypeOf(value) === Array.prototype &&
    value.length > 0 && value.length <= QNX_STEPS.length &&
    Reflect.ownKeys(value).length === value.length + 1, `Invalid ${label} array`);
  for (let i = 0; i < value.length; i++) {
    check(dataField(value, i), `Invalid ${label}[${i}]`);
  }
}

function validateRun(run, reported) {
  record(run, reported ? 'report' : 'raw run', reported ? REPORT : RUN);
  check(run.schema === 1, 'Unsupported evidence schema');
  check(Number.isInteger(run.samples) && run.samples >= 20 && run.samples <= 5000,
    'Invalid samples count');

  const host = run.target === 'host';
  if (host) {
    check(['Linux', 'Darwin'].includes(run.system), 'Expected a Linux or Darwin host system');
    check(typeof run.arch === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(run.arch),
      'Invalid host architecture');
  } else {
    check(['x86_64', 'aarch64le'].includes(run.target), 'Unknown QNX target');
    check(run.system === 'QNX' && run.arch === run.target, 'QNX system or architecture mismatch');
  }

  list(run.results, 'results');
  const seen = new Set();
  const allowed = host ? HOST_STEPS : QNX_STEPS;
  for (const [i, row] of run.results.entries()) {
    record(row, `results[${i}]`, reported ? RESULT : PROBE);
    check(allowed.includes(row.id), `Invalid step for target at results[${i}]`);
    check(!seen.has(row.id), `Duplicate result for ${row.id}`);
    seen.add(row.id);
    check(row.status === 'pass' || row.status === 'fail', `Invalid status for ${row.id}`);
    const { p50_ns, p99_ns, max_ns } = row;
    check([p50_ns, p99_ns, max_ns].every(Number.isSafeInteger) &&
      0 <= p50_ns && p50_ns <= p99_ns && p99_ns <= max_ns,
      `Invalid p50, p99 or max timing for ${row.id}`);
  }
}

function validBudget(ns) {
  return Number.isInteger(ns) && ns >= 1 && ns <= 10_000_000_000;
}

// The registry validates display metadata. Every field used to evaluate
// the run is checked here as well so the workflow can run independently.
function recipeBudgets(recipe, run) {
  record(recipe, 'recipe', ['id', 'version', 'steps'],
    ['name', 'author', 'description', 'category', 'samples', 'budgetNs']);
  const samples = Object.hasOwn(recipe, 'samples') ? recipe.samples : 200;
  check(samples === run.samples, 'Recipe samples mismatch');
  list(recipe.steps, 'recipe.steps');
  check(recipe.steps.length === run.results.length &&
    run.results.every(({ id }, i) => recipe.steps[i] === id),
    'Results must match recipe steps in order');
  const budgets = Object.hasOwn(recipe, 'budgetNs') ? recipe.budgetNs : {};
  record(budgets, 'recipe.budgetNs', [], recipe.steps);
  return recipe.steps.map(id => {
    if (!Object.hasOwn(budgets, id)) return null;
    check(validBudget(budgets[id]), `Invalid budgetNs for ${id}`);
    return budgets[id];
  });
}

function summarize(run, recipeId, version, digest, createdAt, budgets) {
  check(typeof recipeId === 'string' && recipeId.length <= 64 &&
    /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(recipeId), 'Invalid recipeId');
  check(typeof version === 'string' && version.length <= 50 &&
    /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version) &&
    version.split('.').every(part => Number.isSafeInteger(Number(part))), 'Invalid recipe version');
  check(typeof digest === 'string' && /^[a-f0-9]{64}$/.test(digest), 'Invalid bundle digest');
  check(typeof createdAt === 'string' && createdAt.length === 24 &&
    Number.isFinite(Date.parse(createdAt)) && new Date(createdAt).toISOString() === createdAt,
    'Invalid createdAt timestamp');

  const results = run.results.map(({ id, status, p50_ns, p99_ns, max_ns }, i) => {
    const budgetNs = budgets[i];
    check(budgetNs === null || validBudget(budgetNs), `Invalid budgetNs for ${id}`);
    const withinBudget = budgetNs === null || p99_ns <= budgetNs;
    const passed = status === 'pass' && withinBudget;
    return { id, status, p50_ns, p99_ns, max_ns, budgetNs, withinBudget, passed };
  });
  const { schema, target, system, arch, samples } = run;
  return {
    schema, target, system, arch, samples, recipeId, version, digest, createdAt,
    passed: results.every(row => row.passed), results,
  };
}

export function createReport(raw, recipe, digest) {
  validateRun(raw, false);
  const budgets = recipeBudgets(recipe, raw);
  return summarize(raw, recipe.id, recipe.version, digest, new Date().toISOString(), budgets);
}

function inspect(report) {
  validateRun(report, true);
  const { recipeId, version, digest, createdAt } = report;
  const expected = summarize(report, recipeId, version, digest, createdAt,
    report.results.map(row => row.budgetNs));
  for (const [i, row] of expected.results.entries()) {
    check(row.withinBudget === report.results[i].withinBudget &&
      row.passed === report.results[i].passed, `Incorrect verdict for ${row.id}`);
  }
  check(expected.passed === report.passed, 'Incorrect overall report verdict');
  return expected;
}

/** Check against an independently chosen recipe, target and compiled bundle digest. */
export function verifyReport(report, recipe, target, digest) {
  const checked = inspect(report);
  const budgets = recipeBudgets(recipe, checked);
  check(checked.recipeId === recipe.id, 'Recipe ID mismatch');
  check(checked.version === recipe.version, 'Recipe version mismatch');
  check(checked.target === target, 'Report target mismatch');
  check(checked.digest === digest, 'Bundle digest mismatch');
  for (const [i, row] of checked.results.entries()) {
    check(row.budgetNs === budgets[i], `Recipe budget mismatch for ${row.id}`);
  }
  return checked;
}

/** Compare internally consistent reports in baseline order. Verify each against
 *  its own bundle first when the source of a report is untrusted. */
export function compareReports(before, after) {
  const baseline = inspect(before);
  const candidate = inspect(after);
  for (const key of ['recipeId', 'target', 'system', 'arch', 'samples']) {
    check(baseline[key] === candidate[key], `Cannot compare different ${key} values`);
  }
  const next = new Map(candidate.results.map(row => [row.id, row.p99_ns]));
  check(next.size === baseline.results.length && baseline.results.every(row => next.has(row.id)),
    'Cannot compare different step sets');
  return baseline.results.map(({ id, p99_ns: beforeNs }) => {
    const afterNs = next.get(id);
    const deltaNs = afterNs - beforeNs;
    return { id, beforeNs, afterNs, deltaNs, regressed: deltaNs > 0 };
  });
}

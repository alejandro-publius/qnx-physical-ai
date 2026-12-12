// Interpret ordered evidence, without assuming every later revision also fails.
// Git history is read separately, and only by the CLI. This module runs offline.
import { evaluate, requireRecord, validateCase } from './model.mjs';

function label(value, max, name) {
  if (
    typeof value !== 'string' ||
    value.length > max ||
    !value.trim() ||
    /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(value)
  ) {
    throw new Error('Invalid ' + name + '.');
  }
  return value;
}

export function analyzeStudy(input) {
  requireRecord(input, ['scenario', 'path', 'commits'], 'revision study');
  const scenario = validateCase(input.scenario);
  const path = label(input.path, 1024, 'observation path');
  if (!Array.isArray(input.commits) || input.commits.length < 2 || input.commits.length > 64)
    throw new Error('Select a history of 2 to 64 revisions.');
  const ids = new Set();
  const counts = { pass: 0, fail: 0, unknown: 0 };
  const expected = evaluate(
    scenario,
    scenario.events.map(() => 0),
  ).expected;
  const commits = Array.from(input.commits, (item, index) => {
    const unknown = item?.actual === null;
    const keys = ['id', 'subject', 'actual'];
    if (unknown) keys.push('reason');
    requireRecord(item, keys, 'entry at revision ' + (index + 1));
    const { id, subject, actual } = item;
    if (
      typeof id !== 'string' ||
      !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(id) ||
      (index && id.length !== input.commits[0].id.length) ||
      ids.has(id)
    )
      throw new Error('Each revision needs a unique full Git ID of the same format.');
    ids.add(id);
    label(subject, 512, 'commit title');
    if (unknown) {
      ++counts.unknown;
      return {
        id,
        subject,
        actual: null,
        reason: label(item.reason, 512, 'reason'),
        firstMismatch: null,
        status: 'unknown',
      };
    }
    const result = evaluate(scenario, actual);
    const status = result.passed ? 'pass' : 'fail';
    ++counts[status];
    return { id, subject, actual: result.actual, firstMismatch: result.firstMismatch, status };
  });
  if (commits[0].status !== 'pass') throw new Error('The baseline needs a passing recording.');
  let last = 0,
    firstFailure = null,
    lastPassBeforeFailure = null;
  const transitions = [];
  for (let i = 1; i < commits.length; i++) {
    const status = commits[i].status;
    if (status === 'unknown') continue;
    if (status !== commits[last].status) {
      transitions.push({
        from: last,
        to: i,
        type: status === 'fail' ? 'regression' : 'recovery',
        exact: i === last + 1,
      });
    }
    if (status === 'fail' && firstFailure === null) {
      firstFailure = i;
      lastPassBeforeFailure = last;
    }
    last = i;
  }
  // A pass after an unobserved gap cannot rule out a transient earlier regression.
  const exact =
    firstFailure !== null && commits.slice(0, firstFailure).every((c) => c.status === 'pass');
  return {
    scenario,
    path,
    commits,
    expected,
    firstFailure,
    lastPassBeforeFailure,
    exact,
    transitions,
    counts,
  };
}

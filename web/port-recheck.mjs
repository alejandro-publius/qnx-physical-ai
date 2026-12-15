import {runs} from './port-decision.mjs';

// A missing result leaves a pass unconfirmed. Only an explicit PASS on
// the same identity can restore it, even if a replacement test passes.
function outcome(left, right, rerun) {
  if (right === 'PASS') {
    if (rerun === 'PASS') return {state:'kept', change:left === 'PASS' ? 'Pass kept' : 'New pass kept'};
    return {state:'new-loss', change:rerun ? 'New loss' : 'Pass unconfirmed'};
  }
  if (left === 'PASS') {
    if (rerun === 'PASS') return {state:'restored', change:'Pass restored'};
    return {state:'unresolved', change:'Pass not restored'};
  }
  const change = !left && !right ? 'Added' : !rerun ? 'Missing'
    : rerun === 'PASS' ? 'First pass' : 'Still no pass';
  return {state:'other', change};
}

export function recheck(before, candidate, rerun) {
  // Reuse the two-report validation and keep tests omitted by the candidate.
  const boundaries = new Map();
  const initial = runs(before, candidate, boundaries);
  const latest = runs(candidate, rerun, boundaries);
  const prior = new Map(initial.rows.map(row => [row.name, row]));
  const current = new Map(latest.rows.map(row => [row.name, row.right]));
  const names = new Set([...prior.keys(), ...current.keys()]);
  const rows = Array.from(names, name => {
    const {left = null, right = null} = prior.get(name) ?? {};
    const result = current.get(name) ?? null;
    return {name, left, right, rerun:result, ...outcome(left, right, result)};
  });

  const count = state => rows.filter(row => row.state === state).length;
  const restored = count('restored'), unresolved = count('unresolved'), newLosses = count('new-loss');
  const retained = count('kept') + restored;
  const required = retained + unresolved + newLosses;
  const missing = rows.length - latest.after, added = rows.length - initial.rows.length;
  // Require a pass for every name seen in any report before calling the suite green.
  const allPass = latest.afterPass === rows.length;
  const verdict = allPass ? 'All named tests pass'
    : !required ? 'No earlier passes to check'
    : retained < required ? retained + ' of ' + required + ' earlier passes confirmed'
    : missing ? 'Earlier passes held, but results are missing'
    : 'Earlier passes held, but other tests did not pass';
  const {beforePass, afterPass, after} = initial;
  return {rows, verdict, before:initial.before, beforePass, after, afterPass,
    rerun:latest.after, rerunPass:latest.afterPass, required, retained, restored,
    unresolved, newLosses, missing, added, allPass};
}

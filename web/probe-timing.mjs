import {probeOrder, recipeForProbes} from './match.mjs';
import {boots} from './probe-records.mjs';

// Trial limits for the controls, not recommended deadlines. Values are in ns.
export const examples = {clock:500, mutex:500, pipe:200000, shm:500, ipc:100000, pulse:10000};

export function microseconds(value) {
  const match = /^([0-9]{1,8})(?:\.([0-9]{1,3}))?$/.exec(value);
  if (!match) throw Error('Use a positive number with up to three decimal places.');
  const n = Number(match[1]) * 1000 + Number((match[2] || '').padEnd(3,'0'));
  if (n < 1 || n > 10_000_000_000) throw Error('Choose a limit from 0.001 to 10,000,000 µs.');
  return n;
}

export function comparison(steps, probe, budgetNs, captures = boots) {
  if (!Array.isArray(steps) || steps.length > probeOrder.length ||
      !steps.includes(probe) || !Number.isSafeInteger(budgetNs) || budgetNs < 1 || budgetNs > 10_000_000_000)
    throw Error('Invalid probe or limit.');
  const mask = probeOrder.reduce((m, id, i) => steps.includes(id) ? m | 1 << i : m, 0);
  const expected = probeOrder.filter(id => steps.includes(id));
  if (expected.length !== steps.length || expected.some((id,i)=>steps[i] !== id))
    throw Error('Use the recorded probe order.');
  const index = 3 + 3 * steps.indexOf(probe);
  const guests = captures.map(({cpu, receipt, run, rows}) => {
    const measurements = rows.filter(row => row[0] === mask).map(row => {
      const [p50, p99, max] = row.slice(index,index+3);
      return {line:row[1], pid:row[2], p50, p99, max, met:p99 <= budgetNs};
    });
    if (measurements.length !== 5) throw Error('Incomplete recording.');
    return {cpu, receipt, run, measurements};
  });
  return {schema:'qnx-hub/probe-timing/1', system:'QNX 8.0.0', arch:'x86_64', target:'QEMU',
    samples:500, unit:'ns', steps:expected, probe, budgetNs, guests};
}

function sameData(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b))
    return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length &&
    keys.every(k => Object.hasOwn(b,k) && sameData(a[k], b[k]));
}

export function checkComparison(saved, captures = boots) {
  const review = comparison(saved?.steps, saved?.probe, saved?.budgetNs, captures);
  if (!sameData(review, saved)) throw Error('This comparison differs from the two QNX recordings.');
  return review;
}

export function withLimit(review) {
  const {steps, probe, budgetNs} = checkComparison(review);
  const recipe = recipeForProbes(steps);
  recipe.budgetNs[probe] = budgetNs;
  return recipe;
}

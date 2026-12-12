import { isDeepStrictEqual } from 'node:util';
import { validateStudy } from '../web/studio-light.mjs';

const postOpen = new Set(['write', 'read', 'later', 'alloc-write', 'alloc-read']);
const missed = study => study.runs.filter(run => postOpen.has(run.case) && !run.cleanups).length;

export function checkChange(before, after) {
  validateStudy(before);
  // The five acquired-bus failures should each gain exactly one cleanup call.
  // An unsuccessful open cannot be followed by cleanup in this implementation.
  const expected = structuredClone(before);
  for (const run of expected.runs) {
    if (postOpen.has(run.case)) run.cleanups = 1;
  }
  if (!isDeepStrictEqual(after, expected))
    throw Error('Expected only the five post-open BH1750 failures to gain one cleanup call each.');
  return {
    cases: postOpen.size,
    before: missed(before),
    after: missed(after),
    controls: after.runs.length - postOpen.size,
    metric: 'Post-open failures without cleanup',
    title: 'Close the bus after a failed transfer',
    detail: 'Allocation and transfer failures now call cleanup once. An open failure skips it. Messages and return codes stay the same.',
    limit: 'The test counts cleanup calls. It cannot verify a physical close or detect swapped bytes.',
  };
}

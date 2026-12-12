import { isDeepStrictEqual } from 'node:util';
import { validateStudy } from '../web/studio-climate.mjs';

// Only the sample's unguarded return value may change on each damaged input.
export function checkChange(before, after) {
  const { cases, observed } = validateStudy(before);
  const expected = {
    ...before,
    flips: before.flips.map(run => ({ ...run, sample: null })),
  };
  if (!isDeepStrictEqual(after, expected))
    throw Error('Expected the SHT3x change to reject all 48 single-bit faults and preserve all other observations.');
  return {
    cases,
    before: observed,
    after: after.flips.filter(run => run.sample !== null).length,
    controls: after.controls.length,
    metric: 'Damaged frames accepted',
    title: 'Check both sensor words',
    detail: 'The sample checks each checksum before conversion. A mismatch discards both readings.',
    limit: 'A wrong temperature with a matching checksum still passes.',
  };
}

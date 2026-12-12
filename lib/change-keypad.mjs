import { isDeepStrictEqual } from 'node:util';
import { validateStudy } from '../web/studio-keypad.mjs';

export function checkChange(before, after) {
  const baseline = validateStudy(before);
  const expected = structuredClone(before);
  // The failed poll must still be present. A retry sees the contact low
  // three more times and finally high. Both scan end times, return values
  // and the second scan's reads must match the clean run for the same key.
  for (const run of expected.runs) {
    if (run.refuseAt !== 2) continue;
    const [cell] = run.cells;
    const clean = before.runs.find(other =>
      other.cells[0] === cell && other.cells[1] === -1 && other.refuseAt === 0);
    const id = cell.toString(16);
    const trace = run.scans[0].trace + (id + 'L').repeat(3) + id + 'H';
    run.scans = [{ ...clean.scans[0], trace }, clean.scans[1]];
  }
  if (!isDeepStrictEqual(after, expected))
    throw Error('The keypad change must restore all 16 release waits and leave other trials unchanged.');
  const trials = after.runs.filter(run => run.refuseAt === 2);
  return {
    cases: trials.length,
    before: baseline.observed,
    after: trials.filter(run => run.scans[1].key).length,
    controls: after.runs.length - trials.length,
    metric: 'Keys repeated after a release read failed',
    title: 'Retry a failed release read once',
    detail: 'With one retry, the scanner waits for release. A 245 ms press of 5 now returns 5 once at 320 ms.',
    limit: 'A second release error drops the entry. Failed initial reads still lose presses, and a stuck key can still block the scan.',
  };
}

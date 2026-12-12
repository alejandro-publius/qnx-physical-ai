import { isDeepStrictEqual } from 'node:util';
import { validateStudy } from '../web/studio-matrix.mjs';

const chaseFailure = run => run.fault >= 15;
const missed = study => study.runs.filter(run => chaseFailure(run) && run.exit === 0).length;

export function checkChange(before, after) {
  validateStudy(before);
  // Preserve the prefix through the refused write, including its row mask.
  // Cleanup must still occur. No further writes or waits are permitted.
  const runs = before.runs.map(run => {
    if (!chaseFailure(run)) return run;
    const writes = run.writes.slice(0, run.fault);
    return { ...run, writes, elapsedMs: writes.at(-1).ms, exit: 1 };
  });
  if (!isDeepStrictEqual(after, { runs }))
    throw Error('Expected MAX7219 to stop at each failed chase write, clean up once and return 1, with unchanged controls.');
  const cases = runs.filter(chaseFailure).length;
  return {
    cases,
    before: missed(before),
    after: missed(after),
    controls: runs.length - cases,
    metric: 'Failed chase writes with exit 0',
    title: 'Report a failed LED update',
    detail: 'The chase stops at the first rejected write, calls SPI cleanup once and returns 1.',
    limit: 'A rejected turn-off still leaves eight simulated LEDs lit. The sample does not retry.',
  };
}

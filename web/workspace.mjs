import { createReplayView } from './replay.mjs';
import { mountBench } from './bench.mjs';
import { mountCasebook } from './casebook.mjs';
import { mountCompare } from './compare.mjs';
import { validateCase } from '../replay/model.mjs';

export const tools = {
  compare: ['branch', 'Compare'],
  replay: ['activity', 'Replay'],
  devices: ['chip', 'Devices'],
  cases: ['stack', 'Casebook'],
};

// Keep handoffs local. A study may contain sensitive revisions and titles.
// Only the ordered input events follow the user into a live replay.
export function createWorkspace(options) {
  const { main, go, fail, recordings } = options;
  let pending, cleanup;
  const saveCase = (input) => {
    pending = validateCase(input);
    go('cases');
  };
  const replay = createReplayView({ ...options, saveCase });
  const openReplay = (input) => {
    replay.pick(validateCase(input));
    go('replay');
  };
  function stop() {
    replay.stop();
    if (typeof cleanup === 'function') cleanup();
    cleanup = null;
  }
  function show(page) {
    switch (page) {
      case 'replay':
        replay.open().catch(fail);
        break;
      case 'devices':
        cleanup = mountBench({
          main,
          recording: recordings?.displayLab,
          campaign: recordings?.campaign,
        });
        break;
      case 'cases':
        mountCasebook({ main, openReplay, pending }).catch(fail);
        pending = undefined;
        break;
      case 'compare':
        mountCompare({ main, openReplay, demo: recordings?.study }).catch(fail);
        break;
    }
  }
  return { show, stop, replay };
}

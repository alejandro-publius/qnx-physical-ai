import { createReplayView } from './replay.mjs';
import { mountBench } from './bench.mjs';
import { mountCasebook } from './casebook.mjs';
import { mountCompare } from './compare.mjs';
import { mountPlayground } from './playground.mjs';
import { mountTwin } from './twin.mjs';
import { mountAudit } from './audit-ui.mjs';
import { mountExchange } from './exchange.mjs';
import { mountHome } from './home.mjs';
import { validateCase } from '../replay/model.mjs';
import { validateRecipe } from './recipe.mjs';

export const tools = {
  home: ['grid', 'Overview'],
  audit: ['match', 'Compatibility'],
  compare: ['branch', 'Compare'],
  replay: ['activity', 'Replay'],
  playground: ['pulse', 'Playground'],
  devices: ['chip', 'Displays'],
  twin: ['ipc', 'Conveyor'],
  cases: ['stack', 'Casebook'],
  exchange: ['fileup', 'Exchange'],
};

// A handoff is valid only on the very next matching navigation. Keep source,
// titles, event data and local paths out of both the URL and browser history.
export function createWorkspace(options) {
  const { main, go, fail, recordings } = options;
  const offline = Boolean(recordings);
  let pending,
    cleanup,
    generation = 0;
  function send(page, data) {
    pending = { page, data: structuredClone(data) };
    go(page);
  }
  const saveCase = (input) => send('cases', { pending: validateCase(input) });
  const replay = createReplayView({ ...options, saveCase });
  const openReplay = (input) => send('replay', validateCase(input));
  const openBuilder = (input) => options.openBuilder(validateRecipe(input));
  function openItem(kind, input) {
    switch (kind) {
      case 'recipe':
        return openBuilder(input);
      case 'replay':
        return openReplay(input);
      case 'cases':
        return send('cases', { incoming: input });
      case 'bench':
        return send('devices', input);
      case 'twin':
        return send('twin', input);
      case 'scheduler':
        return send('playground', input);
      default:
        throw Error('This item has no editor.');
    }
  }
  function stop() {
    generation++;
    replay.stop();
    if (typeof cleanup === 'function') cleanup();
    cleanup = null;
  }
  async function openExchange(epoch) {
    let packs = recordings?.packs;
    if (!packs) {
      try {
        packs = await options.request('packs');
      } catch (error) {
        if (epoch !== generation) return;
        fail(error);
        packs = [];
      }
    }
    if (epoch === generation)
      await mountExchange({ main, openItem, offline, recipes: options.recipes(), packs });
  }
  function show(page) {
    const scenario = pending?.page === page ? pending.data : undefined;
    pending = undefined;
    switch (page) {
      case 'home':
        cleanup = mountHome({ main, openItem, offline });
        break;
      case 'audit':
        cleanup = mountAudit({ main, offline, openBuilder });
        break;
      case 'playground':
        cleanup = mountPlayground({ main, scenario, study: recordings?.scheduler });
        break;
      case 'twin':
        cleanup = mountTwin({ main, scenario, study: recordings?.sorter });
        break;
      case 'exchange':
        openExchange(generation).catch(fail);
        break;
      case 'replay':
        if (scenario) replay.pick(scenario);
        replay.open().catch(fail);
        break;
      case 'devices':
        cleanup = mountBench({
          main,
          scenario,
          recording: recordings?.displayLab,
          campaign: recordings?.campaign,
        });
        break;
      case 'cases':
        mountCasebook({ main, openReplay, ...scenario }).catch(fail);
        break;
      case 'compare':
        mountCompare({ main, openReplay, demo: recordings?.study }).catch(fail);
        break;
    }
  }
  return { show, stop, replay };
}

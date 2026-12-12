import { mountForks } from './forks.mjs';
import { mountStudio } from './studio.mjs';
import { deviceIds, studioReference } from './studio-sources.mjs';
import { validateDeviceCase, deviceCase } from './studio-case.mjs';
import { createReplayView } from './replay.mjs';
import { mountBench } from './bench.mjs';
import { mountCasebook } from './casebook.mjs';
import { mountCompare } from './compare.mjs';
import { mountPlayground } from './playground.mjs';
import { mountTwin } from './twin.mjs';
import { mountAudit } from './audit-ui.mjs';
import { mountExchange } from './exchange.mjs';
import { mountBuild } from './build-view.mjs';
import { mountTraces } from './trace-view.mjs';
import { mountResults } from './results-view.mjs';
import { mountReview, projectInputs } from './review.mjs';
import { mountHome } from './home.mjs';
import { validateCase } from '../replay/model.mjs';
import { validateRecipe } from './recipe.mjs';

export const tools = {
  home: ['grid', 'Overview'],
  forks: ['branch', 'Change requests'],
  studio: ['chip', 'Hardware lab'],
  review: ['repo', 'Project review'],
  build: ['builder', 'Build logs'],
  traces: ['activity', 'Traces'],
  results: ['history', 'Test results'],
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
      case 'device':
        return send('studio', validateDeviceCase(input));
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
  async function openExchange(epoch, incoming) {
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
      await mountExchange({
        main,
        openItem,
        offline,
        recipes: options.recipes(),
        packs,
        incoming,
        fork: (base, head) => send('forks', { base, head }),
      });
  }
  let project;
  const cache = new Map();
  async function load(name, file) {
    if (recordings) return recordings[name];
    if (cache.has(name)) return cache.get(name);
    const response = await fetch('/' + file + '.json');
    if (!response.ok) throw Error('Unable to read ' + file + '.');
    const data = await response.json();
    cache.set(name, data);
    return data;
  }
  async function openStudy(page, scenario, epoch) {
    if (page === 'studio' || page === 'forks') {
      const entries = await Promise.all(
        deviceIds.map(async (id) => [id, await load('studio-' + id, 'studio-' + id)]),
      );
      if (page === 'forks') {
        const [packs, study, sensitivity] = await Promise.all([
          recordings?.packs ?? options.request('packs'),
          load('forkStudy', 'fork-study'),
          load('sensitivity', 'fork-sensitivity'),
        ]);
        if (epoch !== generation) return;
        const dispose = await mountForks({
          main,
          scenario,
          packs,
          study,
          sensitivity,
          offline,
          openItem,
          request: options.request,
          jsonFile: options.jsonFile,
          download: options.download,
          reference: studioReference(Object.fromEntries(entries)),
          openPack: (pack) => send('exchange', pack),
        });
        if (epoch === generation) cleanup = dispose;
        else dispose?.();
        return;
      }
      const changes = await load('changes', 'studio-changes');
      if (epoch === generation)
        cleanup = mountStudio({
          main,
          scenario,
          changes,
          reference: studioReference(Object.fromEntries(entries)),
          jsonFile: options.jsonFile,
          download: options.download,
          toPack: (input) => send('exchange', validateDeviceCase(input)),
        });
      return;
    }
    const [data, bus, traces, results] = await Promise.all([
      ['review', 'audit'].includes(page) && load('project', 'project-study'),
      page === 'review' && load('bus', 'i2c-study'),
      page === 'traces' && load('traces', 'trace-study'),
      ['results', 'review'].includes(page) && load('results', 'results-data'),
    ]);
    if (epoch !== generation) return;
    if (page === 'audit') {
      project ??= projectInputs(data);
      cleanup = mountAudit({
        main,
        offline,
        openBuilder,
        openDevice: (id) => send('studio', deviceCase(id)),
        project,
        useProject: scenario?.useProject,
      });
    } else if (page === 'review') {
      mountReview({
        main,
        project: data,
        bus,
        example: !recordings?.custom,
        jsonFile: options.jsonFile,
        openBuilder,
        openAudit: () => send('audit', { useProject: true }),
        openTraces: () => send('traces', { useProject: true }),
        pins: results.pins,
      });
    } else if (page === 'traces') {
      cleanup = mountTraces({
        main,
        openReplay,
        study: traces,
        pair: recordings?.project?.pair,
        useProject: scenario?.useProject,
      });
    } else if (page === 'results') {
      await mountResults({ main, ...results });
    }
  }
  function show(page) {
    const scenario = pending?.page === page ? pending.data : undefined;
    pending = undefined;
    switch (page) {
      case 'home':
        cleanup = mountHome({ main, openItem, offline });
        break;
      case 'build':
        cleanup = mountBuild({ main, openAudit: () => go('audit') });
        break;
      case 'forks':
      case 'studio':
      case 'review':
      case 'audit':
      case 'traces':
      case 'results': {
        const epoch = generation;
        main.textContent = 'Loading…';
        openStudy(page, scenario, epoch).catch((error) => {
          if (epoch !== generation) return;
          main.textContent = 'Unable to open this view. Reload the page to try again.';
          fail(error);
        });
        break;
      }
      case 'playground':
        cleanup = mountPlayground({ main, scenario, study: recordings?.scheduler });
        break;
      case 'twin':
        cleanup = mountTwin({ main, scenario, study: recordings?.sorter });
        break;
      case 'exchange':
        openExchange(generation, scenario).catch(fail);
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

#!/usr/bin/env node
import { exchange } from './lib/changes.mjs';
import { campaign } from './lib/campaign.mjs';
import { basename, resolve } from 'node:path';
import { writeFileSync } from 'node:fs';
import { createHub, readSmall, environment } from './lib/hub.mjs';
import { hubServer } from './lib/server.mjs';
import { validateRecipe, STEPS } from './lib/registry.mjs';
import { compileBundle, installBundle } from './lib/engine.mjs';
import { zip } from './lib/archive.mjs';
import { matchSources, composeMatch } from './web/match.mjs';

const usage = `QNX Hub • workflow registry for QNX 8.0
  node hub.mjs serve [port]                    Start the loopback-only UI
  node hub.mjs list                            List latest recipes
  node hub.mjs show <id[@version]>             Show the canonical recipe
  node hub.mjs match <file.c> [more files]     Recommend checks from local code
  node hub.mjs suggest <file.c> [more files]   Emit a custom JSON recipe for all detected families
  node hub.mjs doctor                          Inspect local prerequisites
  node hub.mjs check                           Check releases, guest evidence and changes
  node hub.mjs propose-repair <patch> <new.json> [qnx.json]
                                               Prepare a seven-program repair for another checkout
                                               Use --callers or --sensor in place of <patch> for examples
  node hub.mjs inspect-repair <repair.json> [trusted-qnx.json]
                                               Check a repair against the local version
  node hub.mjs accept-repair <repair.json> [trusted-qnx.json]
                                               Append a reviewed repair in this checkout
  node hub.mjs repairs                         List accepted sample repairs
  node hub.mjs inspect-change <change.json>     Verify a proposed change without writing it
  node hub.mjs accept-change <change.json>      Accept a release in this checkout
  node hub.mjs review <review.json>            Add a version-specific review to this checkout
  node hub.mjs publish <recipe.json>           Add an immutable local version
  node hub.mjs run <recipe>                    Measure POSIX steps on this host
  node hub.mjs install <recipe> <target> <dir> Write a workflow without overwriting
  node hub.mjs export <recipe> <target> <zip>  Create a complete portable bundle
  node hub.mjs verify <report> [recipe.json]   Check a report against local sources
  node hub.mjs compare <before> <after>        Compare two registered reports
  node hub.mjs replay-limit <id@version> <probe> <ns>
                                               Try a p99 limit on two recorded QNX boots
  node hub.mjs history                         Print the last 100 run records

Recipe = id, id@version or path ending in .json. Targets = host, x86_64, aarch64le.
Use the installed node .qnxhub/run.mjs command on a prepared runner for native runs.`;

const [command = 'serve', ...args] = process.argv.slice(2);
const [a, b, c] = args;
const output = (x) => console.log(JSON.stringify(x, null, 2));
const hub = createHub();
const load = (file) => JSON.parse(readSmall(file));
const get = (ref) => (ref.endsWith('.json') ? validateRecipe(load(ref)) : hub.recipe(ref));
function expect(min, max = min) {
  if (args.length < min || args.length > max)
    throw new Error('Check the arguments. Run node hub.mjs --help.');
}
async function main() {
  switch (command) {
    case 'serve': {
      expect(0, 1);
      const port = Number(a ?? 4173);
      if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Invalid port.');
      const server = hubServer();
      server.on('error', (e) => {
        console.error('Cannot start QNX Hub. ' + e.message);
        process.exitCode = 1;
      });
      server.listen(port, '127.0.0.1', () =>
        console.log('QNX Hub at http://127.0.0.1:' + server.address().port + '/'),
      );
      return;
    }
    case 'doctor':
      return output(environment());
    case 'list':
      return output(hub.catalog().recipes);
    case 'show':
      expect(1);
      return output(get(a));
    case 'history':
      return output(hub.history());
    case 'inspect-change':
      expect(1);
      return output(await exchange(hub).inspect(load(a)));
    case 'accept-change':
      expect(1);
      return output(await exchange(hub).accept(load(a)));
    case 'propose-repair':
    case 'inspect-repair':
    case 'accept-repair':
    case 'repairs': {
      const {repairStore,repairLibrary,repairLimit}=await import('./lib/repairs.mjs');
      const {propose,proposalFor}=await import('./web/repair-model.mjs');
      const store = repairStore(hub);
      const describe = ({data,digest})=>({
        project:data.project, revision:data.revision, target:data.target, source:data.source,
        parent:data.parent, digest, checkedPrograms:data.observations.length,
        evidence:data.record ? 'QNX rerun' : 'QNX archive',
      });
      if(command==='repairs'){
        expect(0);
        return output((await store.read()).releases.map(describe));
      }
      if(command==='propose-repair'){
        expect(2,3);
        const library=repairLibrary(),{head}=await store.read(library);
        const example=['--callers','--sensor'].includes(a);
        if(example && c)throw Error('The example already selects its evidence.');
        const result=example ? await proposalFor(library,head,a.slice(2)) :
          await propose(library,head,readSmall(a,262144),c ? load(c) : null);
        const text=JSON.stringify(result,null,2)+'\n';
        if(Buffer.byteLength(text)>repairLimit)throw Error('Repair exceeds 512 KiB.');
        writeFileSync(b,text,{flag:'wx',mode:0o600});
        return output({...describe(result),written:b});
      }
      expect(1,2);
      const repair=JSON.parse(readSmall(a,repairLimit));
      const save=command==='accept-repair';
      const verified=await store.inspect(repair,b ? load(b) : null,save);
      return output({...describe(verified),accepted:save});
    }
    case 'check': {
      const head=await hub.sampleHead();
      if(head)console.log(head.count+' local sample repairs verified against pinned inputs and QNX evidence.');
      const audit = await exchange(hub).list();
      const proof = await campaign(hub);
      console.log(proof.entries.length + ' guest reports matched the saved serial logs. ' +
        audit.changes.length + ' accepted changes, ' + audit.pending.length + ' pending.');
      const { versions } = hub.catalog();
      let bundles = 0;
      for (const r of Object.values(versions).flat()) {
        for (const t of ['host', 'x86_64', 'aarch64le']) {
          if (t === 'host' && r.steps.some((id) => STEPS[id].native)) continue;
          const { digest } = await compileBundle(r, t);
          console.log(r.id + '@' + r.version + '  ' + t + '  ' + digest);
          bundles++;
        }
      }
      if (!bundles) throw new Error('No recipes.');
      console.log('Compiled ' + bundles + ' bundles. No target execution.');
      return;
    }
    case 'suggest':
    case 'match': {
      expect(1, 100);
      const files = args.map((file) => ({ path: basename(file), text: readSmall(file, 1048576) }));
      const result = matchSources(files, hub.catalog().recipes);
      return output(command === 'match' ? result : validateRecipe(composeMatch(result)));
    }
    case 'review':
      expect(1);
      return output(hub.review(load(a)));
    case 'publish':
      expect(1);
      return output(hub.publish(load(a)));
    case 'run': {
      expect(1);
      const { report } = await hub.run(get(a));
      output(report);
      if (!report.passed) process.exitCode = 1;
      return;
    }
    case 'install':
    case 'export': {
      expect(3);
      const bundle = await compileBundle(get(a), b);
      if (command === 'install')
        return output({ digest: bundle.digest, installed: await installBundle(bundle, resolve(c)) });
      writeFileSync(c, zip(bundle.files), { flag: 'wx' });
      return output({ digest: bundle.digest, zip: resolve(c) });
    }
    case 'verify': {
      expect(1, 2);
      const { report } = await hub.check(load(a), b ? load(b) : undefined);
      output({ consistent: true, passed: report.passed, target: report.target, digest: report.digest });
      if (!report.passed) process.exitCode = 1;
      return;
    }
    case 'replay-limit': {
      expect(3);
      if (!a.includes('@')) throw Error('Specify the recorded release as id@version.');
      const recipe = hub.recipe(a);
      if (!recipe.steps.includes(b)) throw Error('Choose a probe from this release.');
      const limitNs = Number(c);
      if (!/^[1-9]\d{0,10}$/.test(c) || limitNs > 10000000000)
        throw Error('Use a whole number from 1 to 10000000000 nanoseconds.');
      // campaign() checks the serial output and the release bundle before use.
      // The proposed limit is applied only to this probe. Never rewrite the reports.
      const pair = (await campaign(hub)).entries.filter(({report}) =>
        report.recipeId === recipe.id && report.version === recipe.version && report.target === 'x86_64');
      if (pair.length !== 2 || pair[0].capture === pair[1].capture ||
          pair[0].report.digest !== pair[1].report.digest)
        throw Error('This release needs two matching QEMU recordings.');
      const [before,after] = pair.map(({report}) => ({recipe,report}));
      const row = (await hub.compare(before,after)).find(item => item.id === b);
      const boots = pair.map(({boot,capture,report},i) => {
        const p99Ns = i ? row.afterNs : row.beforeNs;
        return { boot, capture, recordedAt: report.createdAt, p99Ns, wouldMeetLimit: p99Ns <= limitNs };
      });
      const met = boots.filter(x => x.wouldMeetLimit).length;
      output({ mode:'recorded-p99', release:a, target:'QNX 8 x86_64 QEMU', probe:b, samplesPerBoot:recipe.samples,
        releaseLimitNs:recipe.budgetNs[b] ?? null, trialLimitNs:limitNs, met, total:boots.length,
        bundle:before.report.digest, boots, newExecution:false });
      if (met !== boots.length) process.exitCode = 1;
      return;
    }
    case 'compare':
      expect(2);
      return output(await hub.compare({ report: load(a) }, { report: load(b) }));
    case 'help':
    case '--help':
    case '-h':
      return console.log(usage);
    default:
      throw new Error(usage);
  }
}
main().catch((e) => {
  console.error('QNX Hub — ' + e.message);
  process.exitCode = 2;
});

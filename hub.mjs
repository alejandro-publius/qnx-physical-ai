#!/usr/bin/env node
import { basename, resolve } from 'node:path';
import { writeFileSync } from 'node:fs';
import { createHub, readSmall, environment } from './lib/hub.mjs';
import { hubServer } from './lib/server.mjs';
import { validateRecipe, STEPS } from './lib/registry.mjs';
import { compileBundle, installBundle } from './lib/engine.mjs';
import { zip } from './lib/archive.mjs';
import { matchSources, composeMatch, inspectCompatibility } from './web/match.mjs';
import { replayBundle } from './lib/replay-export.mjs';
import { readStudy } from './lib/revision-study.mjs';
import { analyzeStudy } from './replay/study.mjs';
import { validateCase, observations } from './replay/model.mjs';
import { reduceCase } from './replay/reduce.mjs';
import { report as benchReport } from './lab/bench.mjs';

const usage = `QNX Hub • workflow registry for QNX 8.0
  node hub.mjs serve [port]                    Start the loopback-only UI
  node hub.mjs list                            List latest recipes
  node hub.mjs show <id[@version]>             Show the canonical recipe
  node hub.mjs match <file.c> [more files]     Recommend checks from local code
  node hub.mjs audit <dir> [before] [--json]   Review a local source tree or compare two revisions
  node scripts/audit-git.mjs <repo> <old> <new> Compare two committed source trees by full ID
  node scripts/studio.mjs --help               Rebuild four hardware examples and check a target
  node scripts/proposal.mjs --help             Compare, run or merge change requests
  node scripts/review-packs.mjs --help         Review project packs at two Git commits
  node scripts/demo.mjs --help                 Package two revisions as an offline project review
  node scripts/build-log.mjs after.log [before.log]  Compare compiler output
  node scripts/traces.mjs --help               Compare recorded display observations
  node scripts/field-kit.mjs <target> <zip>    Prepare a disconnected build and verification kit
  node scripts/run-pack.mjs <pack.json>        Reproduce an Exchange pack on the host
  node scripts/target-check.mjs run <dir>      Capture evidence in a new directory on this host
  node hub.mjs inspect <file.c> [more files]   Flag platform-specific lines for review
  node hub.mjs fork <case.json> <app> <zip>    Export a replay for scoreboard or platform
  node hub.mjs snapshot <case> <values>        Pair a case and a JSON array for Git history
  node hub.mjs study <repo> <from> <to> <path> Read committed snapshots, oldest to newest
  node hub.mjs diagnose <study.json>           Identify regressions, recoveries and gaps
  node hub.mjs reduce <case.json>              Minimize the reconnect case into runnable JSON
  node hub.mjs bench <device-case.json>        Simulate one segment fault and alternatives
  node replay/cli.mjs --help                   Run and verify portable regression tests
  node hub.mjs suggest <file.c> [more files]   Emit a custom JSON recipe for all detected families
  node hub.mjs doctor                          Inspect local prerequisites
  node hub.mjs check                           Validate and compile every recipe
  node hub.mjs review <review.json>            Add a version-specific review to this checkout
  node hub.mjs publish <recipe.json>           Add an immutable local version
  node hub.mjs run <recipe>                    Measure POSIX steps on this host
  node hub.mjs install <recipe> <target> <dir> Write a workflow without overwriting
  node hub.mjs export <recipe> <target> <zip>  Create a complete portable bundle
  node hub.mjs verify <report> [recipe.json]   Check a report against local sources
  node hub.mjs compare <before> <after>        Compare two registered reports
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
    case 'snapshot': {
      expect(2);
      const scenario = validateCase(load(a));
      return output({ scenario, actual: observations(load(b), scenario.events.length) });
    }
    case 'study': {
      expect(4);
      const raw = await readStudy({ repo: a, good: b, bad: c, path: args[3] });
      analyzeStudy(raw);
      return output(raw);
    }
    case 'diagnose': {
      expect(1);
      const study = analyzeStudy(JSON.parse(readSmall(a, 256 * 1024)));
      output(study);
      process.exitCode = study.counts.fail ? 1 : study.counts.unknown ? 2 : 0;
      return;
    }
    case 'reduce': {
      expect(1);
      const { scenario, kept, explanation } = reduceCase(load(a));
      console.error(explanation, 'Retained events', kept.join(', '));
      return output(scenario);
    }
    case 'bench':
      expect(1);
      return output(benchReport(load(a)));
    case 'check': {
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
    case 'fork': {
      expect(3);
      const bundle = replayBundle(load(a), b);
      writeFileSync(c, zip(bundle.files), { flag: 'wx' });
      return output({ digest: bundle.digest, zip: resolve(c) });
    }
    case 'audit':
      return (await import('./scripts/audit.mjs')).runAudit(args);
    case 'inspect':
    case 'suggest':
    case 'match': {
      expect(1, 100);
      const files = args.map((file) => ({ path: basename(file), text: readSmall(file, 1048576) }));
      if (command === 'inspect') return output(inspectCompatibility(files));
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
      output({
        consistent: true,
        passed: report.passed,
        target: report.target,
        digest: report.digest,
      });
      if (!report.passed) process.exitCode = 1;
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

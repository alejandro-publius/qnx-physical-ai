// Bind the archived reports to both the current bundle and the original serial output.
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual as same } from 'node:util';
import { recordings } from '../runtime/replay/record.mjs';
import { study } from '../web/release/model.mjs';

const read = file => JSON.parse(readFileSync(new URL('../runtime/replay/' + file, import.meta.url)));
export async function campaign(hub, reports = read('workflows.json')) {
  const source = read('boots.json');
  const boots = recordings(source);
  if (reports.length !== boots.length) throw Error('Missing guest campaign.');
  // A checkout can contain only the workflows a team uses. Check every serial
  // record but attach a report only when the exact release is present.
  const releases = new Map(Object.values(hub.catalog().versions).flat().map(r => [r.id + '@' + r.version, r]));
  const entries = [];
  for (const [index, boot] of boots.entries()) {
    const { serial, launch, capture } = source[index];
    const lines = serial.replaceAll('\r', '').split('\n');
    const prefix = 'HUB8-' + JSON.parse(capture).nonce + '-';
    const commands = launch.split('\n');
    const ids = new Set();
    for (const report of reports[index]) {
      const {recipeId, version} = report;
      const marker = prefix + recipeId;
      const at = lines.indexOf(marker);
      const command = commands.indexOf('echo ' + marker);
      if (at < 0 || lines.lastIndexOf(marker) !== at || ids.has(recipeId) || command < 0 ||
          commands[command + 1] !== `/system/bin/hub-probes x86_64 ${report.results.map(r=>r.id).join(',')} ${report.samples} || exit 1` ||
          report.createdAt !== boot.at || report.target !== 'x86_64') {
        throw Error('Guest command or release differs for ' + recipeId);
      }
      const { schema, target, system, arch, samples } = report;
      const results = report.results.map(({id, status, p50_ns, p99_ns, max_ns}) =>
        ({id, status, p50_ns, p99_ns, max_ns}));
      if (!same(JSON.parse(lines[at + 1]), {schema, target, system, arch, samples, results}))
        throw Error('Serial measurements differ for ' + recipeId);
      ids.add(recipeId);
      const recipe = releases.get(recipeId + '@' + version);
      if (!recipe) continue;
      await hub.check(report, recipe);
      entries.push({ boot: index + 1, capture: boot.digest, report });
    }
    if (ids.size !== commands.filter(s => s.startsWith('/system/bin/hub-probes ')).length)
      throw Error('Incomplete guest campaign.');
  }
  const { sets, failing, masked } = study(boots[0].events);
  return { entries, replay: { total: sets.length, failing, masked } };
}

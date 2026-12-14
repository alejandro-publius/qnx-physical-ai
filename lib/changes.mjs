import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual as same } from 'node:util';
import { join, dirname } from 'node:path';
import { mkdirSync, lstatSync, readdirSync, writeFileSync, linkSync, unlinkSync } from 'node:fs';
import { validateRecipe } from './registry.mjs';
import { readSmall } from './files.mjs';
import { runHost } from './engine.mjs';

const digest = obj => createHash('sha256').update(JSON.stringify(obj)).digest('hex');
function fields(obj, keys) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj) ||
      !same(Object.keys(obj).sort(), keys.split(' ').sort())) throw Error('Unexpected or missing change fields.');
}
function required(text, max, label) {
  if (typeof text !== 'string' || !text.trim() || text.length > max ||
      /[\p{Cc}\p{Cs}\p{Bidi_Control}\u2028\u2029]/u.test(text)) throw Error('Enter a valid ' + label + '.');
  return text.trim();
}
function directory(path, create = false) {
  if (create) mkdirSync(path, { recursive: true });
  const dir = lstatSync(path, { throwIfNoEntry: false });
  if (dir && !dir.isDirectory()) throw Error('Expected a real folder for changes.');
  return Boolean(dir);
}

export function exchange(hub) {
  const root = dirname(hub.registry);
  const accepted = join(root, 'changes');
  const incoming = join(root, 'proposals');
  function compare(base, candidate) {
    const before = validateRecipe(base);
    const recipe = validateRecipe(candidate);
    if (before.id !== recipe.id || !same(before, hub.recipe(before.id + '@' + before.version)))
      throw Error('This proposal does not match the original release.');
    if (recipe.author !== before.author) throw Error('The project owner must stay the same.');
    const previous = before.version.split('.').map(Number);
    const diff = recipe.version.split('.').map((n, i) => Number(n) - previous[i]).find(n => n !== 0);
    if (!(diff > 0)) throw Error('Choose a version newer than the original release.');
    if (['steps', 'samples', 'budgetNs'].every(k => same(before[k], recipe[k])))
      throw Error('Change the probes, sample count or timing limits before proposing a release.');
    return { before, recipe };
  }

  async function prepare({base, candidate, contributor, summary, report}) {
    const {before, recipe} = compare(base, candidate);
    const name = required(contributor, 64, 'contributor name');
    const note = required(summary, 280, 'change summary');
    const evidence = report === undefined ? (await hub.run(recipe)).report : report;
    const {report: checked} = await hub.check(evidence, recipe);
    return { schema: 'qnx-hub/change-1', base: before, candidate: recipe, contributor: name,
      summary: note, report: checked };
  }

  async function inspect(change) {
    fields(change, 'schema base candidate contributor summary report');
    if (change.schema !== 'qnx-hub/change-1' || !change.report) throw Error('Expected a tested change.');
    // Never start a preview while inspecting an incoming file.
    const verified = await prepare(change);
    if (!same(verified, change)) throw Error('Expected canonical recipes and report.');
    const latest = hub.recipe(change.base.id);
    return { change: verified, key: digest(verified), current: same(latest, verified.base),
      latest: latest.version, passed: verified.report.passed };
  }

  async function accept(input) {
    const { change, key, current, passed } = await inspect(input);
    if (!current) throw Error('The base is out of date. Fork the latest release.');
    if (!passed) throw Error('Resolve failing checks before accepting.');
    // Independently rerun portable changes. QNX-only results stay explicitly attributed to the sender.
    const repeat = change.report.target === 'host' ? await runHost(change.candidate) : null;
    if (repeat && !(await hub.check(repeat, change.candidate)).report.passed)
      throw Error('The maintainer preview failed. Nothing was published.');
    const receipt = { change, key, repeat };
    const {id, version} = change.candidate;
    directory(accepted, true);
    const lock = join(accepted, '.' + id + '.lock');
    const file = join(accepted, id + '@' + version + '.json');
    const temp = join(accepted, '.' + randomUUID() + '.tmp');
    // Final compare and publish are synchronous; serialize parallel maintainers across processes.
    writeFileSync(lock, key, {flag:'wx'});
    try {
      if (!same(hub.recipe(id), change.base)) throw Error('A newer version was published during review.');
      writeFileSync(temp, JSON.stringify(receipt, null, 2) + '\n', {flag:'wx'});
      linkSync(temp, file);
      try { hub.publish(change.candidate); }
      catch (e) { unlinkSync(file); throw e; }
    } finally {
      try { if (lstatSync(temp, {throwIfNoEntry:false})) unlinkSync(temp); }
      finally { unlinkSync(lock); }
    }
    return receipt;
  }

  async function list() {
    const changes = [], pending = [];
    for (const dir of [accepted, incoming]) {
      if (!directory(dir)) continue;
      for (const name of readdirSync(dir).sort()) {
        if (name.startsWith('.') || !name.endsWith('.json')) continue;
        const obj = JSON.parse(readSmall(join(dir, name), 32768));
        if (dir === incoming) {
          const entry = await inspect(obj);
          if (name !== entry.key + '.json') throw Error('Proposal filename must match its digest.');
          if (!changes.some(c => c.key === entry.key)) pending.push(entry);
          continue;
        }
        fields(obj, 'change key repeat');
        const { change, key, passed } = await inspect(obj.change);
        const ref = change.candidate.id + '@' + change.candidate.version;
        if (!passed || name !== ref + '.json' || key !== obj.key || !same(hub.recipe(ref), change.candidate))
          throw Error('Invalid release evidence for ' + ref);
        if (change.report.target === 'host') {
          if (obj.repeat?.target !== 'host' || !(await hub.check(obj.repeat, change.candidate)).report.passed)
            throw Error('Missing passing maintainer preview for ' + ref);
        } else if (obj.repeat !== null) throw Error('Unexpected local preview for a QNX report.');
        changes.push(obj);
      }
    }
    return { changes, pending };
  }
  return { prepare, inspect, accept, list };
}

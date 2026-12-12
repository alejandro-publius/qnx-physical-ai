import { buildPack, makeItem, verifyPack } from './pack.mjs';
import { propose, verifyProposal, diffPacks } from './proposal.mjs';
import { evaluate } from '../replay/model.mjs';

export const warehouseSha = '1fbdde209a4a92f6cce9d5b82b95d2d8a28356ef18b65e2c1b3122d79b3db739';
export const exampleKeys = ['lost', 'kept', 'added', 'silent', 'route', 'deadline'];
export const exampleTitles = {
  lost: 'A passing test that lost the bug',
  kept: 'A smaller test that keeps the bug',
  added: 'Keep both restart tests',
  silent: 'Same length, hidden failure',
  route: 'Track parcels by ID',
  deadline: 'One more millisecond for Encoder',
};

export async function replaceInput(pack, index, data) {
  const { title, author, notes, items } = await verifyPack(pack);
  if (!Number.isInteger(index) || !items[index]) throw Error('Select a valid input.');
  const item = await makeItem(data);
  if (items[index].kind !== item.kind)
    throw Error('Use the same input type. To change types, import a revised pack.');
  items[index] = item;
  return buildPack({ title, author, notes, items });
}

export async function examples(base) {
  if (base?.sha256 !== warehouseSha) throw Error('Use the pinned warehouse pack for these examples.');
  const pack = await verifyPack(base);
  const opts = [
    [0, (r) => r.events.splice(2, 1), 'Shorten the restart test by removing the delayed update.'],
    [
      0,
      (r) => r.events.shift(),
      'Remove the first count. Keep the delayed update and the next good reading.',
    ],
    [
      0,
      (r) => r.events.shift(),
      'Keep the original restart test and add the three-event failure as a separate regression.',
    ],
    [
      0,
      (r) => (r.events[2].value = 5),
      'Make the stale count equal to the current count without removing an event.',
    ],
    [
      1,
      (t) => (t.policy = 'tracked'),
      'Use the parcel ID when a scan goes missing. Compare wrong destinations and holds.',
    ],
    [
      2,
      (s) => s.tasks[1].cpu++,
      'Increase the encoder workload from 5 to 6 ms. Check which task misses its deadline.',
    ],
  ];
  const out = {};
  for (const [i, [index, change, summary]] of opts.entries()) {
    const data = structuredClone(pack.items[index].data);
    change(data);
    let head;
    if (exampleKeys[i] === 'added') {
      const { title, author, notes, items } = pack;
      data.id = 'minimal-stale-count';
      head = await buildPack({ title, author, notes, items: [...items, await makeItem(data)] });
    } else head = await replaceInput(pack, index, data);
    const author = exampleKeys[i] === 'silent' ? 'QNX Hub contributors' : 'Hub example';
    out[exampleKeys[i]] = await propose({ base: pack, head, author, summary });
  }
  return out;
}

// Observations are display-only. An export never acquires an approval or an
// execution record merely by following the same case ID as a recorded test.
export function checkPairs(item, pairs) {
  const scenario = item.kind === 'cases' ? item.data.release.scenario : item.data;
  const runs = [];
  for (const consumer of ['scoreboard', 'platform']) {
    const run = { consumer };
    for (const mode of ['legacy', 'fixed']) {
      const input = pairs?.[consumer]?.[mode];
      if (
        !input ||
        input.mode !== mode ||
        input.consumer !== consumer ||
        input.target !== 'host' ||
        JSON.stringify(input.scenario) !== JSON.stringify(scenario)
      )
        throw Error('Recording does not match the selected test.');
      const result = evaluate(scenario, input.actual);
      if (
        result.firstMismatch !== input.firstMismatch ||
        result.passed !== input.passed ||
        JSON.stringify(result.expected) !== JSON.stringify(input.expected)
      )
        throw Error('Recording does not match the expected outputs.');
      run[mode] = result;
    }
    runs.push(run);
  }
  return runs;
}

export function checkedReport(proposal, report) {
  if (
    report?.schema !== 'qnx-hub/proposal-review-v1' ||
    report.proposalSha256 !== proposal.sha256 ||
    report.baseSha256 !== proposal.base.sha256 ||
    report.headSha256 !== proposal.head.sha256 ||
    !['pass', 'fail', 'incomplete', 'observed'].includes(report.status)
  )
    throw Error('This report belongs to a different request.');
  for (const side of ['base', 'head']) {
    const pack = proposal[side],
      run = report[side];
    if (run?.packSha256 !== pack.sha256 || run.results?.length !== pack.items.length)
      throw Error('The run has a different pack.');
    for (const [i, item] of pack.items.entries()) {
      const result = run.results[i];
      if (result?.index !== i + 1 || result.kind !== item.kind || result.sha256 !== item.sha256)
        throw Error('Incorrect report item.');
      if (['cases', 'replay'].includes(item.kind) && result.status !== 'incomplete')
        checkPairs(item, result.pairs);
    }
  }
  return report;
}

export function documentFiles(proposal) {
  const { base, head, sha256 } = proposal;
  const compact = (x) => JSON.stringify(x) + '\n';
  const changes = diffPacks(base, head).filter((r) => r.change !== 'unchanged');
  const guide = `# Review an Exchange change

Use an existing trusted Hub checkout. Set kit to this extracted folder's absolute path.

Proposal SHA-256   ${sha256}
Base pack SHA-256  ${base.sha256}
New pack SHA-256   ${head.sha256}

${changes.map((r) => '- ' + r.kind + ' · ' + r.change + ' · ' + (r.from === null ? 'new' : r.from + 1) + ' → ' + (r.to === null ? 'removed' : r.to + 1)).join('\n')}

Open proposal.json in Share → Change requests. Check that the original pack matches
your own copy before running anything. Source and claims of authorship are unverified.
Replace CURRENT.json with the path to your own copy of the original pack.

    node scripts/proposal.mjs review "$kit/proposal.json" --base CURRENT.json --run
    node scripts/proposal.mjs merge "$kit/proposal.json" CURRENT.json

The second command prints a candidate. Review the result and any test concerns
before saving it to your Git branch. You can also load the candidate in Exchange.
This bundle contains inputs only. Keep any discussion or measured reports separately.
`;
  return {
    'proposal.json': compact(proposal),
    'base.pack.json': compact(base),
    'head.pack.json': compact(head),
    'README.md': guide,
  };
}

export async function readArchive(entries) {
  if (!Array.isArray(entries) || entries.length > 12) throw Error('Invalid saved request list.');
  const next = await Promise.all(entries.map((x) => verifyProposal(x)));
  if (new Set(next.map((x) => x.sha256)).size !== next.length) throw Error('Repeated saved request.');
  return next;
}

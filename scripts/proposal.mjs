import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { readText } from '../lib/installed-run.mjs';
import { markdown, reviewProposal } from '../lib/proposal-run.mjs';
import { PACK_SCHEMA, readPayload } from '../web/pack.mjs';
import { mergePacks, propose, readProposal } from '../web/proposal.mjs';

const usage = `node scripts/proposal.mjs create BASE.json HEAD.json --summary TEXT --author NAME
node scripts/proposal.mjs review PROPOSAL.json [--base BASE.json] [--run] [--json]
node scripts/proposal.mjs merge PROPOSAL.json CURRENT.json

Create and merge write JSON to stdout. Use a new file for the merge candidate.
Merge checks conflicts only. Review the candidate against CURRENT before adopting it.
Review prints Markdown by default. Supply --base to check a trusted starting pack.
Only --run launches host C checks. No commands, sources or targets come from the proposal.
Exit 0 for valid dry reviews, host passes or clean output, 1 for failed checks or conflicts,
2 for invalid input, incomplete evidence or observation-only runs.`;

async function pack(file) {
  const value = await readPayload(readText(file));
  if (value.schema !== PACK_SCHEMA) throw Error('Expected an Exchange pack.');
  return value;
}

function options(args, specification, count) {
  const { positionals, values, tokens } = parseArgs({
    args,
    options: specification,
    allowPositionals: true,
    tokens: true,
  });
  const flags = tokens.filter((token) => token.kind === 'option');
  if (
    positionals.length !== count ||
    positionals.some((path) => !path) ||
    flags.length !== Object.keys(values).length
  )
    throw Error(usage);
  return { positionals, values };
}

async function main([command, ...args]) {
  if (command === '--help' && !args.length) return console.log(usage);
  if (command === 'create') {
    const {
      positionals: [from, to],
      values: { summary, author },
    } = options(
      args,
      {
        summary: { type: 'string' },
        author: { type: 'string' },
      },
      2,
    );
    if (!summary || !author) throw Error(usage);
    const proposal = await propose({ base: await pack(from), head: await pack(to), summary, author });
    return process.stdout.write(JSON.stringify(proposal));
  }
  if (command === 'merge') {
    const {
      positionals: [file, current],
    } = options(args, {}, 2);
    const { base, head } = await readProposal(readText(file));
    const result = await mergePacks(base, head, await pack(current));
    if (!result.pack || result.conflicts.length) {
      process.exitCode = 1;
      for (const conflict of result.conflicts) console.error('Merge conflict — ' + conflict);
      return;
    }
    // Compact output stays inside the pack reader's byte limit.
    return process.stdout.write(JSON.stringify(result.pack));
  }
  if (command !== 'review') throw Error(usage);
  const {
    positionals: [file],
    values,
  } = options(
    args,
    {
      base: { type: 'string' },
      run: { type: 'boolean' },
      json: { type: 'boolean' },
    },
    1,
  );
  const proposal = await readProposal(readText(file));
  const base = values.base === undefined ? undefined : await pack(values.base);
  process.env.TMPDIR = resolve(tmpdir());
  const report = await reviewProposal(proposal, { run: values.run, base });
  process.exitCode = { 'dry-run': 0, pass: 0, fail: 1, incomplete: 2, observed: 2 }[report.status];
  console.log(values.json ? JSON.stringify(report, null, 2) : markdown(report));
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}

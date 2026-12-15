// Reconstruct the browser's retest request from the reviewed observations.
// Submitted paths, links and instructions are compared as values only.
import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { read } from '../../scripts/compare-copies.mjs';
import { kind, recorded, requestPlan } from '../../web/port-decision.mjs';

const usage = 'Usage: node tools/port-review/plan.mjs [--library NAME | --check FILE.json]';
const reviewed = 'bae86f756b08dc3a91e4868f248b649c10b248a9bf6cff169f85910beb905708';
const scope = 'This is a prepared retest request. No new tests were run.';
class Invalid extends Error {}

function inputs() {
  const bytes = read(new URL('observations.json',import.meta.url));
  if (createHash('sha256').update(bytes).digest('hex') !== reviewed)
    throw new Invalid('The reviewed observations have changed.');
  const data = JSON.parse(bytes.toString('utf8'));
  const conflicts = recorded(data).filter(row => kind(row.left,row.right) === 'conflict');
  return {data,conflicts};
}

export function prepare(library) {
  const {data,conflicts} = inputs();
  const rows = conflicts.filter(row => library === undefined || library === row.library);
  if (!rows.length) throw new Invalid('No recorded conflict for this library.');
  return requestPlan(data,rows);
}

// JSON.parse keeps only the last value of duplicate keys. Count object members
// outside strings as well, so a second field cannot silently hide its predecessor.
function members(text) {
  let count = 0;
  for (const token of text.matchAll(/"(?:\\.|[^"\\])*"|:/g)) if (token[0] === ':') count++;
  return count;
}

export function verifyPlan(bytes) {
  if (!bytes.length || bytes.length > 256 * 1024) throw new Invalid('Expected 1 byte to 256 KiB of JSON.');
  const text = new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  const plan = JSON.parse(text);
  const {data,conflicts} = inputs();
  if (!Array.isArray(plan?.tasks) || !plan.tasks.length || plan.tasks.length > conflicts.length)
    throw new Invalid('Expected a nonempty subset of the recorded conflicts.');
  const remaining = new Map(conflicts.map(row => [row.name,row]));
  const rows = plan.tasks.map(task => {
    const row = remaining.get(task?.program);
    if (!row || row.library !== task.library) throw new Invalid('Unknown or duplicate retest program.');
    remaining.delete(row.name);
    return row;
  });
  const expected = requestPlan(data,rows);
  if (!isDeepStrictEqual(plan,expected) || members(text) !== members(JSON.stringify(expected)))
    throw new Invalid('The request differs from the reviewed plan for these programs.');
  return rows.length;
}

function main(args) {
  const [mode,value] = args;
  if (mode === '--help' && args.length === 1) return console.log(usage);
  if (args.length && (args.length !== 2 || !value || value.startsWith('-') ||
      !['--library','--check'].includes(mode))) throw new Invalid(usage);
  if (mode === '--check') {
    const count = verifyPlan(read(value));
    console.log('Verified ' + count + (count === 1 ? ' program. ' : ' programs. ') + scope);
  } else {
    console.log(JSON.stringify(prepare(value),null,2));
    console.error(scope);
  }
}

if (import.meta.main ?? (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url))) {
  try { main(process.argv.slice(2)); }
  catch (error) {
    console.error(error instanceof Invalid ? error.message :
      'Cannot verify the request. Supply a regular UTF-8 JSON file up to 256 KiB.');
    process.exitCode = 1;
  }
}

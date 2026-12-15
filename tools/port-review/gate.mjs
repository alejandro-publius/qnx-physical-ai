// Compare reports without running any code from them. The browser owns the
// accepted JUnit subset, test identities, outcome mapping and comparison rules.
import { spawnSync } from 'node:child_process';
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readJUnit } from '../../web/port-junit.mjs';
import { runs } from '../../web/port-decision.mjs';
import { recheck } from '../../web/port-recheck.mjs';

const reader = fileURLToPath(new URL('junit_reader.py', import.meta.url));
const format = 'qnx-hub/port-gate/1';
const scope = 'Checks prior passes by name only. Source, build and target unverified.';
const usage = 'Usage: node tools/port-review/gate.mjs [--json] BEFORE.xml CANDIDATE.xml [--rerun FIX.xml]';
const help = [
  usage,
  'Use python3 and regular UTF-8 JUnit files up to 2 MiB and 5,000 cases each.',
  'A rerun must preserve every pass from either earlier report.',
  'Exit 0 if retained, 1 if any pass was lost or is missing, 2 for invalid input or no baseline passes.',
  scope
].join('\n');

// Load DOM nodes on demand. A short malformed report can contain hundreds of
// thousands of tiny tags. A null child flags non-whitespace text or CDATA.
class XmlNode {
  constructor(siblings, index) {
    this.siblings = siblings;
    this.index = index;
    const element = siblings[index];
    this.nodeType = element === null ? 4 : 1;
    if (element) [this.tagName, this.attrs = {}, this.children = []] = element;
  }
  hasAttribute(key) { return Object.hasOwn(this.attrs, key); }
  getAttribute(key) { return this.hasAttribute(key) ? this.attrs[key] : null; }
  get attributes() { return Object.keys(this.attrs).map(name => ({ name })); }
  get firstChild() { return this.children.length ? new XmlNode(this.children, 0) : null; }
  get firstElementChild() {
    const i = this.children.findIndex(child => child !== null);
    return i < 0 ? null : new XmlNode(this.children, i);
  }
  get nextSibling() {
    return this.index + 1 < this.siblings.length ? new XmlNode(this.siblings, this.index + 1) : null;
  }
}

export function parseReport(text) {
  let dependencyError;
  class Parser {
    parseFromString(xml) {
      const result = spawnSync('python3', ['-I', '-S', '-B', reader], {
        input: xml, encoding: 'utf8', timeout: 10000, maxBuffer: 16 * 1024 * 1024,
        stdio: ['pipe', 'pipe', 'ignore']
      });
      if (result.error?.code === 'ENOENT') dependencyError = 'Install python3 and put it on PATH.';
      if (result.error || result.status !== 0) throw Error();
      return { documentElement: new XmlNode([JSON.parse(result.stdout)], 0) };
    }
  }
  // readJUnit screens DTDs and processing instructions before calling Parser.
  try { return readJUnit(text, Parser); }
  catch (error) { throw Error(dependencyError || error.message); }
}

function readReport(path, role) {
  let text;
  try {
    if (!lstatSync(path).isFile()) throw Error();
    const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const stat = fstatSync(fd);
      if (!stat.isFile() || !stat.size || stat.size > 2 * 1024 * 1024) throw Error();
      const bytes = Buffer.alloc(stat.size + 1);
      let n = 0;
      while (n < bytes.length) {
        const count = readSync(fd, bytes, n, bytes.length - n, null);
        if (!count) break;
        n += count;
      }
      if (n !== stat.size) throw Error();
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, n));
    } finally { closeSync(fd); }
  } catch {
    throw Error(role + ' needs a regular, nonempty UTF-8 file up to 2 MiB. Symlinks are unsupported.');
  }
  try { return parseReport(text); }
  catch (error) { throw Error(role + ' report. ' + error.message); }
}

export function gate(before, candidate, rerun) {
  const { rows, ...summary } = rerun === undefined
    ? runs(before, candidate) : recheck(before, candidate, rerun);
  if (!summary.beforePass) throw Error('Choose a baseline with at least one passing test.');
  const blockers = rerun === undefined
    ? rows.filter(row => row.left === 'PASS' && row.right !== 'PASS')
    : rows.filter(row => row.state === 'unresolved' || row.state === 'new-loss');
  return {
    format, scope, decision: blockers.length ? 'block' : 'pass', exitCode: blockers.length ? 1 : 0,
    ...summary, blockers,
    ...(rerun === undefined ? {} : { restorations: rows.filter(row => row.state === 'restored') })
  };
}

function describe(report) {
  const { beforePass, before, afterPass, after, rerunPass, rerun, blockers, restorations } = report;
  const counts = [beforePass + '/' + before, afterPass + '/' + after];
  if (restorations) counts.push(rerunPass + '/' + rerun);
  const detail = restorations
    ? report.retained + '/' + report.required + ' required passes retained'
    : report.lost + ' lost · ' + report.gained + ' gained';
  const lines = [report.decision.toUpperCase() + ' · ' + counts.join(' → ') + ' passed · ' + detail +
    ' · ' + report.missing + ' missing · ' + report.added + ' added'];
  for (const row of [...blockers, ...(restorations ?? [])]) {
    const results = [row.left, row.right];
    if (restorations) results.push(row.rerun);
    const label = row.state === 'restored' ? 'Restored' : 'Blocker';
    lines.push('  ' + label + ' · ' + row.name + ' · ' + results.map(x => x ?? 'MISSING').join(' → '));
  }
  return [...lines, scope].join('\n');
}

// Some CI runners interpret embedded ## commands even mid-line. JSON consumers
// recover the original names when they decode these escapes.
const safeLog = text => text.replaceAll('##', '\\u0023\\u0023');

function main(args) {
  if (args.length === 1 && args[0] === '--help') return console.log(help);
  const json = args.includes('--json');
  if (json) args.splice(args.indexOf('--json'), 1);
  let result;
  try {
    const [before, candidate, flag, rerun] = args;
    if (!(args.length === 2 || (args.length === 4 && flag === '--rerun')) ||
        [before, candidate, ...(flag ? [rerun] : [])].some(path => !path || path.startsWith('-'))) {
      throw Error(usage);
    }
    result = gate(readReport(before, 'Baseline'), readReport(candidate, 'Candidate'),
      rerun === undefined ? undefined : readReport(rerun, 'Rerun'));
  } catch (error) {
    result = { format, decision: 'invalid', exitCode: 2, error: error.message };
  }
  process.exitCode = result.exitCode;
  if (json) console.log(safeLog(JSON.stringify(result)));
  else if (result.error) console.error('INVALID · ' + result.error);
  else console.log(safeLog(describe(result)));
}

if (import.meta.main ?? (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url))) {
  main(process.argv.slice(2));
}

// Read archived bytes as data. No recipe, command, or code from either source is run.
import { createHash } from 'node:crypto';
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const limit = 2 * 1024 * 1024;
const sources = {
  porter:{repo:'thegoodengineers/qnx-porter', ref:'8e3ba5784faf392b9f3e978c79a5d07512dad7fb'},
  pilot:{repo:'HyunsikParker/portpilot', ref:'9cd300a15c7e2624b55af4748982378f6f360bc9'}
};
// Pin the complete sorted path/hash inventory separately from the derived rows.
const inventory = '7e87658ba7943a778e899fbad3491198d645bf0715f3b15118bc815201de334c';

const usage = 'Usage: node tools/port-review/import.mjs DIRECTORY | --fetch';
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const decode = bytes => new TextDecoder('utf-8', {fatal:true}).decode(bytes);
const component = value => typeof value === 'string' && /^[A-Za-z0-9_][A-Za-z0-9_+.\-]*$/.test(value);
class Invalid extends Error {}
function check(ok, reason) {
  if (!ok) throw new Invalid(reason);
}

function read(path) {
  check(lstatSync(path).isFile(), 'Expected a regular file without symlinks.');
  const fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW);
  try {
    const stat = fstatSync(fd);
    check(stat.isFile() && stat.size > 0 && stat.size <= limit, 'Missing or oversized file.');
    const bytes = Buffer.alloc(stat.size + 1);
    let used = 0;
    while (used < bytes.length) {
      const count = readSync(fd, bytes, used, bytes.length - used, null);
      if (!count) break;
      used += count;
    }
    check(used === stat.size, 'File changed while reading.');
    return bytes.subarray(0, used);
  } finally {
    closeSync(fd);
  }
}

export function localReader(root) {
  const directory = resolve(root);
  check(lstatSync(directory).isDirectory(), 'Expected a directory of source files.');
  return path => {
    const parts = path.split('/');
    check(parts.length >= 2 && parts.every(component), 'Invalid input path.');
    let parent = directory;
    for (const part of parts.slice(0,-1)) {
      parent = join(parent, part);
      check(lstatSync(parent).isDirectory(), 'Expected regular directories without symlinks.');
    }
    return read(join(parent, parts.at(-1)));
  };
}

// This is the sole network path. Reject redirects and bound the response while reading.
async function download(url) {
  const response = await fetch(url, {redirect:'error', credentials:'omit', signal:AbortSignal.timeout(30000)});
  check(response.status === 200 && response.body, 'Pinned file unavailable.');
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    check(size <= limit, 'Oversized upstream file.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function normalise(libraries) {
  check(Array.isArray(libraries) && libraries.length > 0, 'Missing libraries.');
  const names = new Set();
  const byName = (a,b) => a < b ? -1 : a > b ? 1 : 0;
  return libraries.map(library => {
    check(component(library.name) && !names.has(library.name), 'Invalid or duplicate library.');
    names.add(library.name);
    const tests = new Set();
    check(Array.isArray(library.tests) && library.tests.length > 0, 'Missing tests.');
    for (const row of library.tests) {
      check(Array.isArray(row) && row.length === 5 && typeof row[0] === 'string' &&
        row[0].length && !tests.has(row[0]), 'Invalid or duplicate test.');
      tests.add(row[0]);
    }
    return {...library, tests:library.tests.toSorted(([a],[b]) => byName(a,b))};
  }).sort((a,b) => byName(a.name,b.name));
}

export function compare(actual, recorded) {
  check(isDeepStrictEqual(normalise(actual), normalise(recorded)),
    'Reconstructed releases, tests, statuses or line numbers differ from the observations.');
}

export function summary(libraries) {
  const counts = {libraries:libraries.length, porter:{}, pilot:{}, porterOnly:0, pilotOnly:0,
    shared:0, bothPass:0, onePass:0, neitherPass:0};
  for (const {tests} of libraries) {
    for (const [,porter,,pilot] of tests) {
      if (porter !== null) counts.porter[porter] = (counts.porter[porter] ?? 0) + 1;
      if (pilot !== null) counts.pilot[pilot] = (counts.pilot[pilot] ?? 0) + 1;
      if (pilot === null) counts.porterOnly++;
      else if (porter === null) counts.pilotOnly++;
      else {
        counts.shared++;
        if (porter === 'PASS' && pilot === 'PASS') counts.bothPass++;
        else if (porter === 'PASS' || pilot === 'PASS') counts.onePass++;
        else counts.neitherPass++;
      }
    }
  }
  return counts;
}

// The reviewed CSV has one record per line. Quoted notes may contain commas.
function ports(csv) {
  const [header, ...lines] = csv.trimEnd().split(/\r?\n/);
  const fields = header.split(',');
  check(fields.slice(0,7).join(',') ===
    'library,version,build_system,arch,build_result,tests_passed,tests_total', 'Unexpected CSV header.');
  const rows = new Map();
  for (const line of lines) {
    const cells = [];
    const cell = /(?:"((?:[^"]|"")*)"|([^",]*))(?:,|$)/y;
    // Append a comma so a final empty field is consumed as well.
    const record = line + ',';
    while (cell.lastIndex < record.length) {
      const match = cell.exec(record);
      check(match, 'Malformed ports CSV.');
      cells.push(match[2] ?? match[1].replaceAll('""','"'));
    }
    check(cells.length === fields.length, 'Incomplete ports CSV row.');
    const [name,version,,arch,result,passed,total] = cells;
    if (arch !== 'x86_64') continue;
    check(!rows.has(name), 'Duplicate x86_64 port.');
    rows.set(name,{version,result,passed,total});
  }
  return rows;
}

function add(results, name, status, line) {
  check(!results.has(name), 'Duplicate test in source log.');
  results.set(name,[status,line]);
}

export function porterLog(text, name, {passed,total}) {
  const lines = text.trimEnd().split(/\r?\n/);
  check(lines[0].includes('/' + name + '/'), 'Porter log header differs from library.');
  const results = new Map();
  let passes = 0;
  for (const [index,line] of lines.entries()) {
    if (!/^\s*(?:PASS|FAIL|TIMEOUT|SKIP)\b/.test(line) && !line.includes('(exit ')) continue;
    const m = /^(PASS|FAIL)  ([\w.:-]+) \(exit (None|\d+)\)(?:; its own cases: \d+\/\d+ passed)?$/.exec(line);
    check(m && (m[1] === 'PASS') === (m[3] === '0'), 'Malformed Porter result.');
    add(results, m[2], m[1], index + 1);
    if (m[1] === 'PASS') passes++;
  }
  check(results.size > 0 && String(results.size) === total && String(passes) === passed &&
    lines.at(-1).startsWith(passed + '/' + total + ' '), 'Porter log and CSV totals differ.');
  return results;
}

export function pilotLog(text) {
  const blocks = new Map();
  let begun = false, ended = false, current = null, remaining = 0;
  for (const [index,line] of text.split(/\r?\n/).entries()) {
    const start = line.indexOf('PPTEST');
    if (start === -1) continue;
    check(!ended && start === line.lastIndexOf('PPTEST'), 'Unexpected or multiple PortPilot markers.');
    if (!begun) {
      check(/^PPTEST-BEGIN QNX .+ x86_64$/.test(line), 'Missing PortPilot x86_64 start.');
      begun = true;
    } else if (line === 'PPTEST-END') {
      check(current && remaining === 0, 'Incomplete PortPilot run.');
      ended = true;
    } else if (line.startsWith('PPTEST-LIB ')) {
      const m = /^PPTEST-LIB ([\w.+-]+) ([1-9]\d*)$/.exec(line);
      check(m && component(m[1]) && remaining === 0 && !blocks.has(m[1]), 'Invalid PortPilot block.');
      current = m[1];
      remaining = Number(m[2]);
      blocks.set(current,new Map());
    } else {
      // Two archived results immediately follow unterminated PPLOG output.
      const m = /^PPTEST ([\w.+-]+) ([\w.:-]+) (PASS|FAIL|TIMEOUT|SKIP) rc=(\d+)$/.exec(line.slice(start));
      check(m && (!start || line.startsWith('PPLOG ')) && current === m[1] && remaining > 0 &&
        (m[3] === 'PASS') === (m[4] === '0'),
        'Malformed or unexpected PortPilot result.');
      add(blocks.get(current), m[2], m[3], index + 1);
      remaining--;
    }
  }
  check(ended, 'Missing PortPilot end marker.');
  return blocks;
}

export function extract(files) {
  const used = new Set();
  function take(path) {
    check(files.has(path), 'Missing required source.');
    used.add(path);
    return files.get(path);
  }
  const csv = ports(take('porter/results/ports.csv'));
  const selection = JSON.parse(take('pilot/results/selection.json'));
  check(selection.cpu === 'x86_64', 'Unexpected PortPilot selection target.');
  const libraries = [], runs = new Map();
  // Derive the sample from the independently pinned recipe paths, never from saved test names.
  for (const path of files.keys()) {
    const match = /^pilot\/ports\/([^/]+)\/recipe\.json$/.exec(path);
    if (!match) continue;
    const name = match[1], row = csv.get(name), recipe = JSON.parse(take(path));
    const run = selection.runs[name];
    check(component(name) && component(run) && row?.result === 'built' && component(row.version) &&
      recipe.name === name && recipe.ref === row.version && recipe.cpus?.x86_64?.result === 'built',
      'Unmatched library, run, target or release tag.');
    const porter = porterLog(take('porter/ports/' + name + '/logs/tests.log'), name, row);
    if (!runs.has(run)) runs.set(run, pilotLog(take('pilot/results/serial_x86_64_' + run + '.log')));
    const pilot = runs.get(run).get(name);
    check(pilot?.size, 'Selected run lacks the required library.');
    const tests = Array.from(new Set([...porter.keys(), ...pilot.keys()]), test => [
      test, ...(porter.get(test) ?? [null,0]), ...(pilot.get(test) ?? [null,0])
    ]);
    libraries.push({name, version:row.version, run, tests});
  }
  check(used.size === files.size, 'Unaccounted source files.');
  return libraries;
}

export async function verify(manifest, load) {
  check(manifest.schema === 1 && manifest.target === 'x86_64' && isDeepStrictEqual(manifest.sources, sources),
    'Unexpected schema, target or source revision.');
  const entries = Object.entries(manifest.files).sort();
  check(sha256(JSON.stringify(entries)) === inventory, 'Source inventory differs from the reviewed sample.');
  const files = new Map();
  for (const [path,hash] of entries) {
    const bytes = await load(path);
    check(sha256(bytes) === hash, 'SHA-256 mismatch for ' + path);
    files.set(path, decode(bytes));
  }
  const libraries = extract(files);
  compare(libraries,manifest.libraries);
  const result = summary(libraries);
  check(isDeepStrictEqual(result, {
    libraries:9, porter:{PASS:400,FAIL:22}, pilot:{PASS:390,FAIL:25,TIMEOUT:8},
    porterOnly:0, pilotOnly:1, shared:422, bothPass:389, onePass:11, neitherPass:22
  }), 'Sample coverage or outcomes changed.');
  return {files:files.size, ...result};
}

export async function run(args) {
  if (args.length === 1 && args[0] === '--help') return usage;
  const [mode] = args;
  check(args.length === 1 && mode && (mode === '--fetch' || !mode.startsWith('-')), usage);
  const manifest = JSON.parse(decode(read(new URL('observations.json', import.meta.url))));
  const load = mode === '--fetch' ? path => {
    const [key,...parts] = path.split('/');
    const {repo,ref} = sources[key];
    return download('https://raw.githubusercontent.com/' + repo + '/' + ref + '/' + parts.join('/'));
  } : localReader(mode);
  return verify(manifest,load);
}

if (import.meta.main ?? (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url))) {
  run(process.argv.slice(2)).then(result => {
    console.log(typeof result === 'string' ? result : JSON.stringify(result,null,2));
  }).catch(error => {
    console.error(error instanceof Invalid ? error.message : 'Could not read or parse the required source files.');
    process.exitCode = 1;
  });
}

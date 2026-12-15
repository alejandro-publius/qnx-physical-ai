// Compare selected byte strings offline. Input names and source never enter reports.
import { createHash } from 'node:crypto';
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const scope = 'Source comparison only. Patch compatibility and runtime behavior are unverified.';
const usage = [
  'Usage: node scripts/compare-copies.mjs [--json] PATH...',
  'Compare 1–128 regular files (up to 256 KiB each) with docs/variant-pins.json.',
  'Results follow argument order. Only pinned files qualify for routine comparison.',
  'Exit 0 for whole-file or exact-routines matches, 1 for any different or unknown file, 2 for errors.',
  scope,
].join('\n');
const names = ['open_smbus_fd', 'close_smbus_fd', 'smbus_cleanup'];
const maxBytes = 256 * 1024;

export function read(path) {
  if (!lstatSync(path).isFile()) throw Error();
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > maxBytes) throw Error();
    // One extra byte detects growth without removing the read limit.
    const bytes = Buffer.alloc(stat.size + 1);
    let n = 0;
    while (n < bytes.length) {
      const count = readSync(fd, bytes, n, bytes.length - n, null);
      if (!count) break;
      n += count;
    }
    if (n !== stat.size) throw Error();
    return bytes.subarray(0, n);
  } finally { closeSync(fd); }
}

export function identify(bytes, pins) {
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const blob = createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
  const pin = pins.find(p => p.sha256 === sha256 && p.blob === blob);
  return { id: pin?.id ?? null, sha256, blob };
}

// These reviewed C files put the outer closing brace alone in column one.
// Include the storage class in each definition. Never parse an unknown file.
function definition(bytes, name) {
  const storage = name === 'smbus_cleanup' ? '' : 'static\n';
  const prefix = '\n' + storage + 'int ' + name + '(unsigned bus_number)\n{\n';
  const start = bytes.indexOf(prefix);
  if (start < 0 || start !== bytes.lastIndexOf(prefix)) return null;
  const end = bytes.indexOf('\n}\n', start + prefix.length);
  return end < 0 ? null : bytes.subarray(start + 1, end + 2);
}

export function readPins() {
  const pins = JSON.parse(read(new URL('../docs/variant-pins.json', import.meta.url)).toString('utf8'));
  const ids = ['upstream', 'uotta', 'qehack', 'cuhack', 'uw'];
  if (pins.length !== ids.length || !ids.every(id => pins.some(p => p.id === id)) ||
      new Set(pins.map(p => p.sha256)).size !== ids.length ||
      !pins.every(p => /^[a-f0-9]{64}$/.test(p.sha256) && /^[a-f0-9]{40}$/.test(p.blob))) throw Error();
  return pins;
}

function comparator() {
  const pins = readPins();
  const source = read(new URL('../twins/bench/i2c/sources/upstream.c', import.meta.url));
  if (identify(source, pins).id !== 'upstream') throw Error();
  const original = names.map(name => definition(source, name));
  if (original.includes(null)) throw Error();
  return (path, i) => {
    const bytes = read(path), info = identify(bytes, pins);
    const routines = info.id ? names.filter((name, j) => definition(bytes, name)?.equals(original[j])) : [];
    const status = !info.id ? 'unknown' : bytes.equals(source) ? 'whole-file' :
      routines.length === names.length ? 'exact-routines' : 'different';
    return { index: i + 1, ...info, status, routines };
  };
}

function main(args) {
  if (args.length === 1 && args[0] === '--help') return console.log(usage);
  const json = args[0] === '--json';
  const paths = json ? args.slice(1) : args;
  if (!paths.length || paths.length > 128 || paths.some(path => !path || path.startsWith('-'))) {
    console.error(usage);
    process.exitCode = 2;
    return;
  }
  const results = paths.map(comparator());
  if (json) console.log(JSON.stringify({ scope, results }, null, 2));
  else {
    console.log(scope);
    for (const row of results) {
      console.log(row.index + ' · ' + row.status + (row.id ? ' · ' + row.id : ''));
      console.log('  SHA-256 ' + row.sha256 + ' · Git blob ' + row.blob);
      if (row.id) console.log('  Identical definitions · ' + (row.routines.join(', ') || 'none'));
    }
  }
  if (results.some(r => r.status === 'different' || r.status === 'unknown')) process.exitCode = 1;
}

if (import.meta.main ?? (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url))) {
  try { main(process.argv.slice(2)); }
  catch {
    console.error('Cannot compare files. Check the pinned reference and supply regular files up to 256 KiB each.');
    process.exitCode = 2;
  }
}

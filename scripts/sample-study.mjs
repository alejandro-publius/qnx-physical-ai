// Evaluate each pinned C file independently. This measures the presence of
// static signals only. No sample is compiled, executed or proven compatible.
import { createHash } from 'node:crypto';
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readdirSync,
  readFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { listRecipes } from '../lib/registry.mjs';
import { inspectCompatibility, matchSources, SOURCE_LIMITS } from '../web/match.mjs';

const upstream = 'https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples';
const revision = '4d3db29046f3a732508f976bcb94970326838aba';
const pinned = 'b467b66cd928f61050d6549e7218c593ad4db164e2f14f5c9074c7f067112fd6';

function paths(root, dir = '') {
  const entries = readdirSync(join(root, dir), { withFileTypes: true });
  return entries.flatMap((entry) => {
    if (entry.name === '.git' || entry.isSymbolicLink()) return [];
    const path = dir ? dir + '/' + entry.name : entry.name;
    if (entry.isDirectory()) return paths(root, path);
    return entry.isFile() && path.endsWith('.c') ? [path] : [];
  });
}

function sample(root, path) {
  const fd = openSync(
    join(root, path),
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > SOURCE_LIMITS.fileBytes)
      throw new Error('Invalid C input size or type.');
    const bytes = readFileSync(fd);
    const blob = createHash('sha1')
      .update('blob ' + bytes.length + '\0')
      .update(bytes)
      .digest('hex');
    return { path, blob, text: new TextDecoder('utf-8', { fatal: true }).decode(bytes) };
  } finally {
    closeSync(fd);
  }
}

function study(root) {
  if (!lstatSync(root).isDirectory()) throw new Error('Provide a directory, not a symlink.');
  const names = paths(root).sort();
  if (names.length !== 44)
    throw new Error('Expected 44 regular .c files in a clean checkout at ' + revision);
  const samples = names.map((path) => sample(root, path));
  const manifest = samples.map(({ path, blob }) => [path, blob]);
  const manifestSha256 = createHash('sha256').update(JSON.stringify(manifest)).digest('hex');
  if (manifestSha256 !== pinned) throw new Error('C file paths or Git blobs differ from ' + revision);

  const recipes = listRecipes();
  const files = samples.map(({ path, text }) => {
    const input = [{ path, text }];
    const { hits } = matchSources(input, recipes);
    const probes = [...new Set(hits.map((hit) => hit.step))].sort();
    const hints = inspectCompatibility(input)
      .map((hint) => hint.label)
      .sort();
    return { path, probes, hints };
  });
  const count = (predicate) => files.filter(predicate).length;
  const summary = {
    files: files.length,
    withProbes: count((r) => r.probes.length),
    withHints: count((r) => r.hints.length),
    withEither: count((r) => r.probes.length || r.hints.length),
    withNeither: count((r) => !r.probes.length && !r.hints.length),
  };
  return { upstream, revision, manifestSha256, summary, files };
}

try {
  if (process.argv.length !== 3)
    throw new Error('Usage: node scripts/sample-study.mjs <sample-repo>');
  console.log(JSON.stringify(study(resolve(process.argv[2])), null, 2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}

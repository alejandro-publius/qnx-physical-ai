import {
  closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync,
  rmdirSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { STEPS, validateRecipe } from './registry.mjs';
import {
  assemble, assertTarget, manifestPath, measure, readText, recipePath,
} from './installed-run.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));

function source(path) {
  const filename = join(root, path);
  if (!lstatSync(dirname(filename)).isDirectory()) {
    throw new Error(`Expected a source directory without symlinks for ${path}.`);
  }
  return readText(filename);
}

export async function compileBundle(recipe, target) {
  assertTarget(target);
  const canonical = validateRecipe(recipe);
  if (target === 'host') {
    const native = canonical.steps.filter(id => STEPS[id].native);
    if (native.length) throw new Error(`${native.join(', ')} requires a QNX 8 target. Host preview is unavailable.`);
  }
  return assemble({
    [recipePath]: JSON.stringify(canonical, null, 2) + '\n',
    '.qnxhub/run.mjs': source('lib/installed-run.mjs') + '\nawait main();\n',
    '.qnxhub/evidence.mjs': source('lib/evidence.mjs'),
    '.qnxhub/runtime/run.sh': source('runtime/run.sh'),
    '.qnxhub/runtime/probes.c': source('runtime/probes.c'),
  }, target);
}

export async function runHost(recipe) {
  const { files, digest } = await compileBundle(recipe, 'host');
  return measure(files, digest);
}

// Walk one component at a time so recursive mkdir cannot traverse a link.
// macOS exposes its temporary directories through these system aliases.
function destination(dir) {
  if (typeof dir !== 'string' || !dir.trim()) throw new Error('Specify an install directory.');
  const absolute = resolve(dir);
  return process.platform === 'darwin'
    ? absolute.replace(/^\/(tmp|var)(?=\/|$)/, '/private/$1')
    : absolute;
}

function parents(path, created) {
  let prefix = sep;
  for (const part of dirname(path).split(sep).filter(Boolean)) {
    prefix = join(prefix, part);
    const stat = lstatSync(prefix, { throwIfNoEntry: false });
    if (!stat) {
      if (!created) return;
      mkdirSync(prefix);
      created.push([prefix, lstatSync(prefix)]);
    } else if (!stat.isDirectory()) {
      throw new Error(`Expected directory at ${prefix}. Symlinks are not allowed.`);
    }
  }
}

function rollback(created) {
  for (const [path, original] of created.reverse()) {
    try {
      parents(path);
      const current = lstatSync(path);
      if (current.dev !== original.dev || current.ino !== original.ino) continue;
      if (original.isDirectory()) rmdirSync(path);
      else unlinkSync(path);
    } catch {
      // Preserve anything concurrently changed and surface the install error.
    }
  }
}

export async function installBundle(bundle, dir) {
  const base = destination(dir);
  // Rebuild from data only. An arbitrary path or modified executable in an
  // imported bundle must never reach the filesystem, even with a new digest.
  if (typeof bundle?.files?.[recipePath] !== 'string' ||
      typeof bundle?.files?.[manifestPath] !== 'string') {
    throw new Error('Expected a compiled QNX Hub bundle.');
  }
  const recipe = JSON.parse(bundle.files[recipePath]);
  const { target } = JSON.parse(bundle.files[manifestPath]);
  const trusted = await compileBundle(recipe, target);
  if (!isDeepStrictEqual(bundle, trusted)) {
    throw new Error('Bundle paths, contents or digest differ from the compiled recipe.');
  }

  const paths = Object.keys(trusted.files);
  for (const path of paths) {
    const filename = join(base, path);
    parents(filename);
    if (lstatSync(filename, { throwIfNoEntry: false })) {
      throw new Error(`Refusing to overwrite existing file or symlink at ${path}.`);
    }
  }

  // Install the workflow last, with exclusive creation even after preflight.
  const created = [];
  try {
    for (const path of paths) {
      const filename = join(base, path);
      parents(filename, created);
      const fd = openSync(filename, constants.O_CREAT | constants.O_EXCL |
        constants.O_WRONLY | constants.O_NOFOLLOW, 0o644);
      try {
        created.push([filename, fstatSync(fd)]);
        writeFileSync(fd, trusted.files[path]);
      } finally {
        closeSync(fd);
      }
    }
  } catch (error) {
    rollback(created);
    throw error;
  }
  return paths;
}

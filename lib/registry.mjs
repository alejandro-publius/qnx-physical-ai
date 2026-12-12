import { randomUUID } from 'node:crypto';
import {
  closeSync, linkSync, lstatSync, mkdirSync, openSync, readdirSync,
  unlinkSync, writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSmall } from './files.mjs';
import { checkId, validateRecipe } from '../web/recipe.mjs';
export { validateRecipe, STEPS } from '../web/recipe.mjs';

const REGISTRY = fileURLToPath(new URL('../registry', import.meta.url));

function directory(path, create = false) {
  if (create) mkdirSync(path, { recursive: true });
  const entry = lstatSync(path, { throwIfNoEntry: false });
  if (!entry) return false;
  if (!entry.isDirectory()) throw new Error(`Expected a registry directory at ${path}. Symlinks are not allowed.`);
  return true;
}

function newestFirst(a, b) {
  const left = a.version.split('.').map(Number);
  const right = b.version.split('.').map(Number);
  return right[0] - left[0] || right[1] - left[1] || right[2] - left[2];
}

export function listVersions(id, dir = REGISTRY) {
  checkId(id);
  const root = resolve(dir);
  const folder = join(root, id);
  if (!directory(root) || !directory(folder)) return [];
  const versions = [];
  for (const file of readdirSync(folder, { withFileTypes: true })) {
    if (file.name.startsWith('.') || !file.name.endsWith('.json')) continue;
    try {
      if (!file.isFile()) throw new Error('Expected a regular JSON file. Symlinks are not allowed.');
      const recipe = validateRecipe(JSON.parse(readSmall(join(folder, file.name))));
      if (recipe.id !== id || file.name !== `${recipe.version}.json`) {
        throw new Error('Recipe id and version must match the directory and filename.');
      }
      versions.push(recipe);
    } catch (cause) {
      throw new Error(`Invalid registry entry ${id}/${file.name}. ${cause.message}`, { cause });
    }
  }
  return versions.sort(newestFirst);
}

export function listRecipes(dir = REGISTRY) {
  const root = resolve(dir);
  if (!directory(root)) return [];
  const latest = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.isFile()) continue;
    const [recipe] = listVersions(entry.name, root);
    if (recipe) latest.push(recipe);
  }
  return latest.sort((a, b) =>
    Number(b.id === 'clock-check') - Number(a.id === 'clock-check') || a.id.localeCompare(b.id, 'en'));
}

export function publishRecipe(input, dir = REGISTRY) {
  const recipe = validateRecipe(input);
  const root = resolve(dir);
  const folder = join(root, recipe.id);
  directory(root, true);
  directory(folder, true);
  const destination = join(folder, `${recipe.version}.json`);
  const temp = join(folder, `.publish-${randomUUID()}.tmp`);

  // A same-directory hard link makes a complete release visible in one step.
  // Unlike rename, it cannot replace an existing version, even in a race.
  const fd = openSync(temp, 'wx');
  try {
    try {
      writeFileSync(fd, JSON.stringify(recipe, null, 2) + '\n');
    } finally {
      closeSync(fd);
    }
    linkSync(temp, destination);
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    throw new Error(`${recipe.id}@${recipe.version} already exists. Publish a new version to make changes.`, { cause: error });
  } finally {
    unlinkSync(temp);
  }
  return recipe;
}

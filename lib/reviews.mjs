import { randomUUID } from 'node:crypto';
import {
  closeSync, linkSync, lstatSync, mkdirSync, openSync, readdirSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSmall } from './files.mjs';
import { listVersions } from './registry.mjs';

const REGISTRY = fileURLToPath(new URL('../registry', import.meta.url));
const FIELDS = ['workflow', 'reviewer', 'rating', 'text'];

// The handle names a file. It does not authenticate the author of a Git change.
export function validateReview(input) {
  if (!input || typeof input !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(input))) {
    throw new Error('Review must be a JSON object.');
  }
  for (const key of FIELDS) {
    const field = Object.getOwnPropertyDescriptor(input, key);
    if (!field?.enumerable || !Object.hasOwn(field, 'value')) {
      throw new Error('Review requires a plain JSON field named ' + key + '.');
    }
  }
  if (Reflect.ownKeys(input).length !== FIELDS.length) throw new Error('Review contains unexpected fields.');
  const { workflow, reviewer, rating } = input;
  const parts = typeof workflow === 'string' ? workflow.split('@') : [];
  const [id, version] = parts;
  if (parts.length !== 2 || id.length > 64 || !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(id) ||
      version.length > 50 || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version) ||
      !version.split('.').every(n => Number.isSafeInteger(Number(n)))) {
    throw new Error('Pin the workflow to an exact release such as clock-check@1.1.0.');
  }
  if (typeof reviewer !== 'string' || reviewer.length > 39 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(reviewer)) {
    throw new Error('Use a reviewer handle of 1–39 lowercase letters or digits with single internal hyphens.');
  }
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw new Error('Review rating must be an integer from 1 to 5.');
  }
  const notes = typeof input.text === 'string' ? input.text.replace(/\r\n?/g, '\n') : '';
  const text = notes.trim();
  if (!text || text.length > 600 || /[\p{Cc}\p{Cs}\p{Bidi_Control}\u2028\u2029]/u.test(notes.replaceAll('\n', ''))) {
    throw new Error('Review text must contain 1–600 characters without control characters.');
  }
  return { workflow, reviewer, rating, text };
}

function directory(path, create = false) {
  if (create) mkdirSync(path, { recursive: true });
  const entry = lstatSync(path, { throwIfNoEntry: false });
  if (!entry) return false;
  if (!entry.isDirectory()) throw new Error('Expected a review directory. Symlinks are not allowed.');
  return true;
}

function entries(path, files = false) {
  if (!directory(path)) return [];
  return readdirSync(path, { withFileTypes: true }).filter(entry => {
    if (entry.name.startsWith('.')) return false;
    if (entry.isFile() && !entry.name.endsWith('.json')) return false;
    if (files ? !entry.isFile() : !entry.isDirectory()) {
      throw new Error('Invalid review path ' + entry.name + '. Check the directory structure and remove symlinks.');
    }
    return true;
  });
}

function requireRelease(versions, id, version) {
  if (!versions.some(recipe => recipe.version === version)) {
    throw new Error('No published workflow matches ' + id + '@' + version + '.');
  }
}

export function listReviews(registryDir = REGISTRY, reviewDir = resolve(registryDir, '../reviews')) {
  const root = resolve(reviewDir);
  const reviews = [];
  for (const { name: id } of entries(root)) {
    const versions = listVersions(id, registryDir);
    for (const { name: version } of entries(join(root, id))) {
      requireRelease(versions, id, version);
      const folder = join(root, id, version);
      for (const { name } of entries(folder, true)) {
        try {
          const review = validateReview(JSON.parse(readSmall(join(folder, name))));
          if (review.workflow !== id + '@' + version || name !== review.reviewer + '.json') {
            throw new Error('Workflow and reviewer must match the review path.');
          }
          reviews.push(review);
        } catch (cause) {
          throw new Error('Invalid review ' + join(id, version, name) + '. ' + cause.message, { cause });
        }
      }
    }
  }
  return reviews.sort((a, b) => a.workflow.localeCompare(b.workflow, 'en', { numeric: true }) ||
    a.reviewer.localeCompare(b.reviewer, 'en'));
}

export function publishReview(input, registryDir = REGISTRY, reviewDir = resolve(registryDir, '../reviews')) {
  const review = validateReview(input);
  const [id, version] = review.workflow.split('@');
  requireRelease(listVersions(id, registryDir), id, version);
  const root = resolve(reviewDir);
  const folder = join(root, id, version);
  for (const path of [root, join(root, id), folder]) directory(path, true);
  const target = join(folder, review.reviewer + '.json');
  const temp = join(folder, '.publish-' + randomUUID() + '.tmp');

  // Publish complete JSON atomically without replacing a concurrent review.
  const fd = openSync(temp, 'wx');
  try {
    try {
      writeFileSync(fd, JSON.stringify(review, null, 2) + '\n');
    } finally {
      closeSync(fd);
    }
    linkSync(temp, target);
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    throw new Error('A review by ' + review.reviewer + ' already exists for ' + review.workflow + '.', { cause: error });
  } finally {
    unlinkSync(temp);
  }
  return review;
}

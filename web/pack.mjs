// Browser and Node share this contract. A pack carries inputs only. All derived
// values, including names in the inventory, come from the tools' own validators.
import { deviceSchema, validateDeviceCase } from './studio-case.mjs';
import { requireRecord, validateCase } from '../replay/model.mjs';
import { checkAddition, verifyPackage } from '../replay/casebook.mjs';
import { DEFAULT_CASE, validateCase as validateBench } from '../lab/bench.mjs';
import { validateRecipe } from './recipe.mjs';
import { DEFAULT_LINE, validateLine } from './line.mjs';
import { validateScenario } from './scheduler.mjs';

export const PACK_SCHEMA = 'qnx-hub/pack-v1';
export const MAX_ITEMS = 24;
export const MAX_BYTES = 256 * 1024;
const encoder = new TextEncoder();

async function checksum(value) {
  const bytes = encoder.encode(JSON.stringify(value));
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
}

function label(text, max, name, optional = false) {
  if (
    typeof text !== 'string' ||
    (!optional && !text) ||
    text.trim() !== text ||
    text.length > max ||
    /[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029]/u.test(optional ? text.replaceAll('\n', '') : text)
  ) {
    throw Error(`${name} must be plain text up to ${max} characters without surrounding spaces.`);
  }
  return text;
}

async function parseData(input) {
  if (!input || typeof input !== 'object') throw Error('Choose a JSON object exported from Hub.');
  const schema = Object.getOwnPropertyDescriptor(input, 'schema')?.value;
  switch (schema) {
    case 'qnx-hub/replay-v1':
      return { kind: 'replay', data: validateCase(input) };
    case deviceSchema:
      return { kind: 'device', data: validateDeviceCase(input) };
    case DEFAULT_CASE.schema:
      return { kind: 'bench', data: validateBench(input) };
    case DEFAULT_LINE.schema:
      return { kind: 'twin', data: validateLine(input) };
    case 'qnx-hub/scheduler/v1':
      return { kind: 'scheduler', data: validateScenario(input) };
    case undefined:
      if (Object.hasOwn(input, 'release')) return { kind: 'cases', data: await verifyPackage(input) };
      if (Object.hasOwn(input, 'steps')) return { kind: 'recipe', data: validateRecipe(input) };
  }
  throw Error('Unsupported input. Choose a recipe, Replay case, Casebook release or simulation scenario.');
}

export async function makeItem(input) {
  const item = await parseData(input);
  return { ...item, sha256: await checksum(item) };
}

function identity({ kind, data, sha256 }) {
  if (kind === 'cases') return `cases:${data.release.scenario.id}@${data.release.version}`;
  if (kind === 'recipe') return `recipe:${data.id}@${data.version}`;
  if (kind === 'replay') return 'replay:' + data.id;
  // A simulation has no release ID. Two variations belong together in a pack.
  return kind + ':' + sha256;
}

// Never overwrite an existing selection. Show the reason for each skipped
// file when mixing drafts. Use strict mode for received and exported packs.
export function mergeItems(existing, incoming, strict = false) {
  const items = [...existing];
  const skipped = [];
  for (const item of incoming) {
    const key = identity(item);
    const same = items.find((other) => identity(other) === key);
    try {
      if (same) {
        if (same.sha256 === item.sha256) throw Error('Duplicate item.');
        throw Error('Conflicting ID. Change the ID or version before adding it.');
      }
      if (item.kind === 'cases') {
        const rows = items.filter((other) => other.kind === 'cases').map((other) => ({ bundle: other.data }));
        checkAddition(rows, item.data);
      }
      if (items.length >= MAX_ITEMS) throw Error(`A pack can hold up to ${MAX_ITEMS} items.`);
      items.push(item);
    } catch (error) {
      const message = key.slice(0, 85) + ' — ' + error.message;
      if (strict) throw Error(message);
      skipped.push(message);
    }
  }
  return { items, skipped, added: items.length - existing.length };
}

async function verifyItem(input, i) {
  requireRecord(input, ['kind', 'data', 'sha256'], 'pack item');
  const item = await makeItem(input.data);
  if (input.kind !== item.kind || item.sha256 !== input.sha256) {
    throw Error(`Item ${i + 1} failed its checksum. Ask the sender for a fresh export.`);
  }
  return item;
}

export async function buildPack(draft) {
  requireRecord(draft, ['title', 'author', 'notes', 'items'], 'pack draft');
  const title = label(draft.title, 80, 'Project name');
  const author = label(draft.author, 64, 'Author');
  const notes = label(draft.notes, 500, 'Notes', true);
  const entries = draft.items;
  if (
    !Array.isArray(entries) ||
    Object.getPrototypeOf(entries) !== Array.prototype ||
    !entries.length ||
    entries.length > MAX_ITEMS ||
    Reflect.ownKeys(entries).length !== entries.length + 1
  ) {
    throw Error(`Choose 1 to ${MAX_ITEMS} items for the pack.`);
  }
  const list = Array.from({ length: entries.length }, (_, i) => {
    const descriptor = Object.getOwnPropertyDescriptor(entries, i);
    if (!descriptor?.enumerable || !Object.hasOwn(descriptor, 'value')) throw Error('Invalid pack list.');
    return descriptor.value;
  });
  const checked = await Promise.all(list.map(verifyItem));
  const { items } = mergeItems([], checked, true);
  const body = { schema: PACK_SCHEMA, title, author, notes, items };
  const pack = { ...body, sha256: await checksum(body) };
  if (encoder.encode(JSON.stringify(pack)).length > MAX_BYTES) throw Error('Pack exceeds 256 KiB.');
  return pack;
}

export async function verifyPack(input) {
  requireRecord(input, ['schema', 'title', 'author', 'notes', 'items', 'sha256'], 'project pack');
  if (input.schema !== PACK_SCHEMA) throw Error('Unknown project pack version.');
  const { title, author, notes, items, sha256 } = input;
  const pack = await buildPack({ title, author, notes, items });
  if (pack.sha256 !== sha256) throw Error('Pack checksum mismatch. Ask the sender for a fresh export.');
  return pack;
}

export async function readPayload(text) {
  if (typeof text !== 'string' || text.length > MAX_BYTES || encoder.encode(text).length > MAX_BYTES) {
    throw Error('Choose JSON files up to 256 KiB each.');
  }
  let input;
  try {
    input = JSON.parse(text);
  } catch {
    throw Error('Choose a valid JSON file.');
  }
  return input?.schema === PACK_SCHEMA ? verifyPack(input) : makeItem(input);
}

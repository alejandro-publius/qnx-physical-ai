// Shared by the browser and Node. Case files are data, never executable content.
import { requireRecord, validateCase } from './model.mjs';

export const MAX_SAVED = 60;
export const MAX_FILE = 32 * 1024;
export const MAX_STORAGE = 512 * 1024;
export const LICENSES = Object.freeze([
  'Unspecified',
  'MIT',
  'BSD-3-Clause',
  'Apache-2.0',
  'CC0-1.0',
  'CC-BY-4.0',
]);
const schema = 'qnx-hub/casebook-v1';
const encoder = new TextEncoder();

function label(value, max, name, optional = false) {
  const visible = name === 'Notes' && typeof value === 'string' ? value.replaceAll('\n', '') : value;
  if (
    typeof value !== 'string' ||
    (!optional && !value.trim()) ||
    value.length > max ||
    value !== value.trim() ||
    /[\p{Cc}\p{Cf}\p{Cs}]/u.test(visible)
  ) {
    throw Error(`${name} must be plain text up to ${max} characters with no surrounding whitespace.`);
  }
  return value;
}

function versionNumber(n) {
  if (!Number.isInteger(n) || n < 1 || n > 9999) throw Error('Version must be an integer from 1 to 9999.');
  return n;
}

function digest(value) {
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value))
    throw Error('Expected a SHA-256 fingerprint.');
  return value;
}

export function validateRelease(input) {
  requireRecord(
    input,
    ['schema', 'title', 'author', 'license', 'notes', 'scenario', 'version', 'parent'],
    'case release',
  );
  if (input.schema !== schema) throw Error('Unknown casebook schema.');
  const scenario = validateCase(input.scenario);
  const version = versionNumber(input.version);
  const title = label(input.title, 80, 'Title');
  const author = label(input.author, 60, 'Author');
  const notes = label(input.notes, 500, 'Notes', true);
  const license = input.license;
  if (!LICENSES.includes(license)) throw Error('Choose a supported license.');
  let parent = null;
  if (input.parent !== null) {
    requireRecord(input.parent, ['id', 'version', 'sha256'], 'parent reference');
    const { id } = validateCase({ ...scenario, id: input.parent.id });
    parent = { id, version: versionNumber(input.parent.version), sha256: digest(input.parent.sha256) };
  }
  if (version === 1 && parent?.id === scenario.id) throw Error('A fork needs a different case ID.');
  if (version > 1 && (parent?.id !== scenario.id || parent.version !== version - 1)) {
    throw Error('A new version must reference the previous release of the same case.');
  }
  return { schema, title, author, license, notes, scenario, version, parent };
}

// Stable key order comes from validateRelease. A hash checks consistency, not authorship.
export async function packageRelease(input) {
  const release = validateRelease(input);
  const bytes = await crypto.subtle.digest('SHA-256', encoder.encode(JSON.stringify(release)));
  const sha256 = Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, '0')).join('');
  return { release, sha256 };
}

export async function verifyPackage(input) {
  requireRecord(input, ['release', 'sha256'], 'casebook package');
  const result = await packageRelease(input.release);
  if (digest(input.sha256) !== result.sha256) throw Error('Fingerprint mismatch. Ask for a fresh export.');
  return result;
}

export function reference({ release, sha256 }) {
  return { id: release.scenario.id, version: release.version, sha256 };
}

const sameKey = (a, b) => a.id === b.id && a.version === b.version;

function checkLineage(child, candidate) {
  const parent = child.release.parent;
  if (parent && sameKey(parent, reference(candidate)) && parent.sha256 !== candidate.sha256) {
    throw Error('Parent fingerprint conflicts with another release in this casebook.');
  }
}

// A missing parent is allowed so a single file can stand on its own. Check both
// directions when another file arrives, including a parent imported later.
export function checkAddition(rows, bundle) {
  const key = reference(bundle);
  for (const { bundle: existing } of rows) {
    if (sameKey(reference(existing), key)) {
      if (existing.sha256 === key.sha256) throw Error('This release is already in your casebook.');
      throw Error('A different release already uses this ID and version. Fork with a new ID.');
    }
    checkLineage(bundle, existing);
    checkLineage(existing, bundle);
  }
}

export function serializeSaved(rows) {
  if (rows.length > MAX_SAVED)
    throw Error(`You can keep up to ${MAX_SAVED} releases. Export and remove one first.`);
  const json = JSON.stringify(rows);
  if (encoder.encode(json).length > MAX_STORAGE)
    throw Error('Your casebook is full. Export and remove a release first.');
  return json;
}

export async function readSaved(json, starters) {
  if (typeof json !== 'string' || encoder.encode(json).length > MAX_STORAGE)
    throw Error('Invalid casebook size.');
  const saved = JSON.parse(json);
  if (!Array.isArray(saved) || saved.length > MAX_SAVED) throw Error('Invalid release list.');
  const rows = [...starters];
  for (const item of saved) {
    requireRecord(item, ['source', 'bundle'], 'saved release');
    if (!['local', 'import'].includes(item.source)) throw Error('Unknown release source.');
    const bundle = await verifyPackage(item.bundle);
    checkAddition(rows, bundle);
    rows.push({ source: item.source, bundle });
  }
  return rows.slice(starters.length);
}

export function readEvents(text) {
  return text
    .trim()
    .split(/\r?\n/)
    .map((line, i) => {
      const parts = line.trim().split(/\s+/);
      if (parts.length !== 3 || !parts.every((n) => /^\d{1,3}$/.test(n))) {
        throw Error(`Line ${i + 1} needs three numbers separated by spaces.`);
      }
      const [generation, sequence, value] = parts.map(Number);
      return { generation, sequence, value };
    });
}

export async function starterRows() {
  const examples = [
    [
      'after-reconnect',
      'Late score after reconnect',
      'A delayed update reaches the scoreboard after a new connection takes over. The old score briefly replaces 12.',
      '1 1 7\n1 2 8\n2 1 10\n2 2 12\n1 3 9\n2 3 13\n2 3 15\n2 4 14',
    ],
    [
      'late-platform',
      'Train changes platform',
      'The station sign switches to platform 4. An old announcement for platform 8 comes in last.',
      '1 1 8\n2 1 4\n1 2 8',
    ],
    [
      'two-reconnects',
      'Two reconnects in a row',
      'Updates from two older sessions arrive out of order. The current reading should hold until the last event.',
      '1 5 18\n2 1 20\n3 1 22\n2 2 21\n1 6 19\n3 2 23',
    ],
    [
      'duplicate-message',
      'Repeat within one session',
      'A repeat carries a different value. Both implementations should keep the first value until a newer message arrives.',
      '1 1 30\n1 2 31\n1 2 95\n1 1 99\n1 3 32',
    ],
    [
      'clean-reset',
      'Clean sequence reset',
      'Check the boundary at sequence 999. A new session can start over at 1 and legitimately publish zero.',
      '1 998 97\n1 999 98\n2 1 0\n2 2 1',
    ],
  ];
  return Promise.all(
    examples.map(async ([id, title, notes, text]) => ({
      source: 'starter',
      bundle: await packageRelease({
        schema,
        title,
        author: 'QNX Hub contributors',
        license: 'MIT',
        notes,
        version: 1,
        parent: null,
        scenario: { schema: 'qnx-hub/replay-v1', id, events: readEvents(text) },
      }),
    })),
  );
}

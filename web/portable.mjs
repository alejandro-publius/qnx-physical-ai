// Only loaded by the standalone page. The trusted kit is compiled into the
// HTML at build time. User input never supplies file paths or workflow text.
import { validateCase } from '../replay/model.mjs';
import { validateRecipe, STEPS } from './recipe.mjs';

const encoder = new TextEncoder();
const json = (value) => JSON.stringify(value, null, 2) + '\n';
async function digestOf(text) {
  const hash = await crypto.subtle.digest('SHA-256', encoder.encode(text));
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
}
async function hashTable(files) {
  return Object.fromEntries(
    await Promise.all(
      Object.entries(files).map(async ([name, text]) => [name, await digestOf(text)]),
    ),
  );
}

export async function portableBundle(kit, recipe, target) {
  const data = validateRecipe(recipe);
  if (!['host', 'x86_64', 'aarch64le'].includes(target)) throw Error('Unknown target.');
  if (target === 'host' && data.steps.some((id) => STEPS[id].native))
    throw Error('These probes require a QNX target.');
  const files = { '.qnxhub/recipe.json': json(data), ...kit.payload };
  const lock = { schema: 1, target, sha256: await hashTable(files) };
  const digest = await digestOf(JSON.stringify(lock));
  files['.qnxhub/manifest.json'] = json({ ...lock, digest });
  const workflow = kit.outputs[target].replace('@DIGEST@', digest);
  files['.github/workflows/qnx-hub.yml'] = workflow;
  return { files, digest, workflow };
}

export async function portableReplay(kit, input, consumer) {
  if (!['scoreboard', 'platform'].includes(consumer)) throw Error('Unknown display.');
  const { guide, template } = kit.replay[consumer];
  const files = {
    '.qnx-replay/case.json': json(validateCase(input)),
    '.qnx-replay/README.md': guide,
    ...kit.code,
  };
  const sha256 = await hashTable(files);
  const manifest = json({ schema: 1, consumer, sha256 });
  const digest = await digestOf(manifest);
  files['.qnx-replay/manifest.json'] = manifest;
  const workflow = template
    .replace('@DIGEST@', digest)
    .replace('@CASE@', sha256['.qnx-replay/case.json']);
  files['.github/workflows/qnx-replay.yml'] = workflow;
  return { files, digest, workflow };
}

// Stored UTF-8 ZIP records matching lib/archive.mjs byte for byte.
function crc32(bytes) {
  let n = -1;
  for (const byte of bytes) {
    n ^= byte;
    for (let bit = 0; bit < 8; bit++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0);
  }
  return (n ^ -1) >>> 0;
}
function record(bytes) {
  const data = new DataView(new ArrayBuffer(bytes));
  return {
    buf: new Uint8Array(data.buffer),
    u16: (i, n) => data.setUint16(i, n, true),
    u32: (i, n) => data.setUint32(i, n, true),
  };
}
export function archive(files) {
  const paths = Object.keys(files).sort();
  if (!paths.length || paths.length > 100) throw Error('Invalid export size.');
  const contents = [],
    central = [];
  let offset = 0,
    size = 0;
  for (const path of paths) {
    if (
      !/^[.a-zA-Z0-9_/+-]{1,250}$/.test(path) ||
      path.split('/').some((part) => !part || part === '.' || part === '..')
    )
      throw Error('Invalid export path.');
    const body = encoder.encode(files[path]),
      name = encoder.encode(path);
    const local = record(30),
      index = record(46);
    local.u32(0, 0x04034b50);
    local.u16(4, 20);
    local.u16(6, 0x800);
    local.u16(12, 33);
    local.u32(14, crc32(body));
    local.u32(18, body.length);
    local.u32(22, body.length);
    local.u16(26, name.length);
    index.u32(0, 0x02014b50);
    index.u16(4, 0x0314);
    index.buf.set(local.buf.subarray(4), 6);
    index.u32(38, 0o100644 * 65536);
    index.u32(42, offset);
    contents.push(local.buf, name, body);
    central.push(index.buf, name);
    offset += 30 + name.length + body.length;
    size += 46 + name.length;
  }
  const end = record(22);
  end.u32(0, 0x06054b50);
  end.u16(8, paths.length);
  end.u16(10, paths.length);
  end.u32(12, size);
  end.u32(16, offset);
  return new Blob([...contents, ...central, end.buf], { type: 'application/zip' });
}

export async function offlineRequest(kit, path, body) {
  if (path === 'validate') return validateRecipe(body.recipe);
  if (path === 'catalog') return kit.catalog;
  if (path === 'history') return [];
  if (!['bundle', 'zip', 'replay/bundle', 'replay/zip'].includes(path))
    throw Error('Start the local Hub to use this feature.');
  const result = path.startsWith('replay/')
    ? await portableReplay(kit, body.scenario, body.consumer)
    : await portableBundle(kit, body.recipe, body.target);
  return path.endsWith('zip') ? archive(result.files) : result;
}

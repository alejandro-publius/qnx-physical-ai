// Verify contributed JSON at startup and build time. Nothing in packs/ runs.
import { lstatSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSmall } from '../lib/files.mjs';
import { MAX_BYTES, PACK_SCHEMA, readPayload } from '../web/pack.mjs';

const directory = fileURLToPath(new URL('../packs', import.meta.url));

export async function catalogPacks(root = directory) {
  const path = resolve(root);
  if (!lstatSync(path).isDirectory()) throw Error('Expected a pack directory without symlinks.');
  const packs = await verifiedCatalog(readdirSync(path), (name) => {
    const source = join(path, name);
    const stat = lstatSync(source);
    if (!stat.isFile() || stat.nlink !== 1)
      throw Error('Only regular pack files are allowed. Links and directories are forbidden.');
    return { size: stat.size, read: () => readSmall(source, MAX_BYTES) };
  });
  return [...packs.values()];
}

// Git snapshots and local directories share the same shelf invariants.
export async function verifiedCatalog(filenames, inspect) {
  const packs = new Map();
  const names = new Map();
  const contents = new Map();
  let total = 0;
  // Filename order is independent of locale and filesystem enumeration.
  for (const name of [...filenames].sort()) {
    try {
      const { size, read } = inspect(name);
      if (name === '.DS_Store') continue;
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*(?:\.pack)?\.json$/.test(name))
        throw Error('Use a lowercase hyphenated JSON filename.');
      total += size;
      if (packs.size >= 64 || total > 2 * 1024 * 1024) throw Error('Pack shelf exceeds 64 files or 2 MiB.');
      const pack = await readPayload(read());
      if (pack.schema !== PACK_SCHEMA) throw Error('Expected a full project pack.');
      const title = pack.title.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ');
      if (names.has(title)) throw Error('Duplicate title with ' + names.get(title) + '.');
      // A renamed pack or a different ordering still offers the same inputs.
      const key = pack.items
        .map((item) => item.sha256)
        .sort()
        .join(',');
      if (contents.has(key)) throw Error('Duplicate content with ' + contents.get(key) + '.');
      names.set(title, name);
      contents.set(key, name);
      packs.set(name, pack);
    } catch (error) {
      throw Error(`Invalid pack ${name}. ${error.message}`, { cause: error });
    }
  }
  return packs;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length !== 2) throw Error('Usage: node scripts/catalog-packs.mjs');
    const packs = await catalogPacks();
    for (const pack of packs) console.log(`${pack.sha256}  ${pack.title} (${pack.items.length} items)`);
    console.log(`Verified ${packs.length} shared packs.`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

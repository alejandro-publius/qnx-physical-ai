import { closeSync, constants, fstatSync, openSync, readSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { ports, indexUrl } from '../web/port-catalog.mjs';
import { matchPorts, PORT_LIMITS } from '../web/port-match.mjs';

const usage = 'Usage: node ports/inspect.mjs --arch x86_64|aarch64 [--json] [--strict] file ...';
const scope = 'Source references and package listings only. No installation or execution checked.';

function readSources(paths) {
  const { files, fileBytes, totalBytes, pathLength } = PORT_LIMITS;
  if (!paths.length || paths.length > files) throw Error('Choose 1 to ' + files + ' files.');
  const utf8 = new TextDecoder('utf-8', { fatal: true });
  const buffer = Buffer.allocUnsafe(fileBytes + 1);
  let remaining = totalBytes;
  return paths.map(path => {
    if (path.length > pathLength || !path.trim() || /[\x00-\x1f\x7f]/.test(path))
      throw Error('Invalid file path.');
    const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      if (!fstatSync(fd).isFile()) throw Error('Choose regular files only.');
      // One extra byte detects growth past either limit without reading the rest.
      const limit = Math.min(fileBytes, remaining);
      let size = 0;
      while (size <= limit) {
        const n = readSync(fd, buffer, size, limit + 1 - size, null);
        if (!n) break;
        size += n;
      }
      if (size > limit) throw Error('Limit exceeded. Use up to 1 MiB per file and 4 MiB total.');
      remaining -= size;
      return { path, text: utf8.decode(buffer.subarray(0, size)) };
    } finally {
      closeSync(fd);
    }
  });
}

function inspect() {
  const { values: { arch: targets = [], json, strict }, positionals } = parseArgs({
    allowPositionals: true,
    options: { arch: { type: 'string', multiple: true }, json: { type: 'boolean' }, strict: { type: 'boolean' } },
  });
  const [arch] = targets;
  if (targets.length !== 1 || !['x86_64', 'aarch64'].includes(arch))
    throw Error('Choose one QNX architecture.');
  const release = '8.0.3';
  const matches = matchPorts(readSources(positionals)).map(hit => {
    const port = ports.find(p => p.id === hit.id);
    const { name, revision, recipeUrl, packageName } = port;
    const version = port.packages[arch];
    const status = version === null ? 'unlisted' : version === revision ? 'match' : 'mismatch';
    return { ...hit, name, revision, recipeUrl, packageName, version, indexUrl: indexUrl(port, arch),
      status, check: 'node ports/check.mjs ' + hit.id };
  });
  if (json) {
    console.log(JSON.stringify({ release, arch, scope, matches }, null, 2));
  } else {
    console.log('QNX ' + release + ' ' + arch + ' · ' + scope);
    if (!matches.length) console.log('No recognized references.');
    for (const m of matches) {
      console.log('Reference', m.path + ':' + m.line, JSON.stringify(m.token), '·', m.name, '·', m.status);
      console.log('  Recipe', m.revision, '·', m.packageName, m.version ?? '(no listing)');
      console.log('  Host check:', m.check);
    }
  }
  if (strict && (!matches.length || matches.some(m => m.status !== 'match'))) process.exitCode = 1;
}

try {
  inspect();
} catch (error) {
  console.error(error.message + '\n' + usage);
  process.exitCode = 2;
}

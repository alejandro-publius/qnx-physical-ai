// Reproduce a public file match without cloning upstream into Hub. No network.
import { createHash } from 'node:crypto';
import { realpathSync, constants, openSync, fstatSync, readSync, closeSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { matchPorts } from '../web/port-match.mjs';
import { references } from '../web/port-references.mjs';

export function checkReference(record, bytes) {
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const blob = createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
  if (sha256 !== record.sha256 || blob !== record.blob)
    throw Error('The file differs from the recorded source. Use the exact file at ' + record.url);
  const hits = matchPorts([{ path:record.path, text:new TextDecoder('utf-8',{fatal:true}).decode(bytes) }]);
  if (!isDeepStrictEqual(hits.map(({id,line,token}) => ({id,line,token})),record.matches))
    throw Error('The file matches but the dependency results changed.');
  return hits;
}

function main([id, file, ...extra]) {
  if (!Object.hasOwn(references,id) || !file || extra.length)
    throw Error('Usage: node ports/reference.mjs <libpng|sqlite|curl|zlib> <file>');
  const record = references[id];
  const fd = openSync(file,constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = fstatSync(fd);
    if (!info.isFile() || info.size > 1048576) throw Error('Choose a regular file up to 1 MiB.');
    const bytes = Buffer.alloc(info.size + 1);
    let n = 0;
    while (n < bytes.length) {
      const count = readSync(fd,bytes,n,bytes.length-n,null);
      if (!count) break;
      n += count;
    }
    const hits = checkReference(record,bytes.subarray(0,n));
    console.log(record.label, record.path, '· verified blob', record.blob);
    for (const hit of hits) console.log(hit.line, hit.token, '→', hit.id);
  } finally { closeSync(fd); }
}

if (import.meta.main ?? (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url))) {
  try { main(process.argv.slice(2)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}

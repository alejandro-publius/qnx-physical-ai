// Only the five build rows and LF-normalized HUB-BEGIN to HUB-END section
// are distributed. The transcript digest covers that excerpt alone.
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { inspectGuest } from './check.mjs';

const nonce = 'eba1a26707abf633ef51c07d359ebfde';
const buildHash = 'fa4607a2d01a889f6ebff3f0462dba1eab0515dc76d4a71a1d810449d3edc9f7';
const transcriptHash = 'f453a6410ab8b9bec219ea7199c24001dbb2919fa0b7995c2340cc4fc336b4e1';

function pinned(name, hash) {
  const path = new URL('recording/' + name, import.meta.url);
  const info = lstatSync(path, { throwIfNoEntry: false });
  if (!info?.isFile() || info.size > 4096) throw Error('Missing or invalid recording file ' + name);
  const bytes = readFileSync(path);
  if (createHash('sha256').update(bytes).digest('hex') !== hash) throw Error('Recording changed at ' + name);
  return bytes;
}

export function recordedGuest() {
  const build = pinned('build.tsv', buildHash);
  const transcript = pinned('transcript.txt', transcriptHash);
  const { summary, files } = inspectGuest(nonce, build, transcript);
  if (summary.status !== 'verified' || summary.release !== '8.0.0' || summary.machine !== 'x86pc' ||
      summary.target !== 'qnx-x86_64') throw Error('Expected a complete QNX 8.0.0 x86_64 recording.');
  const reports = Object.fromEntries(summary.probes.map(({ id }) => [id, files[id + '.txt']]));
  return { summary, reports };
}

function main() {
  if (process.argv.length !== 2) throw Error('Usage: node ports/guest/recording.mjs');
  const { summary } = recordedGuest();
  const [control, ...libraries] = summary.probes;
  console.log('Recorded QNX ' + summary.release + ' x86_64 guest in QEMU · offline replay');
  const labels = { sqlite: 'SQLite', zlib: 'zlib', curl: 'libcurl', libpng: 'libpng' };
  for (const { id, version, cases } of libraries) console.log(labels[id], version, '·', cases, 'cases matched');
  const total = libraries.reduce((sum, probe) => sum + probe.cases, 0);
  console.log(total + '/' + total + ' library cases matched · separate control ' + control.status);
}

if (import.meta.main ?? (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url))) {
  try { main(); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}

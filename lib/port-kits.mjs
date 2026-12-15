import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { checkReport } from '../web/port-report.mjs';
import { ports, indexUrl } from '../web/port-catalog.mjs';
import { probeSources } from '../ports/check.mjs';
import { recordedGuest } from '../ports/guest/recording.mjs';
import { zip } from './archive.mjs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

function checkedReports(id, digest, reports) {
  const host = read('ports/' + id + '/host.txt');
  const qnx = reports[id];
  const hostRun = checkReport(id, digest, host, 'host');
  const guestRun = checkReport(id, digest, qnx, 'qnx-x86_64');
  return { host, qnx, hostRun, guestRun };
}

// Fixed results only. The browser compares the developer's files locally.
export function portBaselines() {
  const { reports } = recordedGuest();
  return [{ id: 'control', name: 'Runner control' }, ...ports].map(({ id, name }) => {
    const { digest } = probeSources(id);
    const { host, qnx } = checkedReports(id, digest, reports);
    return { id, name, digest, host, qnx };
  });
}

// Only a fixed catalog entry can be exported. No local checkout path or user
// input is accepted as a filename. Third-party libraries stay on the user's OS.
export function portKit(id) {
  const p = ports.find(port => port.id === id);
  if (!p) throw Error('Unknown library.');
  const { runner, probe, digest } = probeSources(id);
  const { host, qnx, hostRun, guestRun } = checkedReports(id, digest, recordedGuest().reports);
  const row = (label, file, run) => `| [${label}](ports/${id}/${file}.txt) | ${run.system} ${run.release} ${run.arch} | ${run.version} | ${run.rows.length} |`;
  const notes = [
    '# ' + p.name + ' test kit', '',
    p.description, '',
    '## Recheck both recorded runs', '',
    '| Report | System and architecture | ' + p.name + ' runtime version | Cases passed |',
    '| --- | --- | --- | ---: |',
    row('Host', 'host', hostRun),
    row('QEMU guest', 'qnx', guestRun), '',
    'Both runs used the bundled probe. The versions come from the libraries loaded during each run. ' +
      'The recipe and package listings below may refer to different builds.', '',
    'Run these checks from the extracted folder with Node.js 22.14 or newer. They work offline without a compiler or SDK.', '',
    '~~~sh',
    'node ports/check.mjs ' + id + ' --verify ports/' + id + '/host.txt --require host',
    'node ports/check.mjs ' + id + ' --verify ports/' + id + '/qnx.txt --require qnx-x86_64',
    '~~~', '',
    '## Run a new host test', '',
    'On macOS or Linux, use a C11 compiler and matching library headers. ' +
      'The libpng check also uses pkg-config. The example runs locally and needs no network access.', '',
    '~~~sh',
    'node ports/check.mjs ' + id + ' > run.txt',
    'node ports/check.mjs ' + id + ' --verify run.txt --require host',
    '~~~', '',
    'See [the C example](ports/' + id + '/README.md) for dependencies and expected behavior.', '',
    '## Check a QNX 8.0 target', '',
    'Use a host with a configured QNX SDP 8 environment. Supply matching target headers and libraries through ' +
      'the SDK or set QNX_PORT_PREFIX to a prefix with include and lib directories. Select x86_64 or aarch64.', '',
    '~~~sh', 'node ports/check.mjs ' + id + ' --build-qnx x86_64 ' + id + '-check', '~~~', '',
    'Copy the new executable to your matching QNX target with its runtime libraries available. Run it there.', '',
    '~~~sh', './' + id + '-check > result.txt', '~~~', '',
    'Bring only result.txt back to the host and check it in the library page or the terminal.', '',
    '~~~sh', 'node ports/check.mjs ' + id + ' --verify result.txt --require qnx-x86_64', '~~~', '',
    'For an AArch64 target, use aarch64 and qnx-aarch64. Cross-compilation alone establishes no runtime result. ' +
      'The text check compares the source digest, declared target and every expected output. ' +
      'It cannot authenticate the machine, the operator or the origin of a library. Review the text before sharing it.', '',
    '## Sources', '',
    'This kit contains original MIT-licensed tests. It includes no upstream library, operating system or SDK. ' +
      'Review the upstream terms for versions or components you redistribute.', '',
    '- [' + p.name + '](' + p.upstream + ') and [upstream terms](' + p.licenseUrl + ')',
    '- [' + p.consumer + ' ' + p.tag + '](' + p.sourceUrl + ') uses the library. ' +
      'This is a source reference, with no claim of endorsement or deployment on QNX.',
    '- [QNX port recipe](' + p.recipeUrl + '), [x86_64 index](' + indexUrl(p,'x86_64') + ') and ' +
      '[AArch64 index](' + indexUrl(p,'aarch64') + ')', '',
    'The source identifier is SHA-256 over runner.c, a zero byte and probe.c with LF line endings. ' +
      'It does not identify the linked library binary. Check the runtime version in the returned text.', '',
  ].join('\n');
  const files = {
    'README.md': notes, 'LICENSE': read('LICENSE'),
    'ports/check.mjs': read('ports/check.mjs'), 'web/port-report.mjs': read('web/port-report.mjs'),
    'ports/runner.c': runner, ['ports/' + id + '/probe.c']: probe,
    ['ports/' + id + '/README.md']: read('ports/' + id + '/README.md'),
    ['ports/' + id + '/host.txt']: host, ['ports/' + id + '/qnx.txt']: qnx,
  };
  files.SHA256SUMS = Object.keys(files).sort().map(path => hash(files[path]) + '  ' + path + '\n').join('');
  const bytes = zip(files);
  return { digest, probe, host, qnx, archive: bytes.toString('base64'), sha256: hash(bytes) };
}

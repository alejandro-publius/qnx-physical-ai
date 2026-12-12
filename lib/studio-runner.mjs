// The studio CLI supplies the reviewed recorders, headers and pinned sample bytes.
// The build never launches the binaries. Verification never launches a process.
import { isUtf8 } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  closeSync, constants, fstatSync, lstatSync, mkdirSync, mkdtempSync, openSync,
  readdirSync, readSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ids = ['climate', 'keypad', 'matrix', 'light'];
const programs = [...ids, 'run.sh'];
const outputs = ['build.sha256', 'system.txt', ...ids.map(id => id + '.json')];
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const sums = (files, names) => names.map(name => sha(files[name]) + '  ' + name + '\n').join('');
const fail = message => { throw new Error(message); };

function checkInputs(target, sourceSha256) {
  if (!['host', 'x86_64', 'aarch64le'].includes(target)) fail('Expected host, x86_64 or aarch64le.');
  if (typeof sourceSha256 !== 'string' || !/^[0-9a-f]{64}$/.test(sourceSha256)) fail('Expected a source SHA-256.');
}

function read(path, limit) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || !stat.size || stat.size > limit) fail('Expected a nonempty regular file within the size limit at ' + path);
    const bytes = Buffer.alloc(stat.size + 1);
    if (readSync(fd, bytes) !== stat.size) fail('File size changed while reading ' + path);
    return bytes.subarray(0, stat.size);
  } finally { closeSync(fd); }
}

// All substitutions are fixed filenames, an allowlisted target or a hex digest. No shell
// command, option or path comes from the manifest or a returned recording.
function script(target, sourceSha256) {
  return `#!/bin/sh
# QNX Hub Studio sources ${sourceSha256}
set -eu
umask 077
export LC_ALL=C
target='${target}'
fail() { printf 'Studio: %s\\n' "$1" >&2; exit 2; }
[ "$#" -eq 0 ] || fail 'Run sh run.sh without arguments.'

system=$(uname -s)
release=$(uname -r)
case "$target/$system" in
    host/Linux|host/Darwin) processor=$(uname -m) ;;
    x86_64/QNX|aarch64le/QNX)
        case "$release" in
            *[!0-9.]*|*..*|*.) fail 'Invalid QNX release.' ;;
            8.[0-9]*) ;;
            *) fail 'Expected QNX OS 8.' ;;
        esac
        processor=$(uname -p)
        case "$target/$processor" in
            x86_64/x86_64|x86_64/amd64|aarch64le/aarch64le|aarch64le/aarch64|aarch64le/arm64) ;;
            *) fail 'Unexpected processor.' ;;
        esac ;;
    *) fail 'Operating system differs from the selected target.' ;;
esac

if command -v sha256sum >/dev/null 2>&1; then
    checksum() { sha256sum "$1"; }
elif command -v shasum >/dev/null 2>&1; then
    checksum() { shasum -a 256 "$1"; }
elif command -v openssl >/dev/null 2>&1; then
    checksum() { openssl dgst -sha256 -r "$1"; }
else
    fail 'Need sha256sum, shasum or openssl with SHA-256.'
fi
hash() {
    [ -f "$1" ] && [ ! -L "$1" ] || fail "Expected a regular file at $1."
    line=$(checksum "$1") || fail "Cannot hash $1."
    value=\${line%% *}
    case "$value" in *[!0-9a-f]*) fail 'Invalid SHA-256 output.' ;; esac
    [ "\${#value}" = 64 ] || fail 'Incomplete SHA-256 output.'
    printf '%s\\n' "$value"
}
record() {
    for file in "$@"; do
        sum=$(hash "$file") || exit 2
        printf '%s  %s\\n' "$sum" "$file"
    done
}

mkdir results || fail 'Use a fresh writable copy without a results directory.'
record ${programs.join(' ')} > results/build.sha256
expected=$(hash SHA256SUMS)
build=$(hash results/build.sha256)
[ "$build" = "$expected" ] || fail 'Build SHA-256 mismatch. Restore the prepared files.'
printf 'buildSha256 %s\\n' "$build"
printf '%s\\n' "$system" "$release" "$processor" > results/system.txt
for id in ${ids.join(' ')}; do
    "./$id" > "results/$id.json" || fail "Study failed for $id."
done

cd ./results
record ${outputs.join(' ')} > SHA256SUMS
results=$(hash SHA256SUMS)
printf 'resultsSha256 %s\\n' "$results"
`;
}

const nativeGuard = `#if !defined(__QNX__) || __QNX__ < 800 || __QNX__ >= 900
#error Expected QNX SDP 8
#endif
_Static_assert(sizeof(void *) == 8, "Expected a 64-bit target");
`;

function compile(dir, files, target) {
  mkdirSync(dir, { mode: 0o700 });
  const host = target === 'host';
  if (!Object.hasOwn(files, 'record.c') || !Object.hasOwn(files, 'sample.c')) fail('Missing recorder or sample.');
  for (const [name, source] of Object.entries(files)) {
    if (!/^(?:record\.c|sample\.c|[a-zA-Z0-9_-]+\.h)$/.test(name) || typeof source !== 'string') {
      fail('Invalid studio source file.');
    }
    const guard = !host && name === 'record.c' ? nativeGuard : '';
    writeFileSync(join(dir, name), guard + source, { flag: 'wx', mode: 0o600 });
  }
  const flags = host ? [] : ['-Vgcc_nto' + target, '-D_QNX_SOURCE'];
  execFileSync(host ? 'cc' : 'qcc', [
    ...flags, '-std=c11', '-O2', '-Wall', '-Wextra', '-Werror', '-I.', 'record.c', '-lm', '-o', 'check',
  ], { cwd: dir, timeout: 90_000, killSignal: 'SIGKILL', stdio: ['ignore', 2, 2] });
  const binary = read(join(dir, 'check'), 16 * 1024 * 1024);
  if (!host) {
    // ELF64 little-endian executable or PIE, with the requested e_machine.
    const machine = target === 'x86_64' ? 62 : 183;
    if (binary.length < 64 || binary.subarray(0, 6).toString('hex') !== '7f454c460201' ||
        ![2, 3].includes(binary.readUInt16LE(16)) || binary.readUInt16LE(18) !== machine) {
      fail('Expected a 64-bit ' + target + ' ELF executable.');
    }
  }
  return binary;
}

export function prepareRunner(inputs, target, outDir, sourceSha256) {
  checkInputs(target, sourceSha256);
  if (lstatSync(outDir, { throwIfNoEntry: false })) fail('Use a new build directory.');
  if (target === 'host') {
    if (!['darwin', 'linux'].includes(process.platform)) fail('Use a Linux or macOS host.');
  } else if (process.platform !== 'linux' || !process.env.QNX_HOST?.trim() || !process.env.QNX_TARGET?.trim()) {
    fail('Source a licensed QNX SDP 8 environment on Linux before building for QNX.');
  }
  const sources = new Map(inputs.map(({ id, files }) => [id, files]));
  if (inputs.length !== ids.length || !ids.every(id => sources.has(id))) fail('Expected one input per study.');
  const work = mkdtempSync(join(tmpdir(), 'studio-build-'));
  try {
    const payload = { 'run.sh': script(target, sourceSha256) };
    for (const id of ids) payload[id] = compile(join(work, id), sources.get(id), target);
    const checksums = sums(payload, programs);
    mkdirSync(outDir, { mode: 0o700 });
    for (const name of programs) {
      writeFileSync(join(outDir, name), payload[name], { flag: 'wx', mode: ids.includes(name) ? 0o700 : 0o600 });
    }
    writeFileSync(join(outDir, 'SHA256SUMS'), checksums, { flag: 'wx', mode: 0o600 });
    return { target, buildSha256: sha(checksums) };
  } finally { rmSync(work, { recursive: true, force: true }); }
}

function identity(target, text) {
  const [system, release, processor, ...tail] = text.split('\n');
  const cpus = target === 'x86_64' ? ['x86_64', 'amd64'] : ['aarch64le', 'aarch64', 'arm64'];
  if (tail.length !== 1 || tail[0] !== '' || !/^[A-Za-z0-9_.+-]{1,256}$/.test(release) ||
      (target === 'host' ? !['Linux', 'Darwin'].includes(system) || !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(processor)
        : system !== 'QNX' || !/^8(?:\.\d+)+$/.test(release) || !cpus.includes(processor))) {
    fail('Invalid system identity for ' + target);
  }
  return { system, release, processor };
}

export function verifyRunner(dir, target, buildSha256, resultsSha256, sourceSha256) {
  checkInputs(target, sourceSha256);
  if (!lstatSync(dir).isDirectory()) fail('Expected a results directory without symlinks.');
  const names = readdirSync(dir);
  if (names.length !== outputs.length + 1 || names.some(name => ![...outputs, 'SHA256SUMS'].includes(name))) {
    fail('Missing or unexpected files in results.');
  }
  const files = {};
  for (const name of names) {
    const bytes = read(join(dir, name), name.endsWith('.json') ? 100 * 1024 : 1024);
    if (!isUtf8(bytes) || bytes.includes(0)) fail('Expected UTF-8 text in ' + name);
    files[name] = bytes.toString('utf8');
  }
  const checksums = sums(files, outputs);
  if (files.SHA256SUMS !== checksums || sha(checksums) !== resultsSha256) fail('Results SHA-256 mismatch.');
  const built = files['build.sha256'];
  if (sha(built) !== buildSha256) fail('Build SHA-256 mismatch.');
  const lines = built.split('\n');
  if (lines.pop() !== '' || lines.length !== programs.length || !programs.every((name, index) => {
    const hash = lines[index].slice(0, 64);
    return /^[0-9a-f]{64}$/.test(hash) && lines[index].slice(64) === '  ' + name &&
      (name !== 'run.sh' || hash === sha(script(target, sourceSha256)));
  })) fail('Build differs from the selected runner, target or sources.');

  const info = identity(target, files['system.txt']);
  const studies = {};
  for (const id of ids) {
    const study = JSON.parse(files[id + '.json']);
    if (!study || typeof study !== 'object' || Array.isArray(study)) fail('Expected a JSON object for ' + id);
    studies[id] = study;
  }
  return { ...info, buildSha256, resultsSha256, studies };
}

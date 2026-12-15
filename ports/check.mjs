// Runs only the probe in a trusted checkout. Verifying a text file never
// invokes a compiler, executes its contents or modifies the checkout.
import { realpathSync, readFileSync, mkdtempSync, writeFileSync, rmSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { resolve, join } from 'node:path';
import { checkReport, reportLimit } from '../web/port-report.mjs';

const libs = Object.freeze({
  control: [],
  sqlite: ['-lsqlite3'], zlib: ['-lz'], curl: ['-lcurl'], libpng: ['-lpng', '-lz'],
});
const variants = Object.freeze({ x86_64: 'gcc_ntox86_64', aarch64: 'gcc_ntoaarch64le' });
const usage = 'Usage: node ports/check.mjs <sqlite|zlib|curl|libpng|control> ' +
  '[--verify result.txt [--require host|qnx-x86_64|qnx-aarch64] | --build-qnx x86_64|aarch64 output-file]';
const read = name => readFileSync(new URL(name, import.meta.url), 'utf8').replaceAll('\r\n', '\n');

export function probeSources(id) {
  if (!Object.hasOwn(libs, id)) throw Error(usage);
  const runner = read('runner.c'), probe = read(id + '/probe.c');
  const digest = createHash('sha256').update(runner).update('\0').update(probe).digest('hex');
  return { runner, probe, digest };
}

function buildQnx(dir, arch, flags, libraries, digest) {
  // Match the guest builder. qcc drivers differ in how they quote string defines.
  writeFileSync(join(dir, 'build.c'), '#define HUB_SOURCE_SHA256 "' + digest + '"\n#include "runner.c"\n');
  const { QNX_PORT_PREFIX: prefix, QNX_TARGET: target } = process.env;
  const args = ['-V' + variants[arch], '-D_QNX_SOURCE', ...flags];
  const link = [...libraries];
  if (prefix) {
    args.push('-I' + resolve(prefix, 'include'));
    link.unshift('-L' + resolve(prefix, 'lib'));
  }
  if (link.includes('-lpng')) {
    const roots = [prefix && resolve(prefix, 'include'), target && resolve(target, 'usr/include')];
    for (const root of roots.filter(Boolean)) {
      const versioned = join(root, 'libpng16');
      if (statSync(join(versioned, 'png.h'), { throwIfNoEntry: false })?.isFile()) {
        args.push('-I' + versioned);
        break;
      }
      if (statSync(join(root, 'png.h'), { throwIfNoEntry: false })?.isFile()) break;
    }
  }
  const qcc = () => spawnSync('qcc', [...args, 'build.c', '-o', 'probe', ...link],
    { cwd: dir, timeout: 60000, encoding: 'utf8' });
  let result = qcc();
  if (result.status > 0 && link.includes('-lpng') &&
      /(?:cannot find|library not found for) -lpng(?=[:\s]|$)/.test(result.stdout + '\n' + result.stderr)) {
    link[link.indexOf('-lpng')] = '-lpng16';
    result = qcc();
  }
  if (result.error) throw result.error;
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.status !== 0) throw Error(result.stdout.trim() || 'QNX compilation failed.');
}

function compile(id, arch, outputPath) {
  const { runner, probe, digest } = probeSources(id);
  const dir = mkdtempSync(join(tmpdir(), 'hub-port-'));
  try {
    writeFileSync(join(dir, 'runner.c'), runner);
    writeFileSync(join(dir, 'probe.c'), probe);
    const flags = ['-std=c11', '-O2', '-Wall', '-Wextra', '-Werror'];
    const binary = join(dir, 'probe');
    if (arch) {
      buildQnx(dir, arch, flags, libs[id], digest);
      // Building a binary is not evidence of a run.
      writeFileSync(outputPath, readFileSync(binary), { flag: 'wx', mode: 0o700 });
      console.log('Built ' + id + ' for QNX 8 ' + arch + '. Run it on the target to collect a result.');
      return;
    }
    flags.push('-DHUB_SOURCE_SHA256="' + digest + '"');
    let link = libs[id];
    if (id === 'libpng') {
      // Ask the local installation, never host pkg-config during a cross build.
      const pkg = opt => execFileSync('pkg-config', [opt, 'libpng'], { encoding: 'utf8', timeout: 10000 })
        .trim().split(/\s+/).filter(Boolean);
      flags.push(...pkg('--cflags'));
      link = pkg('--libs');
    }
    execFileSync('cc', [...flags, 'runner.c', '-o', 'probe', ...link],
      { cwd: dir, timeout: 60000, stdio: ['ignore', 'pipe', 'inherit'] });
    const text = execFileSync(binary, [], { cwd: dir, encoding: 'utf8', timeout: 15000,
      maxBuffer: reportLimit, stdio: ['ignore', 'pipe', 'inherit'] });
    checkReport(id, digest, text, 'host');
    process.stdout.write(text);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function main([id, ...args]) {
  if (!Object.hasOwn(libs, id)) throw Error(usage);
  if (!args.length) return compile(id);
  if (args[0] === '--build-qnx' && args.length === 3 && Object.hasOwn(variants, args[1]))
    return compile(id, args[1], args[2]);
  if (args[0] !== '--verify' || !(args.length === 2 ||
      (args.length === 4 && args[2] === '--require' && ['host','qnx-aarch64','qnx-x86_64'].includes(args[3]))))
    throw Error(usage);
  const file = statSync(args[1]);
  if (!file.isFile() || file.size > reportLimit) throw Error('Choose a plain text result up to 4 KiB.');
  const result = checkReport(id, probeSources(id).digest, readFileSync(args[1], 'utf8'), args[3]);
  console.log(result.id, result.version, result.system, result.release, result.arch,
    '· ' + result.rows.length + ' cases matched · source', result.source);
}

if (import.meta.main ?? (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url))) {
  try { main(process.argv.slice(2)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}

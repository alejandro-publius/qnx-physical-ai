// The same entry point works in the checkout and the source-only ZIP.
// No path, command or compiler argument comes from a returned file.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  closeSync, constants, fstatSync, lstatSync, mkdirSync, mkdtempSync, openSync,
  readFileSync, readdirSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { zip } from './archive.mjs';
import { createReport } from './evidence.mjs';
import { encodeCase, evaluate, validateCase } from '../replay/model.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const consumers = ['scoreboard', 'platform'];
const programs = ['probes', ...consumers];
const buildFiles = [...programs, 'events.txt', 'run.sh'];
const outputFiles = [
  'build.sha256', 'system.txt', 'probes.json',
  ...consumers.flatMap(id => [id + '-legacy.txt', id + '-fixed.txt']),
];
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const digest = value => /^[0-9a-f]{64}$/.test(value);
const entries = (keys, fn) => Object.fromEntries(keys.map(key => [key, fn(key)]));
const sums = (files, keys) => keys.map(key => sha(files[key]) + '  ' + key + '\n').join('');
const fail = message => { throw new Error(message); };

function read(path, limit) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || !stat.size || stat.size > limit) fail('Expected a nonempty regular file within the size limit at ' + path);
    const bytes = readFileSync(fd);
    if (bytes.length !== stat.size) fail('File size changed while reading ' + path);
    return bytes;
  } finally { closeSync(fd); }
}

function text(dir, path) {
  let prefix = dir;
  for (const part of path.split('/').slice(0, -1)) {
    prefix = join(prefix, part);
    if (!lstatSync(prefix).isDirectory()) fail('Invalid source directory at ' + prefix);
  }
  const bytes = read(join(dir, path), 128 * 1024);
  const value = bytes.toString('utf8');
  if (bytes.includes(0) || !bytes.equals(Buffer.from(value))) fail('Expected UTF-8 text at ' + path);
  return value;
}

export function fieldKit(target) {
  if (!['host', 'x86_64', 'aarch64le'].includes(target)) fail('Expected host, x86_64 or aarch64le.');
  const id = target === 'host' ? 'posix-baseline' : 'board-bringup';
  const recipePath = 'registry/' + id + '/1.0.0.json';
  const paths = [
    'LICENSE', 'docs/field-kit.md', 'scripts/field-kit.mjs', 'lib/field-kit.mjs', 'lib/archive.mjs',
    'lib/evidence.mjs', 'field/run.sh', 'runtime/probes.c', recipePath,
    'replay/late-score.json', 'replay/model.mjs', 'replay/transport.h',
    ...consumers.map(name => 'replay/' + name + '.c'),
  ];
  const files = entries(paths, path => text(root, path));
  const recipe = JSON.parse(files[recipePath]);
  const steps = 'clock,mutex,pipe,shm' + (target === 'host' ? '' : ',ipc,pulse');
  const samples = target === 'host' ? 500 : 200;
  if (recipe.id !== id || recipe.version !== '1.0.0' || recipe.samples !== samples ||
      JSON.stringify(recipe.steps) !== JSON.stringify(steps.split(','))) fail('Unexpected field recipe.');
  const scenario = validateCase(JSON.parse(files['replay/late-score.json']));
  files['README.md'] = '# QNX Hub field kit for ' + target + '\n\n' +
    'Read [the offline instructions](docs/field-kit.md) before running any code. ' +
    'Keep the original ZIP SHA-256 for the check and build commands.\n';
  const manifest = {
    schema: 'qnx-hub/field-kit-v1', target, recipe: id + '@1.0.0', scenario: scenario.id,
    sha256: entries(Object.keys(files), name => sha(files[name])),
  };
  files['manifest.json'] = JSON.stringify(manifest, null, 2) + '\n';
  const archive = zip(files);
  const zipSha256 = sha(archive);
  // All substitutions are constants, allowlisted targets or a hex digest.
  const inputs = {
    'events.txt': encodeCase(scenario),
    'run.sh': files['field/run.sh'].replace('@ZIP@', zipSha256).replace('@TARGET@', target)
      .replace('@STEPS@', steps).replace('@SAMPLES@', String(samples)),
  };
  return { files, archive, zipSha256, recipe, scenario, inputs };
}

export function checkKit(target, expected) {
  const kit = fieldKit(target);
  if (kit.zipSha256 !== expected) fail('Field ZIP SHA-256 mismatch. Check the reviewed kit and target.');
  for (const path of ['manifest.json', 'README.md']) {
    if (text(root, path) !== kit.files[path]) fail('Unexpected kit ' + path);
  }
  return kit;
}

function compile(kit, target, dir) {
  const host = target === 'host';
  if (host && !['darwin', 'linux'].includes(process.platform)) fail('Use a Linux or macOS host.');
  if (!host && (process.platform !== 'linux' || !process.env.QNX_HOST?.trim() || !process.env.QNX_TARGET?.trim())) {
    fail('Source a licensed QNX SDP 8 environment on Linux before building for QNX.');
  }
  const compiler = host ? 'cc' : 'qcc';
  const flags = host ? [] : ['-Vgcc_nto' + target];
  const libs = host ? ['-pthread'] : [];
  if (host && process.platform === 'linux') libs.push('-lrt');
  const guard = host ? '' : `#if !defined(__QNX__) || __QNX__ < 800 || __QNX__ >= 900
#error Expected QNX SDP 8
#endif
_Static_assert(sizeof(void *) == 8, "Expected a 64-bit target");
`;
  const write = (name, body) => writeFileSync(join(dir, name), body, { flag: 'wx', mode: 0o600 });
  write('transport.h', kit.files['replay/transport.h']);
  return entries(programs, name => {
    const source = name + '.c';
    write(source, guard + kit.files[(name === 'probes' ? 'runtime/' : 'replay/') + source]);
    execFileSync(compiler, [...flags, '-std=c11', '-O2', '-Wall', '-Wextra', source, '-o', name, ...libs], {
      cwd: dir, timeout: 90_000, killSignal: 'SIGKILL', stdio: ['ignore', 'inherit', 'inherit'],
    });
    const binary = read(join(dir, name), 16 * 1024 * 1024);
    if (!host) {
      // ELF64 little endian, executable or PIE, selected e_machine.
      const machine = target === 'x86_64' ? 62 : 183;
      if (binary.length < 64 || binary.subarray(0, 6).toString('hex') !== '7f454c460201' ||
          ![2, 3].includes(binary.readUInt16LE(16)) || binary.readUInt16LE(18) !== machine) {
        fail('Expected a 64-bit ' + target + ' ELF executable for ' + name);
      }
    }
    return binary;
  });
}

export function buildKit(target, out, expected) {
  const kit = checkKit(target, expected);
  if (lstatSync(out, { throwIfNoEntry: false })) fail('Use a new build directory.');
  const work = mkdtempSync(join(tmpdir(), 'field-build-'));
  try {
    const payload = { ...compile(kit, target, work), ...kit.inputs };
    const checksums = sums(payload, buildFiles);
    mkdirSync(out, { mode: 0o700 });
    for (const name of buildFiles) {
      writeFileSync(join(out, name), payload[name], { flag: 'wx', mode: programs.includes(name) ? 0o700 : 0o600 });
    }
    writeFileSync(join(out, 'SHA256SUMS'), checksums, { flag: 'wx', mode: 0o600 });
    return { target, zipSha256: kit.zipSha256, buildSha256: sha(checksums) };
  } finally { rmSync(work, { recursive: true, force: true }); }
}

function identity(target, data) {
  const [system, release, processor, ...tail] = data.split('\n');
  const native = target !== 'host';
  const cpus = target === 'x86_64' ? ['x86_64', 'amd64'] : ['aarch64le', 'aarch64', 'arm64'];
  if (tail.length !== 1 || tail[0] !== '' || !/^[A-Za-z0-9_.+-]{1,256}$/.test(release) ||
      (native ? system !== 'QNX' || !/^8(?:\.\d+)+$/.test(release) || !cpus.includes(processor)
        : !['Linux', 'Darwin'].includes(system) || !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(processor))) {
    fail('Invalid system identity for ' + target);
  }
  return { system, release, processor };
}

function replay(scenario, raw) {
  const rows = raw.split('\n');
  if (rows.pop() !== '' || !rows.every(row => /^(0|[1-9][0-9]?)$/.test(row))) fail('Invalid replay output.');
  return evaluate(scenario, rows.map(Number));
}

export function verifyResults(target, dir, buildSha256, expected) {
  const kit = fieldKit(target);
  if (!lstatSync(dir).isDirectory()) fail('Expected a results directory without symlinks.');
  const names = readdirSync(dir);
  if (names.length !== outputFiles.length + 1 || names.some(name => ![...outputFiles, 'SHA256SUMS'].includes(name))) {
    fail('Missing or unexpected files in results.');
  }
  const outputs = entries(outputFiles, path => text(dir, path));
  const checksums = sums(outputs, outputFiles);
  const resultsSha256 = sha(checksums);
  if (checksums !== text(dir, 'SHA256SUMS') || (expected !== undefined && resultsSha256 !== expected)) {
    fail('Results SHA-256 mismatch.');
  }
  const built = outputs['build.sha256'];
  if (sha(built) !== buildSha256) fail('Build SHA-256 mismatch.');
  const rows = built.split('\n');
  if (rows.pop() !== '' || rows.length !== buildFiles.length || !buildFiles.every((name, i) => {
    const hash = rows[i].slice(0, 64);
    return digest(hash) && rows[i].slice(64) === '  ' + name &&
      (programs.includes(name) || hash === sha(kit.inputs[name]));
  })) fail('Build differs from the selected kit or target.');

  const info = identity(target, outputs['system.txt']);
  const raw = JSON.parse(outputs['probes.json']);
  if (outputs['probes.json'] !== JSON.stringify(raw) + '\n') fail('Noncanonical probe output.');
  const probes = createReport(raw, kit.recipe, kit.zipSha256);
  if (probes.target !== target || probes.system !== info.system ||
      probes.arch !== (target === 'host' ? info.processor : target)) fail('Probe identity mismatch.');
  const replays = consumers.map(consumer => {
    const legacy = replay(kit.scenario, outputs[consumer + '-legacy.txt']);
    const fixed = replay(kit.scenario, outputs[consumer + '-fixed.txt']);
    const reproduced = legacy.firstMismatch === 5 && legacy.actual.join(',') === '7,8,10,12,9,13,13,14';
    return { consumer, reproduced, legacy, fixed };
  });
  const passed = probes.passed && replays.every(pair => pair.reproduced && pair.fixed.passed);
  return {
    schema: 'qnx-hub/field-results-v1', target, status: passed ? 'pass' : 'fail',
    scope: target === 'host' ? 'Host C only. No QNX execution.' : 'QNX reported by the target. Origin unauthenticated.',
    zipSha256: kit.zipSha256, buildSha256, resultsSha256, ...info,
    recipe: probes.recipeId + '@' + probes.version, samples: probes.samples, probes: probes.results,
    scenario: kit.scenario.id, replays,
  };
}

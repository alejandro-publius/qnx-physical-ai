import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { samples, variants, sha, pins, read, cases, patches, inputs, verify } from './matrix.mjs';
import { editCaller } from './policy.mjs';

function put(path, text) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

function prepare(dir, native, token) {
  const { sources, digest } = inputs();
  // Apply the exact exported patches to disposable copies. Never write to a checkout.
  const tree = join(dir, 'tree');
  const filePath = file => join(tree, ...pins[file].raw.split('/').slice(3));
  for (const [file, source] of Object.entries(sources))
    if (file !== 'upstream.c') put(filePath(file), source);
  // --stage may be inside this repository. Prevent Git from resolving the
  // paths against a parent checkout, which can silently skip every hunk.
  const env = { PATH: process.env.PATH, GIT_CEILING_DIRECTORIES: dir, LC_ALL: 'C' };
  for (const patch of patches)
    execFileSync('git', ['apply', '--whitespace=nowarn', '-'],
      { input: read(patch), cwd: tree, env, timeout: 5000 });
  const after = file => readFileSync(filePath(file), 'utf8');
  if (sha(after('pr3.c')) !== 'bc99d0c6e5101d54e2a43c0e2e887403e0f5f47d5de037bccfce14edc1ae7cf7')
    throw Error('Unexpected library edit');
  for (const {file,id} of samples)
    if (id !== 8 && editCaller(sources[file]) !== after(file)) throw Error('Unexpected caller edit: ' + file);
  const defs = sources['rpi_i2c.h'].match(/^#define I2C_(?:SUCCESS|ERROR_[A-Z_]+) -?\d+$/gm);
  if (defs.length !== 5) throw Error('Unexpected return codes');
  put(join(dir, 'rpi_i2c.h'), '#pragma once\n' + defs.join('\n') + '\n');
  put(join(dir, 'sys/neutrino.h'), '/* No Neutrino API is called by these samples. */\n');
  put(join(dir, 'bench.c'), read('bench.c'));
  const build = ['set -eu', 'mkdir -p bin'];
  const compiler = native ? 'qcc -Vgcc_ntox86_64 -D_QNX_SOURCE' : 'cc';
  const unique = new Map(), programs = new Map();
  for (const variant of variants) {
    const library = variant === 'upstream' ? sources['upstream.c'] :
      ['pr3','clients'].includes(variant) ? sources['pr3.c'] : after('pr3.c');
    const cleanup = library.match(/int smbus_cleanup\(unsigned bus_number\)\n\{[^]*?\n\}/)[0];
    const helpers = library.slice(library.indexOf('#define I2C_FILENAME_FORMAT'),
      library.indexOf('int smbus_read_byte_data')) + cleanup + '\n';
    for (const { id, file } of samples) {
      const chosen = id === 8 ? variant === 'checked' : ['clients','direct','checked'].includes(variant);
      const choose = key => chosen ? after(key) : sources[key];
      const files = { 'helpers.inc': helpers, 'program.c': choose(file) };
      if (id === 8) for (const f of ['pca9685.h','pca9685.c']) files[f] = choose(f);
      // Identical inputs share a binary. Each observation still starts a new process.
      const key = sha(JSON.stringify([id,files]));
      if (!unique.has(key)) {
        const name = 'case' + unique.size;
        unique.set(key,name);
        for (const [part, data] of Object.entries(files)) put(join(dir,name,part), data);
        build.push(compiler + ' -std=c11 -O2 -Wall -DCLIENT=' + id + ' -I. -I' + name +
          ' bench.c -o bin/hub-' + name);
      }
      programs.set(variant + id, unique.get(key));
    }
  }
  const prefix = native ? '/system/bin/hub-' : './bin/hub-';
  const run = ['echo "HUB-I2C ' + token + ' ' + digest + '"',
    'echo "$(uname -s) $(uname -r) $(uname ' + (native ? '-p' : '-m') + ')"',
    'observe() {',
    '  result=$("' + prefix + '$1" "$2" "$3" 2>&1 >/dev/null)',
    '  code=$?',
    '  echo "$4 $result $code"',
    '}'];
  for (const { variant, id, mode, close } of cases()) {
    run.push('observe ' + programs.get(variant + id) + ' ' + Number(close === 'failed') +
      ' ' + Number(mode === 'os') + ' "' + [variant,id,mode,close].join(' ') + '"');
  }
  run.push('echo "HUB-END ' + token + '"');
  put(join(dir, 'build.sh'), build.join('\n') + '\n');
  put(join(dir, 'observe.sh'), run.join('\n') + '\n');
  rmSync(tree, { recursive:true });
  return unique.size;
}

export function runHost() {
  const dir = mkdtempSync(join(tmpdir(), 'hub-i2c-'));
  try {
    prepare(dir,false,'local');
    const options = { cwd:dir, timeout:60000, encoding:'utf8', maxBuffer:256*1024 };
    execFileSync('/bin/sh', ['build.sh'], options);
    const log = execFileSync('/bin/sh', ['observe.sh'], options);
    verify(log);
    return log;
  } finally {
    rmSync(dir, {recursive:true,force:true});
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [mode, arg, token] = process.argv.slice(2);
  if (!mode) process.stdout.write(runHost());
  else if (mode === '--stage' && arg && !token) {
    const dir = resolve(arg);
    mkdirSync(dir, {mode:0o700});
    const nonce = randomBytes(16).toString('hex');
    prepare(dir,true,nonce);
    console.log(nonce);
  } else if (mode === '--save-guest' && arg && token) {
    const log = readFileSync(arg,'utf8').replaceAll('\r','');
    verify(log, 'qnx', token);
    // Retain only the bounded evidence block, never unrelated console output.
    const block = log.slice(log.indexOf('HUB-I2C ' + token),log.indexOf('HUB-END ' + token) + 8 + token.length);
    verify(block, 'qnx', token);
    const dir = dirname(resolve(arg));
    const temp = join(dir, 'verified.json');
    writeFileSync(temp, JSON.stringify({ token, block }), { mode:0o600, flag:'wx' });
    renameSync(temp, join(dir,'..','latest.json'));
  } else if ((mode === '--verify' && arg && !token) || (mode === '--guest' && arg && token)) {
    const log = readFileSync(arg,'utf8');
    const { platform, rows } = verify(log, mode==='--guest'?'qnx':'host', token);
    console.log(platform, rows.length + ' observations checked');
    for (const variant of variants) {
      const faults = rows.filter(r=>r.variant===variant && r.close==='failed' && r.mode==='os');
      console.log(variant, faults.filter(r=>r.result==='reported').length + '/7 reported');
    }
  } else throw Error('Use run.mjs [--verify LOG | --stage NEW_FOLDER | --guest SERIAL_LOG BOOT_ID]');
}

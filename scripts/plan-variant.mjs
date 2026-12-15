// Identify one source by bytes. Only the temporary mirror is ever patched.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { identify, read, readPins } from './compare-copies.mjs';

const usage = [
  'Usage: node scripts/plan-variant.mjs FILE [--patch NEW.patch]',
  'Save a new file with --patch proposed.patch or omit --patch to print the diff to stdout.',
  'Choose one exact uotta, qehack or cuhack library file from docs/variant-pins.json.',
  'Requires Git. Check the proposal against a clean downstream checkout before use.',
  'Exit 0 for a verified proposal, 1 for unsupported bytes, 2 for an input, output or verification error.',
].join('\n');
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const pairHash = 'e6c3ee24f12b28cb9fabeac4c9cbd4016e9973f98ce40e9089f5cd0b92345d4b';

// The local filename never chooses the destination. Pin both the destination
// and the complete expected file after the recovery and cleanup edits.
const plans = {
  uotta: { path: 'rpi_i2c/rpi_i2c.c', result: 'a50a4b2c6e0109163c8c508cfcd033ac981f8f10b743ee332a6d5c2b56407099' },
  qehack: { path: 'version2/src/lib_i2c.c', result: '4a521b70248aca161a2b6913aef51ab07877790d088da8a49ca6ec0ab1a7a354' },
  cuhack: { path: 'libs/rpi_i2c/rpi_i2c.c', result: '9b1eacb99ae303c154ba9d1a79044de4e4a2df1135dd6ad6fc5dabd779b1341c' },
};

function proposal(id) {
  const pair = read(new URL('../twins/bench/i2c/recovery/pair.patch', import.meta.url));
  if (sha256(pair) !== pairHash) throw Error();
  const patch = pair.toString('utf8').replaceAll('common/rpi_i2c/rpi_i2c.c', plans[id].path);
  // cuHack ends at the closing brace, without the two blank context lines.
  if (id === 'cuhack') return patch.replace('@@ -288,7 +293,7 @@', '@@ -288,5 +293,5 @@').replace(/ \n \n$/, '');
  return patch;
}

function verify(bytes, patch, plan) {
  const temp = mkdtempSync(join(tmpdir(), 'hub-variant-'));
  try {
    const cwd = realpathSync(temp);
    const file = join(cwd, plan.path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, bytes, { flag: 'wx', mode: 0o600 });
    const apply = (...flags) => execFileSync('git', ['apply', '--whitespace=error', ...flags, '-'], {
      cwd, input: patch, stdio: 'pipe', timeout: 10000,
      env: { PATH: process.env.PATH, LC_ALL: 'C', GIT_CEILING_DIRECTORIES: dirname(cwd),
        GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
    });
    apply('--check');
    apply();
    if (sha256(read(file)) !== plan.result) throw Error();
    apply('--reverse');
    if (!read(file).equals(bytes)) throw Error();
  } finally { rmSync(temp, { recursive: true, force: true }); }
}

function main(args) {
  if (args.length === 1 && args[0] === '--help') return console.log(usage);
  const [file, option, output] = args;
  const save = args.length === 3 && option === '--patch' && output && !output.startsWith('-');
  if (!file || file.startsWith('-') || (args.length !== 1 && !save)) {
    console.error(usage);
    process.exitCode = 2;
    return;
  }
  const bytes = read(file);
  const pins = readPins();
  const { id } = identify(bytes, pins);
  if (!Object.hasOwn(plans, id)) {
    console.error('No patch. Expected an exact uotta, qehack or cuhack library file.');
    process.exitCode = 1;
    return;
  }
  const plan = plans[id];
  if (pins.find(pin => pin.id === id).path !== plan.path) throw Error();
  const patch = proposal(id);
  verify(bytes, patch, plan);
  if (!save) return process.stdout.write(patch);
  try { writeFileSync(output, patch, { flag: 'wx', mode: 0o600 }); }
  catch {
    console.error('Could not create a patch file. Choose an unused path in a writable directory.');
    process.exitCode = 2;
  }
}

try { main(process.argv.slice(2)); }
catch {
  console.error('No patch. Check the regular file (up to 256 KiB), reference pins, bundled patch and Git installation.');
  process.exitCode = 2;
}

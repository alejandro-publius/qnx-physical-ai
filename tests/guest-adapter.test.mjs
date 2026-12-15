import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { probeSources } from '../ports/check.mjs';
import { checkReport } from '../web/port-report.mjs';

const guest = fileURLToPath(new URL('../ports/guest/', import.meta.url));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

test('the control host sample records one delivery and cannot count as a guest run', () => {
  const text = readFileSync(new URL('../ports/control/host.txt', import.meta.url), 'utf8');
  const { digest } = probeSources('control');
  const verify = report => checkReport('control', digest, report, 'host');
  assert.deepEqual(verify(text).rows, [{ case: 'publish', status: 'ok', delivered: '1', duplicate: '0' }]);
  assert.throws(() => verify(text.replace('duplicate=0', 'duplicate=1')), /Unexpected result/);
  assert.throws(() => checkReport('control', digest, text, 'qnx-x86_64'), /Expected qnx-x86_64/);
});

// Keep the shell's HOME, SDK and files in one disposable directory. The Mac
// launcher is only exercised up to rejection, with no launcher helper present.
function stage(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'hub-adapter-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const path = name => join(root, name);
  const read = name => readFileSync(path(name), 'utf8');
  const env = { HOME: root, MAC_QNX: path('absent'), PATH: path('tools') + ':/usr/bin:/bin', PYTHONNOUSERSITE: '1' };
  const options = { cwd: root, timeout: 15000, env, encoding: 'utf8' };
  execFileSync(process.execPath, [join(guest, 'check.mjs'), 'stage', root], options);
  function run(script, ...args) {
    const result = spawnSync('/bin/bash', [join(guest, script), ...args], options);
    assert.ifError(result.error);
    assert.equal(result.signal, null);
    return result;
  }
  return { root, path, read, run };
}

function mockSdk({ root, path }) {
  for (const name of ['tools', 'qnx800', 'target/x86_64/usr/lib', 'target/x86_64/lib'])
    mkdirSync(path(name), { recursive: true });
  // Keep the selected Python interpreter without passing the user's PATH to the builder.
  const python = execFileSync('python3', ['-I', '-S', '-c', 'import sys; print(sys.executable)'], {
    cwd: root, env: { HOME: root, PATH: process.env.PATH }, encoding: 'utf8', timeout: 10000,
  });
  symlinkSync(python.trim(), path('tools/python3'));
  writeFileSync(path('qnx800/qnxsdp-env.sh'), 'export QNX_TARGET="$HOME/target"\n');
  const tool = (name, body) => writeFileSync(path('tools/' + name), '#!/bin/bash\nset -eu\n' + body + '\n', { mode: 0o700 });
  tool('qcc', `
[[ "$1" = -Vgcc_ntox86_64 ]]
while [[ $1 != -o ]]; do shift; done
case "$2" in
  *-control) [[ $# = 2 ]] ;;
  *-zlib) echo 'fatal error: zlib.h: No such file or directory' >&2; exit 1 ;;
  *-libpng) if [[ $3 != -lpng16 ]]; then echo 'cannot find -lpng' >&2; exit 1; fi ;;
esac
echo "mock $2" > "$2"`);
  tool('file', 'echo "ELF 64-bit x86-64 (mock)"');
  tool('ntox86_64-readelf', `
[[ $1 = -d ]]
needed() { echo "0x1 (NEEDED) Shared library: [$1]"; }
needed libc.so.6
needed ldqnx-64.so.2
case "$2" in
  *-sqlite) needed libsqlite3.so.0 ;;
  *-curl) needed libcurl.so.4 ;;
  *libcurl.so.4) needed libssl.so.3 ;;
  *-libpng) needed libpng16.so.16 ;;
  *libpng16.so.16) needed libz.so.1 ;;
esac`);
  for (const name of ['libsqlite3.so.0', 'libcurl.so.4', 'libpng16.so.16'])
    writeFileSync(path('target/x86_64/usr/lib/' + name), 'mock');
  writeFileSync(path('target/x86_64/lib/libz.so.1'), 'mock');
  // A real file outside the target must not satisfy a transitive dependency.
  writeFileSync(path('libssl.so.3'), 'wrong target');
  symlinkSync(path('libssl.so.3'), path('target/x86_64/lib/libssl.so.3'));
  tool('mkqnximage', `
if [[ $1 = --type=qemu ]]; then
  mkdir -p output/build
  cat > output/build/startup.sh <<'START'
echo "---> Starting Networking"
# start_net.sh Starting sshd /system/bin/sshd qconn
echo "---> Starting misc"
START
else
  [[ $1 = --build ]]
  echo mock > output/ifs.bin
  echo mock > output/disk-qemu.vmdk
fi`);
  // Compare the actual bytes so the mock also works on Macs without sha256sum.
  tool('sha256sum', 'if [[ $1 = --check ]]; then cmp "$2" output/build/startup.sh; else cat "$1"; fi');
  return tool;
}

test('the image builder packages only runnable programs and their target libraries', t => {
  const job = stage(t);
  mockSdk(job);
  const { read, path } = job;
  const build = job.run('build.sh');
  assert.equal(build.status, 0, build.stderr + build.stdout);
  assert.match(build.stdout, /Missing QNX x86_64 runtime library libssl\.so\.3/);
  const built = ['control', 'sqlite', 'libpng'];
  const reasons = { zlib: 'missing-header', curl: 'missing-dependency' };
  const rows = ['control', 'sqlite', 'zlib', 'curl', 'libpng'].map(id => {
    const result = reasons[id] ? ['unavailable', '-', reasons[id]] : ['built', sha(read('bin/hub-port-' + id)), 'ok'];
    return [id, probeSources(id).digest, ...result].join('\t');
  });
  assert.equal(read('build.tsv'), rows.join('\n') + '\n');
  const files = read('local/snippets/system_files.custom');
  const entry = (dest, source = dest) => '[perms=555] ' + dest + '=' + path(source);
  assert.deepEqual(files.trimEnd().split('\n').sort(), [
    ...built.map(id => entry('bin/hub-port-' + id)),
    '[type=dir perms=755] hub-libs',
    entry('hub-libs/libsqlite3.so.0', 'target/x86_64/usr/lib/libsqlite3.so.0'),
    entry('hub-libs/libpng16.so.16', 'target/x86_64/usr/lib/libpng16.so.16'),
    entry('hub-libs/libz.so.1', 'target/x86_64/lib/libz.so.1'),
  ].sort());
  const commands = read('local/snippets/post_start.custom');
  assert.match(commands, /export LD_LIBRARY_PATH=\/system\/hub-libs:/);
  const nonce = read('src/nonce.txt').trim();
  assert.deepEqual(commands.split('\n').filter(line => /HUB-|^\/system\//.test(line)), [
    'echo HUB-BEGIN ' + nonce,
    ...built.flatMap(id => ['echo HUB-PROBE ' + id + ' BEGIN', '/system/bin/hub-port-' + id + ' 2>&1',
      'echo HUB-PROBE ' + id + ' END $?']),
    'echo HUB-END ' + nonce,
  ]);
  assert.equal(read('output/build/startup.sh'), 'echo "HUB-SERIAL-ONLY-v1"\necho "---> Starting misc"\n');
  assert.ok(!existsSync(path('serial.log')));
});

test('an unfamiliar networking block stops repacking the generated image', t => {
  const job = stage(t);
  const tool = mockSdk(job);
  tool('mkqnximage', `
mkdir -p output/build
cat > output/build/startup.sh <<'START'
echo "---> Starting Networking"
new_network_command
echo "---> Starting misc"
START`);
  const result = job.run('build.sh');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Unexpected network startup block/);
  assert.match(job.read('output/build/startup.sh'), /new_network_command/);
  assert.ok(!existsSync(job.path('startup.sha256')));
});

test('both adapters reject modified control code before building or using a VM', t => {
  const job = stage(t);
  const { root, run, path, read } = job;
  const preflight = pattern => {
    const result = run('mac.sh', root);
    assert.equal(result.status, 2);
    assert.match(result.stderr, pattern);
  };
  preflight(/matching preconfigured/);
  const probe = path('src/control/probe.c');
  writeFileSync(probe, 'changed');
  preflight(/Unexpected staged source for control/);
  mockSdk(job);
  const result = run('build.sh');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Changed sources for control/);
  assert.ok(!existsSync(path('bin/hub-port-control')));
  assert.ok(!existsSync(path('build.tsv')));
  rmSync(probe);
  symlinkSync(path('src/control/runner.c'), probe);
  preflight(/Expected regular file src\/control\/probe\.c/);
  writeFileSync(path('build.log'), 'keep');
  preflight(/fresh job directory/);
  assert.equal(read('build.log'), 'keep');
});

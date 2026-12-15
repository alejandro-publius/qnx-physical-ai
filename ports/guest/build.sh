#!/bin/bash
# Linux SDK container only. The caller has extracted the allowlisted sources
# and this script into a new, private /vm volume and changed directory there.
set -eo pipefail
umask 077
source "$HOME/qnx800/qnxsdp-env.sh" >/dev/null
set -u
export LC_ALL=C
mkdir bin
mkdir -p local/snippets
python3 -u <<'PY'
import hashlib
import os
from pathlib import Path
import re
import shutil
import subprocess

target = Path(os.environ['QNX_TARGET']).resolve()
arch = target / 'x86_64'
libdirs = [arch / suffix for suffix in ('lib', 'usr/lib', 'usr/local/lib')]
tools = ('ntox86_64-readelf', 'ntox86_64-objdump', 'readelf', 'objdump')
inspector = next((tool for tool in tools if shutil.which(tool)), None)
if not inspector:
    raise SystemExit('No ELF dependency inspector in the SDK environment.')
nonce = Path('src/nonce.txt').read_text().strip()
if not re.fullmatch('[0-9a-f]{32}', nonce):
    raise SystemExit('Invalid boot ID.')

# Follow the actual ELF dependencies, including indirect dependencies of
# libcurl and libpng. Never search the build host for runtime libraries.
def dependencies(binary):
    pending = [binary]
    found = {}
    while pending:
        path = pending.pop()
        info = subprocess.check_output(['file', '-b', path], text=True)
        if not re.search('ELF 64-bit.*x86-64', info):
            raise ValueError(f'Unexpected target file {path.name}')
        flag = '-d' if inspector.endswith('readelf') else '-p'
        table = subprocess.check_output([inspector, flag, path], text=True)
        for entry in re.finditer(r'\(NEEDED\)[^\n]*\[([^]]+)\]|^\s*NEEDED\s+(\S+)', table, re.M):
            name = entry[1] or entry[2]
            # The system image already supplies its loader and C runtime.
            if name in found or re.fullmatch(r'(libc|ldqnx[-0-9]*)\.so[.0-9]*', name):
                continue
            if not re.fullmatch(r'lib[\w.+-]+\.so[.0-9]*', name):
                raise ValueError(f'Unexpected dependency {name}')
            library = next(((d / name).resolve() for d in libdirs if (d / name).is_file()), None)
            if not library or not library.is_relative_to(arch):
                raise ValueError(f'Missing QNX x86_64 runtime library {name}')
            found[name] = library
            pending.append(library)
    return found

links = {'control': [], 'sqlite': ['-lsqlite3'], 'zlib': ['-lz'],
         'curl': ['-lcurl'], 'libpng': ['-lpng', '-lz']}
files, libraries, commands = [], {}, ['(', 'set +e', 'echo', f'echo HUB-BEGIN {nonce}']
rows = []
for name, libs in links.items():
    src = Path('src') / name
    digest = hashlib.sha256((src / 'runner.c').read_bytes() + b'\0' + (src / 'probe.c').read_bytes()).hexdigest()
    if digest != (src / 'digest.txt').read_text().strip():
        raise SystemExit(f'Changed sources for {name}')
    # A tiny wrapper avoids qcc driver differences in quoting string defines.
    unit = src / 'build.c'
    unit.write_text(f'#define HUB_SOURCE_SHA256 "{digest}"\n#include "runner.c"\n')
    binary = Path('bin') / ('hub-port-' + name)
    flags = ['qcc', '-Vgcc_ntox86_64', '-D_QNX_SOURCE', '-std=c11', '-O2', '-Wall', '-Wextra']
    if name == 'libpng' and (target / 'usr/include/libpng16/png.h').is_file():
        flags += ['-I' + str(target / 'usr/include/libpng16')]
    print(f'Compiling {name} for QNX x86_64')
    cmd = flags + [str(unit), '-o', str(binary)]
    result = subprocess.run(cmd + libs, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    if name == 'libpng' and result.returncode and 'cannot find -lpng' in result.stdout:
        result = subprocess.run(cmd + ['-lpng16', '-lz'], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    if result.stdout:
        print(result.stdout)
    if result.returncode:
        reason = 'compile-failed'
        if re.search(r'\.h: No such file|\.h. file not found', result.stdout):
            reason = 'missing-header'
        elif re.search(r'cannot find -l|library not found for -l', result.stdout):
            reason = 'missing-library'
        rows.append([name, digest, 'unavailable', '-', reason])
        continue
    try:
        libraries.update(dependencies(binary))
    except (ValueError, subprocess.CalledProcessError) as error:
        print(f'{name} dependency check failed: {error}')
        rows.append([name, digest, 'unavailable', '-', 'missing-dependency'])
        continue
    rows.append([name, digest, 'built', hashlib.sha256(binary.read_bytes()).hexdigest(), 'ok'])
    files.append(f'[perms=555] {binary}={binary.absolute()}')
    commands += [f'echo HUB-PROBE {name} BEGIN', f'/system/{binary} 2>&1', f'echo HUB-PROBE {name} END $?']

if libraries:
    files.append('[type=dir perms=755] hub-libs')
    for soname, path in sorted(libraries.items()):
        files.append(f'[perms=555] hub-libs/{soname}={path}')
    commands.insert(2, 'export LD_LIBRARY_PATH=/system/hub-libs:${LD_LIBRARY_PATH:-/system/lib}')
commands += [f'echo HUB-END {nonce}', ')']
Path('build.tsv').write_text(''.join('\t'.join(row) + '\n' for row in rows))
Path('local/snippets/system_files.custom').write_text('\n'.join(files) + '\n')
Path('local/snippets/post_start.custom').write_text('\n'.join(commands) + '\n')
PY
grep -q $'\tbuilt\t' build.tsv || exit 0

# Match the private Mac-QNX image flow. Only edit generated files on the
# disposable volume. Reject unexpected startup layouts before booting.
mkqnximage --type=qemu --arch=x86_64 --hostname=hub8 --graphics=no --noprompt --ssh-ident=none --build
script=output/build/startup.sh
python3 - "$script" <<'PY'
from pathlib import Path
import sys

path = Path(sys.argv[1])
text = path.read_text()
start, end = 'echo "---> Starting Networking"', 'echo "---> Starting misc"'
if text.count(start) != 1 or text.count(end) != 1 or text.index(start) >= text.index(end):
    raise SystemExit('Unrecognized QNX startup layout.')
section = text[text.index(start):text.index(end)]
if not all(item in section for item in ('start_net.sh', 'Starting sshd', '/system/bin/sshd', 'qconn')):
    raise SystemExit('Unexpected network startup block.')
path.write_text(text.replace(section, 'echo "HUB-SERIAL-ONLY-v1"\n'))
PY
bash -n "$script"
sha256sum "$script" > startup.sha256
mkqnximage --build
sha256sum --check startup.sha256
test -s output/ifs.bin && test -s output/disk-qemu.vmdk

#!/usr/bin/env bash
# Disposable Linux directory with the licensed QNX 8 SDP environment loaded.
set -euo pipefail
umask 077
export LC_ALL=C
root=$(cd -P "$(dirname "$0")/../../.." && pwd)
[[ $# = 2 && $1 = x86_64 && $2 =~ ^[a-f0-9]{32}$ ]]
[[ ! -e local && ! -e bin && ! -e output && "$PWD" != *[[:space:]]* ]]
run=$2
mkdir -p bin local/snippets
probe=tools/pulse-guard/mutations/test.c
(
    cd "$root"
    sha256sum "$probe" trace/examples/fifo/src/bridge.c
) > source.sha256
source=$(sha256sum source.sha256 | cut -c1-64)
qcc -Vgcc_ntox86_64 -std=c11 -O2 -Wall -Wextra -Werror -DHUB_REQUIRE_QNX \
    "-DHUB_SOURCE=\"$source\"" "$root/$probe" -o bin/mutations
file bin/mutations | grep 'ELF 64-bit.*x86-64'
sha256sum bin/mutations > program.sha256
program=$(cut -c1-64 program.sha256)
printf '[perms=555] bin/hub-mutations=%s/bin/mutations\n' "$PWD" > local/snippets/system_files.custom
cat > local/snippets/post_start.custom <<EOF
(
echo
echo HUB-$run-BEGIN
uname -s
uname -r
uname -p
echo HUB-MUTATIONS-ELF-$program
/system/bin/hub-mutations $run || exit 1
echo HUB-$run-END
) || echo HUB-$run-FAILED
EOF
/bin/sh -n local/snippets/post_start.custom
bash "$root/tools/qnx-guest/image.sh" x86_64
sha256sum --check program.sha256
sha256sum source.sha256 program.sha256 output/ifs.bin output/disk-qemu.vmdk > image.sha256
cat output/build/qemu_options

#!/usr/bin/env bash
# Run in a new directory with the QNX 8 SDP environment loaded.
# Usage: bash REPO/tools/pulse-guard/target/build.sh ARCH RUNID
set -euo pipefail
umask 077
export LC_ALL=C
root=$(cd -P "$(dirname "$0")/../../.." && pwd)
arch=${1:?Choose x86_64 or aarch64le}
run=${2:?Provide 32 lower-case hex digits}
[[ $run =~ ^[a-f0-9]{32}$ && ! -e output && ! -e local && ! -e bin ]]
case "$arch" in
    x86_64) cpu=x86-64 ;;
    aarch64le) cpu=aarch64 ;;
    *) exit 2 ;;
esac
mkdir -p bin local/snippets
probe=tools/pulse-guard/sweep.c
bridge=trace/examples/fifo/src/bridge.c
(
    cd "$root"
    sha256sum "$probe" "$bridge"
) > source.sha256
source_id=$(sha256sum source.sha256 | cut -c1-64)
qcc "-Vgcc_nto$arch" -std=c11 -O2 -Wall -Wextra -Werror -DHUB_REQUIRE_QNX \
    "-DHUB_SOURCE=\"$source_id\"" "$root/$probe" -o bin/sweep
file bin/sweep | grep "ELF 64-bit.*$cpu"
sha256sum bin/sweep > program.sha256
program=$(cut -c1-64 program.sha256)
printf '[perms=555] bin/hub-sweep=%s/bin/sweep\n' "$PWD" > local/snippets/system_files.custom
cat > local/snippets/post_start.custom <<EOF
(
echo
echo HUB-$run-BEGIN
uname -s
uname -r
uname -p
echo HUB-SWEEP-ELF-$program
/system/bin/hub-sweep --repeat $run || exit 1
echo HUB-$run-END
) || echo HUB-$run-FAILED
EOF
/bin/sh -n local/snippets/post_start.custom
bash "$root/tools/qnx-guest/image.sh" "$arch"
sha256sum --check program.sha256
sha256sum source.sha256 program.sha256 output/ifs.bin output/disk-qemu.vmdk > image.sha256
cat output/build/qemu_options

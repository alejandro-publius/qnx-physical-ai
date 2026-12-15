#!/usr/bin/env bash
# Run in a new directory with the QNX 8 SDP environment loaded.
set -euo pipefail
umask 077
export LC_ALL=C
root=$(cd -P "$(dirname "$0")/../../.." && pwd)
arch=$1
run=$2
[[ $arch = x86_64 && $run =~ ^[a-f0-9]{32}$ && ! -e bin && ! -e local && ! -e output ]]
mkdir -p bin local/snippets
(
    cd "$root"
    sha256sum runtime/probes.c tools/probe-matrix/driver.c
) > source.sha256
flags=(-Vgcc_ntox86_64 -std=c11 -O2 -Wall -Wextra)
qcc "${flags[@]}" "$root/runtime/probes.c" -o bin/probes
qcc "${flags[@]}" -Werror "$root/tools/probe-matrix/driver.c" -o bin/driver
for name in probes driver; do
    file "bin/$name" | grep -q 'ELF 64-bit.*x86-64'
    printf '[perms=555] bin/hub-%s=%s/bin/%s\n' "$name" "$PWD" "$name"
done > local/snippets/system_files.custom
sha256sum bin/probes bin/driver > program.sha256
src=$(sha256sum source.sha256 | cut -c1-64)
elf=$(sha256sum program.sha256 | cut -c1-64)
cat > local/snippets/post_start.custom <<EOF
(
echo
echo HUB-$run-BEGIN
uname -s
uname -r
uname -p
echo HUB-MATRIX-SRC-$src
echo HUB-MATRIX-ELF-$elf
/system/bin/hub-driver || exit 1
echo HUB-$run-END
) || echo HUB-$run-FAILED
EOF
/bin/sh -n local/snippets/post_start.custom
bash "$root/tools/qnx-guest/image.sh" "$arch"
sha256sum --check program.sha256
sha256sum source.sha256 program.sha256 output/ifs.bin output/disk-qemu.vmdk > image.sha256

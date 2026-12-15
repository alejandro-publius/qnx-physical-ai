#!/bin/bash
# Compile only, using an already installed QNX Hub environment.
set -euo pipefail
if [[ "$0" != /* ]]; then exec /bin/bash "$PWD/$0" "$@"; fi
kit=$(cd -P "$(dirname "$0")" && pwd)
helper="${QNX_HUB_PROJECT:?Set QNX_HUB_PROJECT to the folder containing Mac-QNX}/Mac-QNX/tools/mac.sh"
[[ $(shasum -a 256 "$helper"|cut -c1-64) == 2094986ccf986f6c7d79cdaa3d7fc5fa0ca198dfc4cbc44da62abf245c0bd7d4 ]]
source "$helper"
precheck --installed
start_vm
docker volume inspect hub8-sdk >/dev/null
cd "$kit/../src"
COPYFILE_DISABLE=1 /usr/bin/tar --no-xattrs --format ustar -cf - replay.c bridge.c |
  host_container -i --network none "$host_img" bash -ec '
    source "$HOME/qnx800/qnxsdp-env.sh" >/dev/null
    work=$(mktemp -d)
    cd "$work"
    tar -xf -
    echo "AArch64 QNX 8 cross-build only. No execution."
    for c in replay bridge; do
      h=$(sha256sum "$c.c" | cut -c1-64)
      qcc -Vgcc_ntoaarch64le -std=c11 -O2 -Wall -Wextra -DHUB_REQUIRE_QNX -DHUB_SOURCE=\"$h\" "$c.c" -o "$c"
      file "$c"
      file "$c" | grep -q "ELF 64-bit.*aarch64"
      sha256sum "$c.c" "$c"
    done'

#!/usr/bin/env bash
# Run from the private directory that contains image/ after image.sh.
set -euo pipefail
umask 077
export LC_ALL=C
here=$(cd -P "$(dirname "$0")" && pwd)
cd image
sha256sum --check image.sha256
tag=$(sha256sum suite.sha256 | cut -c1-64)
out=$(mktemp -d "$PWD/record.XXXXXXXX")
echo "Recording in $out"
stop_guest() {
    kill "$guest" 2>/dev/null || :
    wait "$guest" || :
}
for cpus in 1 2; do
    serial=$out/$cpus.log
    bash "$here/../../pulse-guard/target/boot.sh" x86_64 "$cpus" > "$serial" 2>"$out/$cpus-qemu.log" </dev/null &
    guest=$!
    trap stop_guest EXIT
    trap 'exit 2' INT TERM
    for ((i=0; i<600; i++)); do
        if grep -aEq "^HUB-$tag-(END|FAILED)" "$serial" || ! kill -0 "$guest" 2>/dev/null; then break; fi
        if (( $(wc -c < "$serial") > 500000 )); then break; fi
        sleep 1
    done
    stop_guest
    trap - EXIT INT TERM
    grep -aFq "HUB-$tag-END" "$serial" && grep -aFq "HUB-RETEST 1 QNX 8.0.0 x86_64 $cpus" "$serial" ||
        { echo "Incomplete $cpus-vCPU boot. Check $out" >&2; exit 2; }
    node "$here/check.mjs" --input "$serial"
done
echo 'Keep your images, logs and binaries private.'

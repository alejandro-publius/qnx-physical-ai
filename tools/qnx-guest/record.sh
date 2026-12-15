#!/usr/bin/env bash
# On a licensed Linux host, after sourcing qnxsdp-env.sh.
# Shared runner for the serial-only x86_64 experiments.
set -euo pipefail
umask 077
export LC_ALL=C
here=$(cd -P "$(dirname "$0")" && pwd)
case "${1-}" in
    pulse) target="$here/../pulse-guard/target"; seconds=180 ;;
    mutations) target="$here/../pulse-guard/mutations"; seconds=180 ;;
    matrix) target="$here/../probe-matrix/target"; seconds=420 ;;
    *) echo 'Expected pulse, mutations or matrix.' >&2; exit 2 ;;
esac
experiment=$1
shift
cpus=${1-}
[[ $# = 1 && ( $cpus = 1 || $cpus = 2 ) ]] || { echo "Specify 1 or 2 vCPUs." >&2; exit 2; }
for tool in qcc mkqnximage qemu-system-x86_64 node sha256sum python3 file; do
    command -v "$tool" >/dev/null || { echo "Missing $tool" >&2; exit 2; }
done
out=$(mktemp -d "$PWD/$experiment-$cpus.XXXXXXXX")
cd "$out"
echo "Working in $out"
date -u '+%Y-%m-%dT%H:%M:%SZ' > started-utc
id=$(node -e "console.log(require('node:crypto').randomBytes(16).toString('hex'))")
echo "$id" > run-id
bash "$target/build.sh" x86_64 "$id" > build.log 2>&1 || { tail -20 build.log >&2; exit 2; }
bash "$here/boot.sh" x86_64 "$cpus" > serial.log 2> qemu.log </dev/null &
guest=$!
stop_guest() {
    kill "$guest" 2>/dev/null || :
    wait "$guest" || :
}
trap stop_guest EXIT
trap 'exit 2' INT TERM
for ((i=0; i<seconds; i++)); do
    if grep -aEq "HUB-$id-(END|FAILED)" serial.log || ! kill -0 "$guest" 2>/dev/null; then break; fi
    if (( $(wc -c < serial.log) > 500000 )); then break; fi
    sleep 1
done
stop_guest
trap - EXIT INT TERM
date -u '+%Y-%m-%dT%H:%M:%SZ' > finished-utc
grep -aFq "HUB-$id-END" serial.log || { echo 'Incomplete capture. See serial.log and qemu.log.' >&2; exit 2; }
sha256sum started-utc finished-utc run-id source.sha256 program.sha256 image.sha256 serial.log > verified.sha256
node "$target/verify.mjs" --capture "$out"
echo "Keep the SDK and generated image private."

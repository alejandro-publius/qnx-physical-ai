#!/bin/sh
# Builds and runs host evaluation only. No licensed QNX software is required.
set -eu
root=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)
out=${1:-}
if [ -z "$out" ]; then out=$(mktemp -d "${TMPDIR:-/tmp}/parcel-evidence.XXXXXX"); fi
mkdir -p "$out"
out=$(CDPATH='' cd -- "$out" && pwd)
cd "$root"
cc=${CC:-cc}
"$cc" -std=c11 -Wall -Wextra -Werror native/parcel_host.c native/observation.c native/stream.c -o "$out/parcel-host"
python3 integration/check_native.py --host-exe "$out/parcel-host" > "$out/native-invariants.json"
python3 verify/campaign.py run --native "$out/parcel-host" --seeds 200 --sim-dir sim/fixtures --json "$out/campaign.json"
python3 integration/count_source.py > "$out/source-lines.json"
printf 'Host evidence (not a QNX guest run): %s\n' "$out"

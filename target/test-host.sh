#!/bin/sh
# Test the verifier and refusal paths, optionally with the actual native host build.
set -eu
export LC_ALL=C
dir=$(CDPATH= cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d "${TMPDIR:-/tmp}/parcel-target-selfcheck.XXXXXX")
trap 'rm -f "$tmp"/actual.csv "$tmp"/bad.csv "$tmp"/log; rmdir "$tmp"' 0
checked=0
check_pass() { "$@" > "$tmp/log" 2>&1 || { cat "$tmp/log" >&2; exit 1; }; checked=$((checked+1)); }
check_fail() { if "$@" > "$tmp/log" 2>&1; then printf '%s\n' 'Unexpectedly accepted a broken replay.' >&2; exit 1; fi; checked=$((checked+1)); }
check_pass sh -n "$dir/capture-guest.sh"
check_pass sh -n "$dir/verify-verdicts.sh"
check_pass sh "$dir/capture-guest.sh" --help
if [ "$#" -gt 1 ]; then printf '%s\n' 'Usage: sh target/test-host.sh [HOST-SIMULATOR]' >&2; exit 64; fi
if [ "$#" -eq 1 ]; then
   "$1" < "$dir/bench.csv" > "$tmp/actual.csv"
   source=host-simulator
else
   # Disposable parser test input, never saved in the evidence directory.
   awk 'NR==1 {print $0 ",reason";next} {print $0 ",parser-selftest"}' "$dir/expected.csv" > "$tmp/actual.csv"
   source=parser-selftest-only
fi
verify() { sh "$dir/verify-verdicts.sh" "$dir/bench.csv" "$dir/expected.csv" "$1"; }
check_pass verify "$tmp/actual.csv"
sed '2s/HOLD/CONTINUE/' "$tmp/actual.csv" > "$tmp/bad.csv"; check_fail verify "$tmp/bad.csv"
sed '2s/^1,/99,/' "$tmp/actual.csv" > "$tmp/bad.csv"; check_fail verify "$tmp/bad.csv"
sed '2d' "$tmp/actual.csv" > "$tmp/bad.csv"; check_fail verify "$tmp/bad.csv"
sed 's/,CONTINUE,/,HOLD,/' "$tmp/actual.csv" > "$tmp/bad.csv"; check_fail verify "$tmp/bad.csv"
awk 'NR==2 {$0="1,1,1,HOLD,"} 1' "$tmp/actual.csv" > "$tmp/bad.csv"; check_fail verify "$tmp/bad.csv"
cat "$tmp/actual.csv" "$tmp/actual.csv" > "$tmp/bad.csv"; check_fail verify "$tmp/bad.csv"
: > "$tmp/bad.csv"; check_fail verify "$tmp/bad.csv"
if [ "$(uname -s)" != QNX ]; then
  rc=0; sh "$dir/capture-guest.sh" /bin/true "$dir/bench.csv" "$dir/expected.csv" "$tmp/evidence" deadbeef > "$tmp/log" 2>&1 || rc=$?
  [ "$rc" -eq 69 ] && [ ! -e "$tmp/evidence" ] || { printf '%s\n' 'Host refusal test failed.' >&2; exit 1; }
  checked=$((checked+1))
fi
printf '%s\n' "$checked host checks passed ($source); these are NOT QNX execution evidence."

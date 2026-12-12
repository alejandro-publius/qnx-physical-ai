#!/bin/sh
# QNX Hub field source ZIP @ZIP@
# Run from the prepared directory. No arguments, network or compiler.
set -eu
umask 077
export LC_ALL=C
target='@TARGET@'
steps='@STEPS@'
samples='@SAMPLES@'
fail() { printf 'Field kit: %s\n' "$1" >&2; exit 2; }
[ "$#" -eq 0 ] || fail 'Run sh run.sh without arguments.'

system=$(uname -s)
release=$(uname -r)
case "$target/$system" in
    host/Darwin|host/Linux) processor=$(uname -m) ;;
    x86_64/QNX|aarch64le/QNX)
        case "$release" in
            *[!0-9.]*|*..*|*.) fail 'Invalid QNX release.' ;;
            8.[0-9]*) ;;
            *) fail 'Expected QNX OS 8.' ;;
        esac
        processor=$(uname -p)
        case "$target/$processor" in
            x86_64/x86_64|x86_64/amd64|aarch64le/aarch64le|aarch64le/aarch64|aarch64le/arm64) ;;
            *) fail 'Unexpected processor.' ;;
        esac ;;
    *) fail 'Operating system differs from the selected target.' ;;
esac

if command -v sha256sum >/dev/null 2>&1; then
    checksum() { sha256sum "$1"; }
elif command -v shasum >/dev/null 2>&1; then
    checksum() { shasum -a 256 "$1"; }
elif command -v openssl >/dev/null 2>&1; then
    checksum() { openssl dgst -sha256 -r "$1"; }
else
    fail 'Need sha256sum, shasum or openssl with SHA-256.'
fi
hash() {
    [ -f "$1" ] && [ ! -L "$1" ] || fail "Expected a regular file at $1."
    line=$(checksum "$1") || fail "Cannot hash $1."
    value=${line%% *}
    case "$value" in *[!0-9a-f]*) fail 'Invalid SHA-256 output.' ;; esac
    [ "${#value}" = 64 ] || fail 'Incomplete SHA-256 output.'
    printf '%s\n' "$value"
}
record() {
    for file in "$@"; do
        sum=$(hash "$file") || exit 2
        printf '%s  %s\n' "$sum" "$file"
    done
}

mkdir results || fail 'Need a fresh writable copy without an existing results directory.'
record probes scoreboard platform events.txt run.sh > results/build.sha256
expected=$(hash SHA256SUMS)
observed=$(hash results/build.sha256)
[ "$observed" = "$expected" ] || fail 'Build SHA-256 mismatch. Restore the prepared files.'
printf 'buildSha256 %s\n' "$observed"
printf '%s\n' "$system" "$release" "$processor" > results/system.txt
./probes "$target" "$steps" "$samples" > results/probes.json
for receiver in scoreboard platform; do
    for mode in legacy fixed; do
        "./$receiver" "$target" "$mode" < events.txt > "results/$receiver-$mode.txt"
    done
done
cd ./results
record build.sha256 system.txt probes.json scoreboard-legacy.txt scoreboard-fixed.txt \
    platform-legacy.txt platform-fixed.txt > SHA256SUMS
results=$(hash SHA256SUMS)
printf 'resultsSha256 %s\nCapture complete. Verify results on the workstation.\n' "$results"

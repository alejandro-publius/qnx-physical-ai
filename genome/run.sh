#!/usr/bin/env bash
# Feed a bounded synthetic counter stream to the fixed relay on stdin.
set -euo pipefail
set +a
export LC_ALL=C
umask 077

die() {
    printf 'QNX Hub relay: %s\n' "$1" >&2
    exit 1
}

[[ $# == 1 ]] || die 'Usage: bash genome/run.sh <host|x86_64|aarch64le>'
target=$1
case "$target" in
    host)
        command -v cc >/dev/null || die 'Host preview requires a C11 compiler named cc.'
        case "$(uname -s)" in
            Linux|Darwin) ;;
            *) die 'Host preview requires Linux or macOS.' ;;
        esac
        compiler=(cc -pthread)
        ;;
    x86_64|aarch64le)
        destination='^([a-zA-Z0-9_][a-zA-Z0-9_.-]*@)?[a-zA-Z0-9_][a-zA-Z0-9_.-]*$'
        [[ ${QNXHUB_SSH:-} =~ $destination ]] ||
            die 'Set QNXHUB_SSH to user@host or an SSH configuration alias.'
        command -v qcc >/dev/null || die 'Source the QNX SDP 8 qnxsdp-env.sh to put qcc on PATH.'
        command -v ssh >/dev/null || die 'OpenSSH is required on the QNX runner.'
        compiler=(qcc "-Vgcc_nto$target")
        ;;
    *) die 'Target must be host, x86_64 or aarch64le.' ;;
esac

# Read until EOF, a NUL delimiter, the size limit plus one byte, or timeout.
# Only EOF is valid. Clear any inherited export flag before storing counters.
# The C relay validates field counts, ranges and the record count.
unset counters
counters=
rc=0
IFS= read -r -d '' -n 65537 -t 15 counters || rc=$?
[[ $rc == 1 && -n $counters ]] || die 'Expected 1 to 65536 bytes of text on stdin within 15 seconds.'
invalid=$'[^0-9 \n]'
[[ $counters == [0-9]*$'\n' && ! $counters =~ $invalid ]] ||
    die 'Expected synthetic numeric counters separated by spaces and newlines.'

source_dir=$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
work=$(mktemp -d "${TMPDIR:-/tmp}/qnxhub-relay.XXXXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM
"${compiler[@]}" -std=c11 -O2 -Wall -Wextra "$source_dir/relay.c" -o "$work/relay" </dev/null >&2

if [[ $target == host ]]; then
    run_relay() {
        builtin printf '%s' "$counters" | "$work/relay"
    }
else
    bytes=$(wc -c < "$work/relay")
    bytes=${bytes//[[:space:]]/}
    [[ $bytes =~ ^[1-9][0-9]*$ ]] || die 'qcc produced an empty executable.'

    # The command contains only a fixed target and decimal executable size.
    # QNX /tmp can be backed by /dev/shmem, which has no subdirectories.
    IFS= read -r -d '' remote <<'QNX_SH' || [[ -n $remote ]]
set -eu
umask 077
fail() { printf 'QNX Hub target: %s\n' "$1" >&2; exit 1; }
[ "$(uname -s)" = QNX ] || fail 'Expected QNX OS 8.'
release=$(uname -r)
case "$release" in
    *[!0-9.]*|*..*|*.) fail 'Invalid QNX release.' ;;
    8.[0-9]*) ;;
    *) fail 'Expected QNX OS 8.' ;;
esac
case "$1/$(uname -p)" in
    x86_64/x86_64|x86_64/amd64|aarch64le/aarch64le|aarch64le/aarch64|aarch64le/arm64) ;;
    *) fail "Processor does not match $1." ;;
esac
relay=$(mktemp /tmp/qnxhub-relay.XXXXXXXXXX) || fail 'Need mktemp and a writable /tmp.'
trap 'rm -f "$relay"' 0
trap 'exit 1' HUP INT TERM
# Count single input bytes to tolerate short pipe reads without consuming
# any of the following counter stream. Buffer writes to the executable.
dd ibs=1 obs=8192 count="$2" > "$relay" 2>/dev/null || fail 'Could not stage relay with dd.'
[ "$(wc -c < "$relay")" -eq "$2" ] || fail 'Incomplete executable transfer.'
chmod 700 "$relay"
"$relay"
QNX_SH
    run_relay() {
        { cat "$work/relay" && builtin printf '%s' "$counters"; } |
            ssh -T -o BatchMode=yes -o StrictHostKeyChecking=yes \
                -o ForwardAgent=no -o ForwardX11=no -o ClearAllForwardings=yes \
                -o ConnectTimeout=10 -o ServerAliveInterval=10 -o ServerAliveCountMax=3 \
                -- "$QNXHUB_SSH" "set -- $target $bytes
$remote"
    }
fi

# Bound the response before command substitution. Keep partial results and
# login banners off stdout even if the session fails after writing a line.
read_reply() {
    local line= status=0
    IFS= read -r -d '' -n 4097 -t 60 line || status=$?
    line=${line%$'\n'}
    [[ $status == 1 && $line == \{*\} && $line != *$'\n'* ]] ||
        die 'Expected one JSON object of at most 4096 bytes.'
    builtin printf '%s\n' "$line"
}
result=$(run_relay | read_reply) || die 'Relay session failed.'
printf '%s\n' "$result"

#!/usr/bin/env bash
# Only a fixed consumer is compiled. No scenario content is evaluated as shell.
set -euo pipefail
export LC_ALL=C
umask 077

die() { printf 'QNX Hub replay: %s\n' "$1" >&2; exit 1; }
[[ $# == 3 ]] || die 'Usage: bash run.sh <host|x86_64|aarch64le> <scoreboard|platform> <legacy|fixed>'
target=$1
consumer=$2
mode=$3
case "$consumer" in scoreboard|platform) ;; *) die 'Unknown consumer.' ;; esac
case "$mode" in legacy|fixed) ;; *) die 'Unknown receiver mode.' ;; esac
case "$target" in
    host)
        case "$(uname -s)" in Linux|Darwin) ;; *) die 'Host replay requires Linux or macOS.' ;; esac
        command -v cc >/dev/null || die 'Host replay requires a C11 compiler named cc.'
        compiler=(cc -pthread)
        ;;
    x86_64|aarch64le)
        destination='^([a-zA-Z0-9_][a-zA-Z0-9_.-]*@)?[a-zA-Z0-9_][a-zA-Z0-9_.-]*$'
        [[ ${QNXHUB_SSH:-} =~ $destination ]] || die 'Set QNXHUB_SSH to user@host or an SSH alias.'
        command -v qcc >/dev/null || die 'Source the QNX SDP 8 environment to put qcc on PATH.'
        command -v ssh >/dev/null || die 'The native runner requires OpenSSH.'
        compiler=(qcc "-Vgcc_nto$target")
        ;;
    *) die 'Unknown target.' ;;
esac

# At most "64\n" plus 64 rows of "999 999 99\n". Reject NUL, overflow,
# timeout and incomplete rows before compiling or connecting to the guest.
status=0
IFS= read -r -d '' -n 708 -t 15 stream || status=$?
[[ $status == 1 && $stream == *$'\n' ]] || die 'Expected a complete replay stream, at most 707 bytes.'
count=${stream%%$'\n'*}
[[ $count =~ ^([1-9]|[1-5][0-9]|6[0-4])$ ]] || die 'Expected 1 to 64 events.'
row='^[1-9][0-9]?[0-9]? [1-9][0-9]?[0-9]? (0|[1-9][0-9]?)$'
events=${stream#*$'\n'}
for (( i=0; i<count; ++i )); do
    [[ $events == *$'\n'* && ${events%%$'\n'*} =~ $row ]] || die 'Invalid update.'
    events=${events#*$'\n'}
done
[[ -z $events ]] || die 'Unexpected trailing data.'

dir=$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
work=$(mktemp -d "${TMPDIR:-/tmp}/qnxhub-replay.XXXXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM
"${compiler[@]}" -std=c11 -O2 -Wall -Wextra "$dir/$consumer.c" -o "$work/display" </dev/null >&2

if [[ $target == host ]]; then
    launch() { printf '%s' "$stream" | "$work/display" "$target" "$mode"; }
else
    bytes=$(wc -c < "$work/display")
    bytes=${bytes//[[:space:]]/}
    [[ $bytes =~ ^[1-9][0-9]*$ ]] || die 'Missing native executable.'
    # One SSH session. Only allowlisted arguments and byte length enter the
    # command. The guest consumes exactly that many bytes before reading stdin.
    IFS= read -r -d '' remote <<'QNX_SH' || [[ -n $remote ]]
set -eu
umask 077
fail() { printf 'Replay target: %s\n' "$1" >&2; exit 1; }
[ "$(uname -s)" = QNX ] || fail 'Expected QNX OS 8.'
case "$(uname -r)" in
    *[!0-9.]*|*..*|*.) fail 'Invalid QNX release.' ;;
    8.[0-9]*) ;;
    *) fail 'Expected QNX OS 8.' ;;
esac
case "$1/$(uname -p)" in
    x86_64/x86_64|x86_64/amd64|aarch64le/aarch64le|aarch64le/aarch64|aarch64le/arm64) ;;
    *) fail "Processor does not match $1." ;;
esac
command -v dd >/dev/null || fail 'Need dd on the guest.'
app=$(mktemp /tmp/qnxhub-replay.XXXXXXXXXX) || fail 'Need mktemp and a writable /tmp.'
trap 'rm -f "$app"' 0
trap 'exit 1' INT TERM HUP
dd ibs=1 obs=8192 count="$3" > "$app" 2>/dev/null || fail 'Transfer failed.'
[ "$(wc -c < "$app")" -eq "$3" ] || fail 'Incomplete transfer.'
chmod 700 "$app"
"$app" "$1" "$2"
QNX_SH
    launch() {
        { cat "$work/display" && printf '%s' "$stream"; } |
            ssh -T -o BatchMode=yes -o StrictHostKeyChecking=yes \
                -o ForwardAgent=no -o ForwardX11=no -o ClearAllForwardings=yes \
                -o ConnectTimeout=10 -o ServerAliveInterval=10 -o ServerAliveCountMax=3 \
                -- "$QNXHUB_SSH" "set -- $target $mode $bytes
$remote"
    }
fi

# Buffer all values until the session exits cleanly. Reject partial records,
# trailing output and guest login banners even if the executable succeeded.
collect() {
    local reply= status=0 i
    IFS= read -r -d '' -n 193 -t 60 reply || status=$?
    [[ $status == 1 ]] || die 'Invalid or timed-out response.'
    for (( i=0; i<count; ++i )); do
        [[ $reply == *$'\n'* && ${reply%%$'\n'*} =~ ^(0|[1-9][0-9]?)$ ]] || die 'Invalid display value.'
        printf '%s\n' "${reply%%$'\n'*}"
        reply=${reply#*$'\n'}
    done
    [[ -z $reply ]] || die 'Unexpected output.'
}
result=$(launch | collect) || die 'Display replay failed.'
printf '%s\n' "$result"

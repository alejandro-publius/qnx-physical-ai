#!/usr/bin/env bash
# The only recipe inputs to this runner are three validated positional arguments.
set -euo pipefail
export LC_ALL=C
umask 077

die() {
    printf 'QNX Hub: %s\n' "$1" >&2
    exit 1
}

[[ $# == 3 ]] || die 'Usage: bash run.sh <host|x86_64|aarch64le> <step,...> <samples>'
target=$1
steps=$2
samples=$3
case "$target" in
    host|x86_64|aarch64le) ;;
    *) die 'Target must be host, x86_64 or aarch64le.' ;;
esac
[[ $samples =~ ^[1-9][0-9]{1,3}$ ]] && (( samples >= 20 && samples <= 5000 )) ||
    die 'Samples must be a decimal integer from 20 to 5000.'
[[ $steps =~ ^[a-z]+(,[a-z]+)*$ ]] || die 'Expected comma-separated step IDs.'
IFS=, read -r -a ids <<< "$steps"
seen=,
for id in "${ids[@]}"; do
    case "$id" in
        clock|mutex|pipe|shm) ;;
        ipc|pulse) [[ $target != host ]] || die "$id requires a QNX 8 target." ;;
        *) die 'Unknown step ID.' ;;
    esac
    [[ $seen != *",$id,"* ]] || die "Duplicate step: $id."
    seen+="$id,"
done

if [[ $target != host ]]; then
    destination='^([a-zA-Z0-9_][a-zA-Z0-9_.-]*@)?[a-zA-Z0-9_][a-zA-Z0-9_.-]*$'
    [[ ${QNXHUB_SSH:-} =~ $destination ]] ||
        die 'Set QNXHUB_SSH to user@host or an SSH configuration alias.'
    command -v qcc >/dev/null || die 'Source the QNX SDP 8 qnxsdp-env.sh to put qcc on PATH.'
    command -v ssh >/dev/null || die 'OpenSSH is required on the QNX runner.'
fi

runtime=$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
work=$(mktemp -d "${TMPDIR:-/tmp}/qnxhub.XXXXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM
flags=(-std=c11 -O2 -Wall -Wextra)
if [[ $target == host ]]; then
    command -v cc >/dev/null || die 'Host preview requires a C11 compiler named cc.'
    libs=(-pthread)
    case "$(uname -s)" in
        Linux) libs+=(-lrt) ;;
        Darwin) ;;
        *) die 'Host preview requires Linux or macOS.' ;;
    esac
    cc "${flags[@]}" "$runtime/probes.c" -o "$work/probes" "${libs[@]}" >&2
    result=$("$work/probes" "$target" "$steps" "$samples")
else
    qcc "-Vgcc_nto$target" "${flags[@]}" "$runtime/probes.c" -o "$work/probes" >&2
    bytes=$(wc -c < "$work/probes")
    bytes=${bytes//[[:space:]]/}
    [[ $bytes =~ ^[1-9][0-9]*$ ]] || die 'qcc produced an empty executable.'

    # One non-PTY session streams the executable on stdin. Only the four
    # allowlisted, shell-safe arguments above are embedded in the command.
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
# On QNX, -m can be a board name. -p reports the processor architecture.
case "$1/$(uname -p)" in
    x86_64/x86_64|x86_64/amd64|aarch64le/aarch64le|aarch64le/aarch64|aarch64le/arm64) ;;
    *) fail "Processor does not match $1." ;;
esac
# Some QNX images map /tmp to /dev/shmem, which cannot host directories.
probe=$(mktemp /tmp/qnxhub.XXXXXXXXXX) || fail 'Need mktemp and a writable /tmp.'
trap 'rm -f "$probe"' 0
trap 'exit 1' HUP INT TERM
cat > "$probe"
[ "$(wc -c < "$probe")" -eq "$4" ] || fail 'Incomplete probe transfer.'
chmod 700 "$probe"
"$probe" "$1" "$2" "$3"
QNX_SH
    result=$(ssh -T -o BatchMode=yes -o StrictHostKeyChecking=yes \
        -o ForwardAgent=no -o ForwardX11=no -o ClearAllForwardings=yes \
        -o ConnectTimeout=10 -o ServerAliveInterval=10 -o ServerAliveCountMax=3 \
        -- "$QNXHUB_SSH" "set -- $target $steps $samples $bytes
$remote" < "$work/probes") || die 'QNX probe session failed.'
fi

# Keep partial runs and login banners out of the single-line JSON stream.
# The evidence module validates the full schema and requested step order.
[[ $result == \{*\} && $result != *$'\n'* ]] || die 'Expected one JSON object from the probe.'
printf '%s\n' "$result"

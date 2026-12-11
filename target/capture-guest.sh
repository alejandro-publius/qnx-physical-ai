#!/bin/sh
# Run inside a real QNX 8 guest. Only launches a simulation over local IPC.
set -eu
export LC_ALL=C
umask 077
usage() { printf '%s\n' 'Usage: sh capture-guest.sh BINARY FIXTURE.csv EXPECTED.csv NEW-EVIDENCE-DIR FULL-SOURCE-REVISION'; }
[ "${1:-}" != "--help" ] || { usage; exit 0; }
[ "$#" -eq 5 ] || { usage >&2; exit 64; }
case $(uname -s) in QNX) ;; *) printf '%s\n' 'Refused: this is not a QNX guest. No evidence was written.' >&2; exit 69;; esac
[ -d /proc/boot ] || { printf '%s\n' 'Refused: no QNX boot filesystem in this shell. Run inside the guest, not in the cross-toolchain.' >&2; exit 69; }
release=$(uname -r)
case $release in 8|8.*) ;; *) printf '%s\n' "Refused: need QNX 8, found $release." >&2; exit 69;; esac
# Prefix relative paths so command-line utilities never treat filenames as options.
path() { case $1 in /*) printf '%s\n' "$1";; *) printf './%s\n' "$1";; esac; }
binary=$(path "$1"); fixture=$(path "$2"); expected=$(path "$3"); out=$(path "$4"); revision=$5
case $revision in ''|*[!0-9a-fA-F]*) printf '%s\n' 'Need the full source commit, as hexadecimal.' >&2; exit 64;; esac
case ${#revision} in 40|64) ;; *) printf '%s\n' 'A full commit is 40 or 64 hexadecimal characters.' >&2; exit 64;; esac
[ -f "$binary" ] && [ -x "$binary" ] || { printf '%s\n' 'No executable at the binary path.' >&2; exit 66; }
for f in "$fixture" "$expected"; do [ -f "$f" ] && [ -r "$f" ] || { printf '%s\n' "Unreadable: $f" >&2; exit 66; }; done
script_dir=$(dirname "$0")
verify="$script_dir/verify-verdicts.sh"
[ -f "$verify" ] || { printf '%s\n' 'Keep verify-verdicts.sh beside capture-guest.sh.' >&2; exit 66; }
for util in awk cksum cp date sleep grep; do command -v "$util" >/dev/null 2>&1 || { printf '%s\n' "Missing required guest command: $util" >&2; exit 69; }; done
mkdir "$out" || { printf '%s\n' 'Choose a NEW evidence directory with a writable parent. Nothing was overwritten.' >&2; exit 73; }
server_pid=; feed_pid=
stop_owned() {
  [ -n "$1" ] || return 0
  if kill -0 "$1" 2>/dev/null; then
    kill -TERM "$1" 2>/dev/null || :
    sleep 1
    kill -KILL "$1" 2>/dev/null || :
  fi
  wait "$1" 2>/dev/null || :
}
cleanup() { stop_owned "$feed_pid"; stop_owned "$server_pid"; }
trap cleanup 0
trap 'printf "%s\n" INTERRUPTED > "$out/status.txt"; exit 130' INT TERM HUP
fail() { printf '%s\n' "FAILED: $1" > "$out/status.txt"; printf '%s\n' "$1 Logs preserved at $out." >&2; exit 1; }
printf 'INCOMPLETE\n' > "$out/status.txt"
cp "$fixture" "$out/input.csv"; cp "$expected" "$out/expected.csv"
{
  printf 'platform=%s\n' "$(uname -s)"
  printf 'release=%s\n' "$release"
  printf 'machine=%s\n' "$(uname -m)"
  printf 'processor=%s\n' "$(uname -p)"
  printf 'source_revision_user_supplied=%s\n' "$revision"
  printf 'started_utc=%s\n' "$(date -u '+%Y-%m-%dT%H:%M:%SZ')"
  printf 'binary_cksum='; cksum < "$binary"
  printf 'fixture_cksum='; cksum < "$out/input.csv"
  printf 'expected_cksum='; cksum < "$out/expected.csv"
  printf 'transport=QNX named local IPC, separate server and feed processes\n'
} > "$out/receipt.txt"
"$binary" serve > "$out/server.stdout" 2> "$out/server.stderr" &
server_pid=$!
n=0
# A fresh log belongs only to our child. name_attach itself enforces exclusivity.
# Avoid stat() of the name: a conventional message server need not implement _IO_STAT.
while ! grep -F -x 'parcel-replay-v1 ready' "$out/server.stderr" >/dev/null 2>&1; do
  kill -0 "$server_pid" 2>/dev/null || fail 'Server exited before registering the named service (possibly already in use).'
  [ "$n" -lt 10 ] || fail 'Timed out waiting for the server registration.'
  sleep 1; n=$((n+1))
done
kill -0 "$server_pid" 2>/dev/null || fail 'Our server is not running.'
"$binary" feed --timings < "$out/input.csv" > "$out/verdicts.csv" 2> "$out/timings.csv" &
feed_pid=$!
n=0
while kill -0 "$feed_pid" 2>/dev/null; do
  [ "$n" -lt 30 ] || fail 'Timed out waiting for the feed to finish.'
  sleep 1; n=$((n+1))
done
rc=0; wait "$feed_pid" || rc=$?; feed_pid=
printf 'feed_exit=%s\n' "$rc" >> "$out/receipt.txt"
[ "$rc" -eq 0 ] || fail "Feed exited $rc."
sh "$verify" "$out/input.csv" "$out/expected.csv" "$out/verdicts.csv" > "$out/comparison.txt" 2>&1 || fail 'Trace mismatched the declared fixture.'
# One measured client round-trip per event. This deliberately records observations,
# not a hard real-time guarantee, maximum deadline, or host benchmark.
awk -F, '
  NR==FNR { if (FNR>1) n++; next }
  FNR==1 { if ($0!="record,roundtrip_ns") bad=1; next }
  { if (NF != 2 || $1 !~ /^[0-9]+$/ || $2 !~ /^[0-9]+$/) bad=1
    t++; if (t==1 || $2+0<lo) lo=$2+0; if (t==1 || $2+0>hi) hi=$2+0; total+=$2+0 }
  END { if (bad || !n || t != n) exit 1
    printf "observed_count=%d\nmin_ns=%.0f\nmean_ns=%.0f\nmax_ns=%.0f\n",t,lo,total/t,hi }
' "$out/input.csv" "$out/timings.csv" > "$out/timing-summary.txt" || fail 'Missing or invalid round-trip timing rows.'
stop_owned "$server_pid"; server_pid=
{
  printf 'finished_utc=%s\n' "$(date -u '+%Y-%m-%dT%H:%M:%SZ')"
  printf 'verdicts_cksum='; cksum < "$out/verdicts.csv"
} >> "$out/receipt.txt"
printf 'PASS\n' > "$out/status.txt"
cat "$out/comparison.txt"
printf 'QNX guest replay passed. Evidence: %s\n' "$out"

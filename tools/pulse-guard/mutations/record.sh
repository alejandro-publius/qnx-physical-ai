#!/usr/bin/env bash
# A fresh pair of x86-64 QNX guests. Only the small return directory is portable.
set -euo pipefail
umask 077
here=$(cd -P "$(dirname "$0")" && pwd)
[[ $# = 1 && ! -e $1 && ! -L $1 ]] || { echo 'Specify one new return directory.' >&2; exit 2; }
for tool in qcc mkqnximage qemu-system-x86_64 node sha256sum python3 file; do
    command -v "$tool" >/dev/null || { echo "Missing $tool. Load QNX SDP 8.0 on a licensed Linux host." >&2; exit 2; }
done
work=$(mktemp -d "$PWD/mutation-guests.XXXXXXXX")
echo "Private build directory $work"
for cpu in 1 2; do
    (cd "$work" && bash "$here/../../qnx-guest/record.sh" mutations "$cpu")
done
one=("$work"/mutations-1.????????)
two=("$work"/mutations-2.????????)
[[ ${#one[@]} = 1 && ${#two[@]} = 1 ]]
node "$here/verify.mjs" qnx "${one[0]}" "${two[0]}" "$1"
echo "Inspect $1 before sharing it. Keep $work private."

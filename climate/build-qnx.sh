#!/bin/sh
# Build only in a configured QNX SDP 8 shell, from a fresh stage.
set -eu
case "${1:-}" in
    x86_64) cc=gcc_ntox86_64 ;;
    aarch64le) cc=gcc_ntoaarch64le ;;
    *) echo "Use sh build-qnx.sh x86_64 or sh build-qnx.sh aarch64le" >&2; exit 2 ;;
esac
mkdir "target-$1"
for client in original pr4 bounded; do
    qcc "-V$cc" -D_QNX_SOURCE -std=c11 -O2 -Wall -ffp-contract=off -Ishim \
        "-DSAMPLE_FILE=\"$client.c\"" adapter.c -o "target-$1/$client"
done
cp cases.in run-target.sh "target-$1/"

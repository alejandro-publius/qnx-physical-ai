#!/bin/sh
set -eu
umask 077
test "$#" -eq 1 || { echo "Use sh run-target.sh NEW_DIR" >&2; exit 2; }
mkdir "$1"
cpu=$(uname -p 2>/dev/null || true)
case "$cpu" in
  x86_64|aarch64|aarch64le) ;;
  *) cpu=$(uname -m) ;;
esac
printf '%s %s %s\n' "$(uname -s)" "$(uname -r)" "$cpu" > "$1/target.txt"
for client in original pr4 bounded; do
    "./$client" < cases.in > "$1/$client.out"
done

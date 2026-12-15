#!/usr/bin/env bash
# Keep the standalone boot command available for existing pulse captures.
set -euo pipefail
here=$(cd -P "$(dirname "$0")" && pwd)
exec bash "$here/../../qnx-guest/boot.sh" "$@"

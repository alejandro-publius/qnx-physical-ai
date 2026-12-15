#!/usr/bin/env bash
# After sourcing qnxsdp-env.sh, choose 1 or 2 vCPUs.
set -euo pipefail
here=$(cd -P "$(dirname "$0")" && pwd)
exec bash "$here/../../qnx-guest/record.sh" matrix "$@"

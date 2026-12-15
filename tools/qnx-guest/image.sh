#!/usr/bin/env bash
# Package the caller's local/snippets in a fresh, non-networked QEMU image.
# The working directory must be a disposable build tree.
set -euo pipefail
arch=${1:?Choose x86_64 or aarch64le}
[[ $arch = x86_64 || $arch = aarch64le ]]
[[ ! -e output && -d local/snippets ]]
mkqnximage --type=qemu --arch="$arch" --hostname=hub8 --graphics=no --noprompt --ssh-ident=none --build
# Serial console only. Edit just the generated disposable guest.
script=output/build/startup.sh
python3 - "$script" <<'PY'
from pathlib import Path
import sys
p = Path(sys.argv[1])
text = p.read_text()
start, end = 'echo "---> Starting Networking"', 'echo "---> Starting misc"'
if text.count(start) != 1 or text.count(end) != 1 or text.index(start) >= text.index(end):
    raise SystemExit("Unrecognized generated startup script")
block = text[text.index(start):text.index(end)]
if not all(word in block for word in ["start_net.sh", "Starting sshd", "/system/bin/sshd", "qconn"]):
    raise SystemExit("Unexpected startup layout")
p.write_text(text.replace(block, 'echo "HUB-SERIAL-ONLY-v1"\n'))
PY
bash -n "$script"
sha256sum "$script" > startup.sha256
mkqnximage --build
sha256sum --check startup.sha256
test -s output/ifs.bin && test -s output/disk-qemu.vmdk

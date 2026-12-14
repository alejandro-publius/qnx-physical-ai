#!/bin/bash
set -eo pipefail
umask 077
source "$HOME/qnx800/qnxsdp-env.sh" >/dev/null
set -u
cd /vm
mkdir -p bin local/snippets
qcc -Vgcc_ntox86_64 -std=c11 -O2 -Wall -Wextra -DHUB_REQUIRE_QNX src/transport.c -o bin/probe
qcc -Vgcc_ntox86_64 -std=c11 -O2 -Wall -Wextra src/send-kev.c -o bin/encode
file bin/probe | grep -q 'ELF 64-bit.*x86-64'
cp "$QNX_TARGET/x86_64/usr/sbin/tracelogger" bin/logger
printf '%s\n' '[perms=555] bin/hub-probe=/vm/bin/probe' '[perms=555] bin/hub-encode=/vm/bin/encode' '[perms=555] bin/hub-logger=/vm/bin/logger' > local/snippets/system_files.custom
sha256sum src/transport.c src/build.sh src/post_start.custom src/send-kev.c bin/probe bin/encode bin/logger > program.sha256
printf 'echo HUB-PROGRAM-%s\n' "$(sha256sum program.sha256 | cut -c1-64)" > local/snippets/post_start.custom
cat src/post_start.custom >> local/snippets/post_start.custom
# This runner always uses QEMU -nic none. Adapt only the generated startup
# script in the new disposable image directory. Never edit the installed SDK.
mkqnximage --type=qemu --arch=x86_64 --hostname=hub8 --graphics=no --noprompt --ssh-ident=none --build
script=output/build/startup.sh
python3 - "$script" <<'PY'
from pathlib import Path
import sys
p=Path(sys.argv[1])
s=p.read_text()
start='echo "---> Starting Networking"'
end='echo "---> Starting misc"'
if s.count(start)!=1 or s.count(end)!=1 or s.index(start)>=s.index(end):
    raise SystemExit('Unrecognized QNX startup layout. Original SDK files are unchanged.')
section=s[s.index(start):s.index(end)]
if not all(x in section for x in ['start_net.sh','Starting sshd','/system/bin/sshd','qconn']):
    raise SystemExit('Unexpected network startup block.')
p.write_text(s.replace(section, 'echo "HUB-SERIAL-ONLY-v1"\n'))
PY
bash -n "$script"
# Keep the same options so mkqnximage uses the edited build tree.
sha256sum "$script" > startup.sha256
echo 'Repacking the serial-only QNX guest...'
mkqnximage --build
sha256sum --check startup.sha256
test -s output/ifs.bin && test -s output/disk-qemu.vmdk

sha256sum --check program.sha256
sha256sum program.sha256 output/ifs.bin output/disk-qemu.vmdk > image.sha256

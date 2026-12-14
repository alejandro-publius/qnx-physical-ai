#!/bin/bash
# The caller provides an empty disposable /vm volume in a Linux SDK environment.
set -eo pipefail
umask 077
source "$HOME/qnx800/qnxsdp-env.sh" >/dev/null
set -u
cd /vm
mkdir -p local/snippets
(cd src && sh build.sh)
for path in src/bin/hub-case*; do
  file "$path" | grep -q 'ELF 64-bit.*x86-64'
  printf '[perms=555] bin/%s=/vm/%s\n' "$(basename "$path")" "$path" >>local/snippets/system_files.custom
done
# Expected nonzero sample exits are observations, not startup failures.
{ echo '('; echo 'set +e'; echo 'echo'; cat src/observe.sh; echo ')'; } >local/snippets/post_start.custom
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

sha256sum src/bin/hub-case* src/observe.sh output/{ifs.bin,disk-qemu.vmdk} > build.sha256

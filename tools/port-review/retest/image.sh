#!/usr/bin/env bash
# Run in the same private work directory after build.sh qnx.
set -euo pipefail
umask 077
export LC_ALL=C
here=$(cd -P "$(dirname "$0")" && pwd)
dest=${1:-image}
[[ $dest =~ ^image(-[0-9]+)?$ ]]
[[ -d suite && ! -e $dest ]]
qcc -Vgcc_ntox86_64 -DHUB_REQUIRE_QNX -std=c11 -O2 -Wall -Wextra -Werror \
  "$here/observe.c" -o suite/observe
file suite/observe | grep 'ELF 64-bit.*x86-64'
mkdir -p "$dest/local/snippets"
(
  cd suite
  find . -type f -print | LC_ALL=C sort | while IFS= read -r name; do
    [[ $name =~ ^\./[A-Za-z0-9./_-]+$ ]]
    sha256sum "$name"
  done
) > "$dest/suite.sha256"
while read -r sum path; do
    printf '[perms=555] bin/hub-retest/%s=%s/suite/%s\n' "${path#./}" "$PWD" "${path#./}"
done < "$dest/suite.sha256" > "$dest/local/snippets/system_files.custom"
cd "$dest"
tag=$(sha256sum suite.sha256 | cut -c1-64)
cat > local/snippets/post_start.custom <<EOF
(
echo
echo HUB-$tag-BEGIN
cd /system/bin/hub-retest || exit 1
export LD_LIBRARY_PATH=/system/bin/hub-retest:\$LD_LIBRARY_PATH
./observe || exit 1
echo HUB-$tag-END
) || echo HUB-$tag-FAILED
EOF
/bin/sh -n local/snippets/post_start.custom
bash "$here/../../qnx-guest/image.sh" x86_64
(cd ../suite && sha256sum --check "../$dest/suite.sha256")
sha256sum suite.sha256 output/ifs.bin output/disk-qemu.vmdk > image.sha256
echo 'Ready for one or two virtual CPUs.'

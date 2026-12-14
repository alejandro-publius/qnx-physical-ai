#!/bin/bash
# Use only a previously configured Mac-QNX installation, with its lock and cleanup.
set -euo pipefail
export LC_ALL=C PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
umask 077
if [[ "$0" != /* ]]; then exec /bin/bash "$PWD/$0" "$@"; fi
cd -P "$(dirname "$0")"
here_dir="$PWD"
outbase="$here_dir/../../../.hub-local/i2c"
if [[ "$#" == 1 && "$1" == --check ]]; then
  outbase="${TMPDIR:-/tmp}"
elif [[ "$#" != 0 ]]; then
  echo 'Use --check to stage without a VM, or no arguments for the installed VM.' >&2
  exit 2
fi
mkdir -p "$outbase"
out=$(mktemp -d "$outbase/run.XXXXXXXX")
echo "Local output: $out"
nonce=$(node run.mjs --stage "$out/src")
[[ "$nonce" =~ ^[0-9a-f]{32}$ ]]
printf '%s\n' "$nonce" > "$out/boot-id"
cp image.sh "$out/src/"
/bin/sh -n "$out/src/build.sh"
/bin/sh -n "$out/src/observe.sh"
/bin/bash -n "$out/src/image.sh"
if [[ "$#" == 1 ]]; then echo 'Staged only. No guest booted.'; exit 0; fi

helper="$here_dir/../../../../Mac-QNX/tools/mac.sh"
if [[ ! -f "$helper" || "$(shasum -a 256 "$helper" | awk '{print $1}')" != 2094986ccf986f6c7d79cdaa3d7fc5fa0ca198dfc4cbc44da62abf245c0bd7d4 ]]; then
  echo 'Requires the matching Mac-QNX launcher next to this repository.' >&2
  exit 2
fi
source "$helper"
precheck --installed
start_vm
docker image inspect "$host_img" "$guest_img" >/dev/null
docker volume inspect hub8-sdk >/dev/null
vmvol="hub8-image-$nonce"
docker volume create "$vmvol" >/dev/null
COPYFILE_DISABLE=1 /usr/bin/tar --no-xattrs --format ustar -C "$out" -cf - src |
  host_container -i --network none --volume "$vmvol:/vm" "$host_img" \
    bash -ec 'cd /vm; tar -xf -; bash src/image.sh' 2>&1 | tee "$out/build.log"
docker run --rm --pull=never --platform linux/arm64 --network none --volume "$vmvol:/image:ro" \
  --entrypoint /bin/cat "$guest_img" /image/build.sha256 > "$out/build.sha256"
runid="hub8-i2c-$nonce"
docker run --rm --pull=never --platform linux/arm64 --network none --name "$runid" \
  --volume "$vmvol:/image:ro" --workdir /image "$guest_img" \
  -machine pc,accel=tcg -cpu max -smp 2 -m 1024 -display none -monitor none -no-reboot \
  -nic none -serial stdio -kernel output/ifs.bin -drive file=output/disk-qemu.vmdk,if=ide,id=drv0,snapshot=on \
  -object rng-random,filename=/dev/urandom,id=rng0 -device virtio-rng-pci,rng=rng0 \
  >"$out/console.log" 2>"$out/qemu.log" </dev/null &
qpid=$!
for ((i=0; i<360; ++i)); do
  if grep -aFq "HUB-END $nonce" "$out/console.log" || ! kill -0 "$qpid" 2>/dev/null; then break; fi
  if (( $(wc -c < "$out/console.log") > 1048576 )); then break; fi
  sleep 1
done
docker stop --time 3 "$runid" >/dev/null 2>&1 || true
wait "$qpid" || true
runid=
node run.mjs --guest "$out/console.log" "$nonce"
node run.mjs --save-guest "$out/console.log" "$nonce"
echo "Verified guest results in $out"

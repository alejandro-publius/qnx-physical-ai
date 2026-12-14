#!/bin/bash
# Use only a previously configured Mac-QNX installation, with its lock and cleanup.
set -euo pipefail
export LC_ALL=C PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
umask 077
if [[ "$0" != /* ]]; then exec /bin/bash "$PWD/$0" "$@"; fi
cd -P "$(dirname "$0")"
here_dir="$PWD"
out="$here_dir/${1:?pass stage directory}"
cpus=$(cat "$out/cpus")
[[ "$cpus" = 2 || "$cpus" = 4 ]] || exit 2
kit="$here_dir"
[[ -f "$kit/guest.mjs" ]]
nonce=$(cat "$out/boot-id")
[[ "$nonce" =~ ^[0-9a-f]{32}$ ]]
(cd "$out" && shasum -a 256 -c inputs.sha256)
helper="${MAC_QNX:?Set MAC_QNX to the configured Mac-QNX directory}/tools/mac.sh"
if [[ ! -f "$helper" || "$(shasum -a 256 "$helper" | awk '{print $1}')" != 2094986ccf986f6c7d79cdaa3d7fc5fa0ca198dfc4cbc44da62abf245c0bd7d4 ]]; then
  echo 'Requires the matching preconfigured Mac-QNX launcher.' >&2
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
if [[ -f "$out/sensor-plan.json" ]]; then node "$kit/../climate/guest.mjs" seal "$out"
elif [[ -f "$out/bulk" ]]; then node "$kit/bulk.mjs" seal "$out"
else node "$kit/guest.mjs" seal "$out"
fi
runid="hub8-i2c-$nonce"
docker run --rm --pull=never --platform linux/arm64 --network none --name "$runid" \
  --volume "$vmvol:/image:ro" --workdir /image "$guest_img" \
  -machine pc,accel=tcg -cpu max -smp "$cpus" -m 1024 -display none -monitor none -no-reboot \
  -nic none -serial stdio -kernel output/ifs.bin -drive file=output/disk-qemu.vmdk,if=ide,id=drv0,snapshot=on \
  -object rng-random,filename=/dev/urandom,id=rng0 -device virtio-rng-pci,rng=rng0 \
  >"$out/console.log" 2>"$out/qemu.log" </dev/null &
qpid=$!
for ((i=0; i<360; ++i)); do
  if grep -aEq "HUB-END $nonce|CHECK-queue |probe line=|CHECK-|Alarm clock" "$out/console.log" || ! kill -0 "$qpid" 2>/dev/null; then break; fi
  if (( $(wc -c < "$out/console.log") > 1048576 )); then break; fi
  sleep 1
done
docker stop --time 3 "$runid" >/dev/null 2>&1 || true
wait "$qpid" || true
runid=
grep -aFq "HUB-END $nonce" "$out/console.log"
echo "Guest finished."

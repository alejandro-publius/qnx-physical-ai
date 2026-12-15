#!/bin/bash
# Run a freshly staged job with the installed private Mac-QNX launcher.
set -euo pipefail
export LC_ALL=C PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
umask 077
die() { echo "$*" >&2; exit 2; }
[[ $# = 1 && -d $1 ]] || die 'Usage: MAC_QNX=/path/to/Mac-QNX bash ports/guest/mac.sh STAGED_JOB'
kit=$(cd -P -- "$(dirname -- "$0")" && pwd -P)
job=$(cd -P -- "$1" && pwd -P)
[[ -d $job/src && ! -L $job/src ]] || die 'Stage a new guest job first.'
for file in build.log build.tsv serial.log qemu.log; do
  [[ ! -e $job/$file && ! -L $job/$file ]] || die "Use a fresh job directory. Found $file."
done

# Only trusted probes from this checkout may reach the SDK container. Do
# not send the whole staging directory, the checkout or arbitrary scripts.
inputs=(src/nonce.txt)
for id in control sqlite zlib curl libpng; do
  [[ -d $job/src/$id && ! -L $job/src/$id ]] || die "Missing stage for $id."
  inputs+=("src/$id/runner.c" "src/$id/probe.c" "src/$id/digest.txt")
done
for file in "${inputs[@]}"; do
  [[ -f $job/$file && ! -L $job/$file ]] || die "Expected regular file $file."
done
for id in control sqlite zlib curl libpng; do
  cmp -s "$job/src/$id/runner.c" "$kit/../runner.c" &&
    cmp -s "$job/src/$id/probe.c" "$kit/../$id/probe.c" || die "Unexpected staged source for $id."
done
nonce=$(cat "$job/src/nonce.txt")
[[ $nonce =~ ^[0-9a-f]{32}$ ]] || die 'Invalid job nonce.'

helper="${MAC_QNX:?Set MAC_QNX to the configured Mac-QNX directory}/tools/mac.sh"
[[ -f $helper && "$(shasum -a 256 "$helper" | awk '{print $1}')" = 2094986ccf986f6c7d79cdaa3d7fc5fa0ca198dfc4cbc44da62abf245c0bd7d4 ]] ||
  die 'Requires the matching preconfigured Mac-QNX launcher.'
# Its EXIT trap stops only our resources, releases the lock and preserves the SDK.
source "$helper"
precheck --installed
start_vm
docker image inspect "$host_img" "$guest_img" >/dev/null
docker volume inspect hub8-sdk >/dev/null

# Never derive resource names from supplied input or adopt a previous volume.
token=$(node -e 'console.log(require("node:crypto").randomBytes(16).toString("hex"))')
[[ $token =~ ^[0-9a-f]{32}$ ]] || fail 'Could not allocate a job ID.'
candidate="hub8-image-$token"
if docker volume inspect "$candidate" >/dev/null 2>&1; then fail 'Disposable volume already exists.'; fi
docker volume create "$candidate" >/dev/null
vmvol=$candidate
runid="hub8-build-$token"
echo 'Building QNX x86_64 probes offline. Diagnostics are in the private build.log.'
COPYFILE_DISABLE=1 /usr/bin/tar --no-xattrs --format ustar -cf - \
  -C "$job" "${inputs[@]}" -C "$kit" build.sh |
  host_container -i --network none --name "$runid" --volume "$vmvol:/vm" "$host_img" \
    bash -ec 'cd /vm; tar -xf -; bash build.sh' >"$job/build.log" 2>&1
runid=
docker run --rm --pull=never --platform linux/arm64 --network none --volume "$vmvol:/image:ro" \
  --entrypoint /bin/cat "$guest_img" /image/build.tsv >"$job/build.tsv"
awk -F '\t' '{print $1, $3, $5}' "$job/build.tsv"
grep -q $'\tbuilt\t' "$job/build.tsv" || fail 'No programs were available. See build.log.'

runid="hub8-ports-$token"
docker run --rm --pull=never --platform linux/arm64 --network none --name "$runid" \
  --volume "$vmvol:/image:ro" --workdir /image "$guest_img" \
  -machine pc,accel=tcg -cpu max -smp 2 -m 1024 -display none -monitor none -no-reboot \
  -nic none -serial stdio -kernel output/ifs.bin -drive file=output/disk-qemu.vmdk,if=ide,id=drv0,snapshot=on \
  -object rng-random,filename=/dev/urandom,id=rng0 -device virtio-rng-pci,rng=rng0 \
  >"$job/serial.log" 2>"$job/qemu.log" </dev/null &
qpid=$!
for ((i=0; i<360; ++i)); do
  if grep -aFq "HUB-END $nonce" "$job/serial.log" || ! kill -0 "$qpid" 2>/dev/null; then break; fi
  if (( $(wc -c < "$job/serial.log") > 1048576 )); then break; fi
  sleep 1
done
docker stop --time 3 "$runid" >/dev/null 2>&1 || true
wait "$qpid" || true
runid=
grep -aFq "HUB-END $nonce" "$job/serial.log" || fail 'No complete guest transcript. See serial.log and qemu.log.'
echo 'Guest transcript captured. Verify it before using any result.'

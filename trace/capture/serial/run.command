#!/bin/bash
# Isolated QNX 8 capture for an existing, configured Mac-QNX installation.
set -euo pipefail
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH" LC_ALL=C
umask 077
kit=$(cd -P "$(dirname "$0")" && pwd)
project="${QNX_HUB_PROJECT:?Set QNX_HUB_PROJECT to the folder containing Mac-QNX}"
helper="$project/Mac-QNX/tools/mac.sh"
if [[ ! -f "$helper" || $(shasum -a 256 "$helper"|cut -c1-64) != 2094986ccf986f6c7d79cdaa3d7fc5fa0ca198dfc4cbc44da62abf245c0bd7d4 ]]; then
  echo 'Needs the matching Mac-QNX helper in QNX_HUB_PROJECT.' >&2; exit 2
fi
source "$helper"
precheck --installed
dest="${1:-$project/outputs/Private-QNX-Traces}"
mkdir -p "$dest"
dest=$(cd "$dest" && pwd -P)
out=$(mktemp -d "$dest/trace.XXXXXXXX")
echo "Private capture directory $out"
mkdir "$out/src"
cd "$out"
nonce=$(node -e "console.log(require('node:crypto').randomBytes(16).toString('hex'))")
printf '%s\n' "$nonce" > run-id
date -u '+%Y-%m-%dT%H:%M:%SZ' > started-utc
cp "$kit/../transport.c" src/transport.c
cp "$kit/build.sh" "$kit/send-kev.c" src/
sed "s/RUNID/$nonce/g" "$kit/boot.sh" > src/post_start.custom
/bin/bash -n src/build.sh
/bin/sh -n src/post_start.custom
start_vm
docker image inspect "$host_img" "$guest_img" >/dev/null
docker volume inspect hub8-sdk >/dev/null
vmvol="hub8-image-$nonce"
docker volume create "$vmvol" >/dev/null
echo 'Building with QNX SDP 8. The guest has no network interface.'
COPYFILE_DISABLE=1 /usr/bin/tar --no-xattrs --format ustar -C "$out" -cf - src | \
  host_container -i --network none --volume "$vmvol:/vm" "$host_img" \
  bash -ec 'cd /vm; tar -xf -; test -f /root/.hub-installed; bash src/build.sh' 2>&1 | tee "$out/build.log"
for manifest in program.sha256 image.sha256; do
  docker run --rm --pull=never --platform linux/arm64 --network none --volume "$vmvol:/image:ro" \
    --entrypoint /bin/cat "$guest_img" "/image/$manifest" > "$out/$manifest"
done
cd "$out"
shasum -a 256 -c <(head -4 program.sha256)
program=$(sha program.sha256)
[[ $(head -1 image.sha256) == "$program  program.sha256" ]] || fail 'Program and image records differ.'
docker run --rm --pull=never --platform linux/arm64 --network none --volume "$vmvol:/image:ro" \
  --entrypoint /bin/cat "$guest_img" /image/bin/probe > probe.elf
[[ "$(sha probe.elf)  bin/probe" == "$(sed -n '5p' program.sha256)" ]] || fail 'Probe digest changed.'
cp src/transport.c transport.c
cpus=1
echo "$cpus" > vcpus
echo "Booting QNX 8 x86_64 in QEMU with $cpus virtual CPU(s)..."
runid="hub8-trace-$nonce-$cpus"
log="$out/serial.log"
: > "$log"
docker run --rm --pull=never --platform linux/arm64 --network none --name "$runid" \
    --volume "$vmvol:/image:ro" --workdir /image "$guest_img" \
    -machine pc,accel=tcg -cpu max -smp "$cpus" -m 1024 -display none -monitor none -no-reboot \
    -nic none -serial stdio -kernel output/ifs.bin -drive file=output/disk-qemu.vmdk,if=ide,id=drv0,snapshot=on \
    -object rng-random,filename=/dev/urandom,id=rng0 -device virtio-rng-pci,rng=rng0 \
    >"$log" 2>"$out/qemu.log" </dev/null &
child=$!
quick=0
for ((i=0;i<240;i++)); do
  if grep -aEq "TRACE-$nonce-(END|FAILED)" "$log" || ! kill -0 "$child" 2>/dev/null; then break; fi
  if (( $(wc -c < "$log") > 12582912 )); then break; fi
  if (( i > 0 && i%20 == 0 )); then
    echo "Elapsed $i s. Serial size $(wc -c < "$log")"
  fi
  sleep 1
done
docker stop --time 3 "$runid" >/dev/null 2>&1 || true
wait "$child" || true
runid=
date -u '+%Y-%m-%dT%H:%M:%SZ' > finished-utc

node "$kit/unpack.mjs" "$out"
host_container -i --network none "$host_img" bash -ec '
  source "$HOME/qnx800/qnxsdp-env.sh" >/dev/null
  cd /tmp
  cat > sample.kev
  traceprinter -f sample.kev
' < private.kev > private.trace
node "$kit/pack.mjs" "$out"
node "$kit/../run.mjs" verify "$out"
echo "Verified $out/replay.json"

#!/bin/bash
# Run only in this project's local, already configured QNX 8 installation.
set -euo pipefail
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH" LC_ALL=C
umask 077
if [[ "$0" != /* ]]; then exec /bin/bash "$PWD/$0" "$@"; fi
kit=$(cd -P "$(dirname "$0")" && pwd)
cd "$kit"
name=${1:-replay}
[[ "$name" = replay || "$name" = bridge ]] || exit 2
cpus=${2:-1}
[[ "$cpus" = 1 || "$cpus" = 2 ]] || exit 2
helper="${QNX_HUB_PROJECT:?Set QNX_HUB_PROJECT to the folder containing Mac-QNX}/Mac-QNX/tools/mac.sh"
if [[ ! -f "$helper" || $(shasum -a 256 "$helper"|cut -c1-64) != 2094986ccf986f6c7d79cdaa3d7fc5fa0ca198dfc4cbc44da62abf245c0bd7d4 ]]; then
  echo 'Needs the matching Mac-QNX helper in QNX_HUB_PROJECT.' >&2; exit 2
fi
source "$helper"
precheck --installed
mkdir -p "$kit/runs"
out=$(mktemp -d "$kit/runs/$name-$cpus.XXXXXXXX")
echo "Results in $out"
mkdir "$out/src"
cd "$out"
nonce=$(node -e "console.log(require('node:crypto').randomBytes(16).toString('hex'))")
printf '%s\n' "$nonce" > run-id
date -u '+%Y-%m-%dT%H:%M:%SZ' > started-utc
cp "$kit/../src/$name.c" "$kit/cores.c" "$kit/build.sh" src/
echo "$name" > src/name
cat > src/post_start.custom <<EOF
(
echo
echo HUB-$nonce-BEGIN
uname -s
uname -r
uname -p
/system/bin/hub-cores || exit 1
/system/bin/hub-probe $nonce || exit 1
echo HUB-$nonce-END
) || echo HUB-$nonce-FAILED
EOF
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
shasum -a 256 -c <(head -5 program.sha256)
program=$(sha program.sha256)
[[ $(head -1 image.sha256) == "$program  program.sha256" ]] || fail 'Program and image records differ.'
echo "$cpus" > vcpus
echo "Booting QNX 8 x86_64 in QEMU with $cpus virtual CPU(s)..."
runid="hub8-capture-$nonce-$cpus"
log="$out/serial.log"
: > "$log"
docker run --rm --pull=never --platform linux/arm64 --network none --name "$runid" \
    --volume "$vmvol:/image:ro" --workdir /image "$guest_img" \
    -machine pc,accel=tcg -cpu max -smp "$cpus" -m 1024 -display none -monitor none -no-reboot \
    -nic none -serial stdio -kernel output/ifs.bin -drive file=output/disk-qemu.vmdk,if=ide,id=drv0,snapshot=on \
    -object rng-random,filename=/dev/urandom,id=rng0 -device virtio-rng-pci,rng=rng0 \
    >"$log" 2>"$out/qemu.log" </dev/null &
child=$!
for ((i=0;i<200;i++)); do
  if grep -aEq "HUB-$nonce-(END|FAILED)" "$log" || ! kill -0 "$child" 2>/dev/null; then break; fi
  if (( $(wc -c < "$log") > 1048576 )); then break; fi
  sleep 1
done
docker stop --time 3 "$runid" >/dev/null 2>&1 || true
wait "$child" || true
runid=
date -u '+%Y-%m-%dT%H:%M:%SZ' > finished-utc
grep -aFq "HUB-$nonce-END" "$log" || { tail -n 8 "$log"; tail -n 3 qemu.log; fail 'Incomplete boot'; }
grep -aE '^(CORES |HUB2 |SUMMARY |BRIDGE |RESULT |HUB-.*-END)' "$log"
shasum -a 256 src/* run-id vcpus started-utc finished-utc program.sha256 image.sha256 serial.log > verified.sha256
shasum -a 256 -c verified.sha256 >/dev/null
echo 'Guest returned. Verify rows using the offline checker.'

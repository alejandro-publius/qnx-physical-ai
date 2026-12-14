#!/bin/bash
# Run only in this project's local, already configured QNX 8 installation.
set -euo pipefail
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH" LC_ALL=C
umask 077
kit=$(cd -P "$(dirname "$0")" && pwd)
cd "$kit"
case "$#" in 0) mode=run;; 1) mode=$1;; *) exit 2;; esac
case "$mode" in run|--host|--stage|--two) ;; *) echo 'Use no options, --host, --stage or --two'; exit 2;; esac
helper="${QNX_HUB_PROJECT:?Set QNX_HUB_PROJECT to the folder containing Mac-QNX}/Mac-QNX/tools/mac.sh"
if [[ ! -f "$helper" || $(shasum -a 256 "$helper"|cut -c1-64) != 2094986ccf986f6c7d79cdaa3d7fc5fa0ca198dfc4cbc44da62abf245c0bd7d4 ]]; then
  echo 'Needs the matching Mac-QNX helper in QNX_HUB_PROJECT.' >&2; exit 2
fi
source "$helper"
precheck --installed
node --check "$kit/verify.mjs"
mkdir -p "$kit/runs"
out=$(mktemp -d "$kit/runs/$mode.XXXXXXXX")
echo "QNX Hub  |  Priority pulse proof"
echo "Results in $out"
mkdir "$out/src"
cd "$out"
nonce=$(node -e "console.log(require('node:crypto').randomBytes(16).toString('hex'))")
printf '%s\n' "$nonce" > run-id
date -u '+%Y-%m-%dT%H:%M:%SZ' > started-utc
node "$kit/hub-priority.mjs" emit > src/hub-pulse.c
[[ $(sha src/hub-pulse.c) == d1bb121551892033f1fd0573e91feec107125613d748f6d59102ab74dd2f2987 ]] || fail 'Priority C source changed.'
cp "$kit/build-guest.sh" src/build.sh
cat > src/post_start.custom <<EOF
(
echo
echo PRIORITY-$nonce-BEGIN
uname -s
uname -r
uname -p
/system/bin/hub-priority || exit 1
echo PRIORITY-$nonce-QUICK-END
/system/bin/hub-priority --all || exit 1
echo PRIORITY-$nonce-END
) || echo PRIORITY-$nonce-FAILED
EOF
/bin/bash -n src/build.sh
/bin/sh -n src/post_start.custom
if [[ $mode == --stage ]]; then echo 'Staged. No guest started.'; exit 0; fi
echo 'Checking the host reference with the same C source...'
cc -std=c11 -O2 -Wall -Wextra -Werror src/hub-pulse.c -o "$out/host"
"$out/host" --all > host.txt
cmp host.txt "$kit/host-all.txt"
node "$kit/hub-priority.mjs" verify host.txt
if [[ $mode == --host ]]; then echo 'Host passed. No guest started.'; exit 0; fi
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
shasum -a 256 -c <(head -3 program.sha256)
program=$(sha program.sha256)
[[ $(head -1 image.sha256) == "$program  program.sha256" ]] || fail 'Program and image records differ.'
cpus=1
if [[ $mode == --two ]]; then cpus=2; fi
echo "$cpus" > vcpus
echo "Booting QNX 8 x86_64 in QEMU with $cpus virtual CPU(s)..."
runid="hub8-priority-$nonce-$cpus"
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
for ((i=0;i<1800;i++)); do
  if grep -aEq "PRIORITY-$nonce-(END|FAILED)" "$log" || ! kill -0 "$child" 2>/dev/null; then break; fi
  if (( $(wc -c < "$log") > 1048576 )); then break; fi
  if [[ $quick == 0 ]] && grep -aq "PRIORITY-$nonce-QUICK-END" "$log"; then
    quick=1
    echo "Spot checks returned. Full sweep in progress."
  fi
  if (( i > 0 && i%30 == 0 )); then
    echo "Elapsed $i s. Received $(grep -ac '^P ' "$log" || true) of 96 summaries."
  fi
  sleep 1
done
docker stop --time 3 "$runid" >/dev/null 2>&1 || true
wait "$child" || true
runid=
date -u '+%Y-%m-%dT%H:%M:%SZ' > finished-utc
if ! node "$kit/verify.mjs" "$out" --save; then
  tail -10 serial.log
  tail -4 qemu.log
  fail 'Incomplete or mismatched guest return. Keep the run directory for diagnosis.'
fi
shasum -a 256 src/* run-id vcpus host.txt program.sha256 image.sha256 serial.log quick.txt qnx-all.txt receipt.json > verified.sha256
shasum -a 256 -c verified.sha256 >/dev/null
echo "Verified result saved in $out"
echo 'QEMU guest evidence only. No physical board was used.'

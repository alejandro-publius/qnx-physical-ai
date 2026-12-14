#!/bin/bash
# Uses the existing private Mac-QNX installation only. No installation or sign-in.
set -euo pipefail
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH" LC_ALL=C
umask 077
kit=$(cd "$(dirname "$0")" && pwd -P)
case "${1:-}" in ""|--stage) ;; *) echo 'Expected no argument or --stage.' >&2; exit 2;; esac
if [[ ${1:-} != --stage ]]; then
  helper="$kit/../../../../Mac-QNX/tools/mac.sh"
  if [[ ! -f $helper || $(shasum -a 256 "$helper" | cut -c1-64) != 2094986ccf986f6c7d79cdaa3d7fc5fa0ca198dfc4cbc44da62abf245c0bd7d4 ]]; then
    echo "Use the installed launcher in the QNX-Release/priority checkout. For a different machine use README.md." >&2
    exit 2
  fi
  source "$helper"
  precheck --installed
fi
cd "$kit"
mkdir -p "$kit/../../.hub-local/priority"
out=$(mktemp -d "$kit/../../.hub-local/priority/run.XXXXXXXX")
echo "Run directory: $out"
mkdir "$out/src"
node hub-priority.mjs emit > "$out/src/hub-pulse.c"
cp build-guest.sh "$out/src/build.sh"
nonce=$(node -e "console.log(require('node:crypto').randomBytes(16).toString('hex'))")
cat > "$out/src/post_start.custom" <<EOF
(
echo
echo PRIORITY-$nonce-BEGIN
uname -s
uname -r
uname -p
/system/bin/hub-priority || exit 1
echo PRIORITY-$nonce-END
) || echo PRIORITY-$nonce-FAILED
EOF
/bin/bash -n "$out/src/build.sh"
/bin/sh -n "$out/src/post_start.custom"
if [[ ${1:-} == --stage ]]; then echo "Staged only. Guest not started."; exit 0; fi
start_vm
docker image inspect "$host_img" "$guest_img" >/dev/null
docker volume inspect hub8-sdk >/dev/null
vmvol="hub8-image-$nonce"
docker volume create "$vmvol" >/dev/null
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
[[ $(head -1 image.sha256) == "$program  program.sha256" ]] || fail 'Program and image records differ'
for cpus in 1 2; do
  echo "Booting x86_64 QNX with $cpus vCPU(s)"
  runid="hub8-priority-$nonce-$cpus"
  log="serial-$cpus.log"
  docker run --rm --pull=never --platform linux/arm64 --network none --name "$runid" \
    --volume "$vmvol:/image:ro" --workdir /image "$guest_img" \
    -machine pc,accel=tcg -cpu max -smp "$cpus" -m 1024 -display none -monitor none -no-reboot \
    -nic none -serial stdio -kernel output/ifs.bin -drive file=output/disk-qemu.vmdk,if=ide,id=drv0,snapshot=on \
    -object rng-random,filename=/dev/urandom,id=rng0 -device virtio-rng-pci,rng=rng0 \
    >"$log" 2>"qemu-$cpus.log" </dev/null &
  child=$!
  for ((i=0;i<300;i++)); do
    if grep -aEq "PRIORITY-$nonce-(END|FAILED)" "$log" || ! kill -0 "$child" 2>/dev/null; then break; fi
    if (( $(wc -c < "$log") > 1048576 )); then break; fi
    sleep 1
  done
  docker stop --time 3 "$runid" >/dev/null 2>&1 || true
  wait "$child" || true
  runid=
  node "$kit/guest-return.mjs" "$log" "$nonce" "$program" "qnx-$cpus.txt"
done
cmp qnx-1.txt qnx-2.txt
shasum -a 256 program.sha256 image.sha256 serial-*.log qnx-*.txt > verified.sha256
echo "Both quick returns matched. Files are in $out"

#!/usr/bin/env bash
# Disposable x86-64 Linux SDK environment only. /vm must be an empty writable directory.
set -euo pipefail
umask 077
export LC_ALL=C
cd -P "$(dirname "$0")"
kit=$PWD
out="$kit/${1:?pass stage directory}"
[[ -d /vm && -w /vm && ! -L /vm && -z "$(ls -A /vm)" ]] || { echo 'Use a disposable machine with an empty writable /vm.' >&2; exit 2; }
[[ -f "$HOME/qnx800/qnxsdp-env.sh" ]]
for tool in node python3 file sha256sum qemu-system-x86_64; do command -v "$tool" >/dev/null; done
cpus=$(cat "$out/cpus")
nonce=$(cat "$out/boot-id")
[[ "$cpus" = 2 || "$cpus" = 4 ]]
[[ "$nonce" =~ ^[0-9a-f]{32}$ ]]
(cd "$out" && sha256sum -c inputs.sha256)
cp -R "$out/src" /vm/
cd /vm
bash src/image.sh 2>&1 | tee "$out/build.log"
sha256sum -c build.sha256
cp build.sha256 "$out/"
if [[ -f "$out/sensor-plan.json" ]]; then node "$kit/../climate/guest.mjs" seal "$out"
elif [[ -f "$out/bulk" ]]; then node "$kit/bulk.mjs" seal "$out"
else node "$kit/guest.mjs" seal "$out"
fi
qemu-system-x86_64 -machine pc,accel=tcg -cpu max -smp "$cpus" -m 1024 \
  -display none -monitor none -no-reboot -nic none -serial stdio \
  -kernel output/ifs.bin -drive file=output/disk-qemu.vmdk,if=ide,id=drv0,snapshot=on \
  -object rng-random,filename=/dev/urandom,id=rng0 -device virtio-rng-pci,rng=rng0 \
  </dev/null >"$out/console.log" 2>"$out/qemu.log" &
pid=$!
finish_guest(){ kill "$pid" 2>/dev/null || true; wait "$pid" || true; }
trap finish_guest EXIT
for ((i=0;i<360;i++)); do
  if grep -aEq "HUB-END $nonce|CHECK-|probe line=|Alarm clock" "$out/console.log" || ! kill -0 "$pid" 2>/dev/null; then break; fi
  if (( $(wc -c < "$out/console.log") > 1048576 )); then break; fi
  sleep 1
done
grep -aFq "HUB-END $nonce" "$out/console.log"
echo "Guest finished."

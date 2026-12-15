#!/usr/bin/env bash
# Run inside the disposable image directory, with stdout connected to a file.
# End QEMU after the final HUB-<run id>-END marker. Disk writes are temporary.
set -euo pipefail
arch=${1:?Specify an architecture}
cpus=${2:?Specify the number of virtual CPUs}
[[ $cpus = 1 || $cpus = 2 ]]
case "$arch" in
    x86_64)
        qemu=qemu-system-x86_64
        machine=(-machine pc,accel=tcg -cpu max)
        disk=(-drive file=output/disk-qemu.vmdk,if=ide,id=drv0,snapshot=on)
        ;;
    *) exit 2 ;;
esac
exec "$qemu" "${machine[@]}" -smp "$cpus" -m 1024 -display none -monitor none \
    -no-reboot -nic none -serial stdio -kernel output/ifs.bin "${disk[@]}" \
    -object rng-random,filename=/dev/urandom,id=rng0 -device virtio-rng-pci,rng=rng0

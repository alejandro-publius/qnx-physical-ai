# What changed between QNX test runs?

The Good Engineers published these [qnx-porter runs](https://github.com/thegoodengineers/qnx-porter/tree/8e3ba5784faf392b9f3e978c79a5d07512dad7fb) on QNX 8.0.0 x86_64 in QEMU. Hub compared the archived JUnit reports by name. We then rebuilt the two newer libraries from upstream source and ran focused checks in our own QNX guests. The original results below remain unchanged.

| Library | Earlier JUnit | Later JUnit | Previously passing names absent |
| --- | --- | --- | ---: |
| libxml2 | [2.13.5 · 7/8](https://github.com/thegoodengineers/qnx-porter/blob/f591d9641dbdbb1348a79612ab26f95053794682/ports/libxml2/logs/tests.junit.xml#L2) | [2.15.4 · 7/8](https://github.com/thegoodengineers/qnx-porter/blob/8e3ba5784faf392b9f3e978c79a5d07512dad7fb/ports/libxml2/logs/tests.junit.xml#L2) | 1 |
| libjpeg-turbo | [3.0.4 · 590/590](https://github.com/thegoodengineers/qnx-porter/blob/f591d9641dbdbb1348a79612ab26f95053794682/ports/libjpeg-turbo/logs/tests.junit.xml#L2) | [3.2.1 · 662/662](https://github.com/thegoodengineers/qnx-porter/blob/8e3ba5784faf392b9f3e978c79a5d07512dad7fb/ports/libjpeg-turbo/logs/tests.junit.xml#L2) | 8 |

Fractions count passes among executed tests. The later reports also list 14 skips for libxml2 and two for libjpeg-turbo.

## What happened on our two boots

- **libxml2 2.15.4.** The moved thread group ran three times per boot. Each reported 500 tests with no errors and exited 0. Four of the six runs wrote diagnostics to stderr. The two-vCPU runs printed 100, 102 and 78 lines about entities. A Linux control also printed diagnostics.
- **libjpeg-turbo 3.2.1.** The shared and static encoders reproduced the 8-bit and 12-bit reference checksums for the earlier image on both boots. The comparator rejected a deliberately wrong checksum in every case.

[Check all the counts and build your own retest](retest/README.md). These are independent Hub observations of upstream code. They cannot tell us what happened inside the earlier runs, or whether the project authors use Hub.

## libxml2 moved a test into a larger program

[`testThreads` passed](https://github.com/thegoodengineers/qnx-porter/blob/f591d9641dbdbb1348a79612ab26f95053794682/ports/libxml2/logs/tests.log#L2-L11) in the earlier run. The [later log](https://github.com/thegoodengineers/qnx-porter/blob/8e3ba5784faf392b9f3e978c79a5d07512dad7fb/ports/libxml2/logs/tests.log#L2-L25) adds a passing `testcatalog`. Both record exit 139 for `testapi`. Upstream [removed the standalone program](https://github.com/GNOME/libxml2/commit/481fd6bbee029e15a6a4015e5160a332d7c18cba) after incorporating the thread check into `runtest`. Its overall pass leaves the [conditional thread check](https://github.com/GNOME/libxml2/blob/96498992efa48d52b0e8b83058bd88dbdaf153c1/runtest.c#L5699-L5703) unconfirmed.

On QNX, start in the 2.15.4 source tree with `BUILD` pointing to its build directory.

```sh
"$BUILD/runtest" -v 'Catalog and Threads regression tests'
```

Require exit zero, the named group heading and [500 iterations](https://github.com/GNOME/libxml2/blob/96498992efa48d52b0e8b83058bd88dbdaf153c1/runtest.c#L4989-L5022) with no errors. An [unmatched filter runs every group](https://github.com/GNOME/libxml2/blob/96498992efa48d52b0e8b83058bd88dbdaf153c1/runtest.c#L5897-L5919).

## libjpeg-turbo changed the 12-bit input

Upstream [renamed eight checks](https://github.com/libjpeg-turbo/libjpeg-turbo/commit/2468fdcbc0d72c6e51c9b2681aefd34217d710b5) from `420s-ifast-opt` to `420s-islow-opt` across shared and static builds. The [8-bit checks kept the original input](https://github.com/libjpeg-turbo/libjpeg-turbo/blob/7b4993786d856cbccabfc0ed2f923ba000e326cc/CMakeLists.txt#L1463-L1469). The [12-bit checks](https://github.com/libjpeg-turbo/libjpeg-turbo/blob/7b4993786d856cbccabfc0ed2f923ba000e326cc/CMakeLists.txt#L1665-L1669) switched from [`testorig.ppm`](https://github.com/libjpeg-turbo/libjpeg-turbo/blob/f29eda648547b36aa594c4116c7764a6c8a079b9/CMakeLists.txt#L1462-L1466) to [`monkey16.png`](https://github.com/libjpeg-turbo/libjpeg-turbo/blob/7b4993786d856cbccabfc0ed2f923ba000e326cc/CMakeLists.txt#L1393-L1419). The new [shared](https://github.com/thegoodengineers/qnx-porter/blob/8e3ba5784faf392b9f3e978c79a5d07512dad7fb/ports/libjpeg-turbo/logs/tests.log#L279-L280) and [static](https://github.com/thegoodengineers/qnx-porter/blob/8e3ba5784faf392b9f3e978c79a5d07512dad7fb/ports/libjpeg-turbo/logs/tests.log#L611-L612) passes leave two 12-bit encodes and two output comparisons to verify.

On QNX, point `BUILD` and `SRC` to the 3.2.1 build and source directories. Use an empty output directory and repeat the [original encoding](https://github.com/libjpeg-turbo/libjpeg-turbo/blob/f29eda648547b36aa594c4116c7764a6c8a079b9/CMakeLists.txt#L1157-L1173) and [checksum check](https://github.com/libjpeg-turbo/libjpeg-turbo/blob/f29eda648547b36aa594c4116c7764a6c8a079b9/CMakeLists.txt#L1195-L1218) for each binary.

```sh
for bin in cjpeg cjpeg-static
do
  "$BUILD/$bin" -sample 2x2 -smooth 1 -dct int -opt -precision 12 \
    -outfile "$bin.jpg" "$SRC/testimages/testorig.ppm"
  encoded=$?
  checked=skipped
  if [ "$encoded" -eq 0 ]
  then
    "$BUILD/test/md5cmp" 7af8e60be4d9c227ec63ac9b6630855e "$bin.jpg"
    checked=$?
  fi
  printf '%s encode=%s checksum=%s\n' "$bin" "$encoded" "$checked"
done
```

Both lines should read `encode=0 checksum=0`. A [checksum](https://github.com/libjpeg-turbo/libjpeg-turbo/blob/7b4993786d856cbccabfc0ed2f923ba000e326cc/src/md5/CMakeLists.txt#L1-L3) mismatch calls for a review of the output bytes and build options.

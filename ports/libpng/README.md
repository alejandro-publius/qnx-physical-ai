# libpng · Wait for the last chunk before drawing

An original 3 × 2 grayscale tile lives in memory. Removing its final 12 bytes
takes away the `IEND` chunk but leaves both rows readable. The first display
copies each row as soon as `png_read_row` returns. The second keeps the tile
private until `png_read_end` succeeds. Both displays are memory buffers.

| Input | Status | Pixels drawn row by row | Pixels drawn after validation |
| --- | --- | ---: | ---: |
| Missing `IEND` | rejected | 6 | 0 |
| Complete tile | accepted | 6 | 6 |

## Run on the host

From this directory, use a C11 compiler, `pkg-config` and the host libpng
development package.

```sh
cc -std=c11 -O2 -Wall -Wextra -Werror $(pkg-config --cflags libpng) \
  probe.c $(pkg-config --libs libpng) -o probe
./probe
```

The probe prints the runtime version and counts nonblack pixels. Every pixel
in the tile is nonblack. Exit 0 requires the expected read outcomes and exact
pixel values. To reproduce a regression, move the `memcpy(after, ...)` line
above `png_read_end` and rebuild. The truncated case should report
`after_pixels=6` and the probe should exit 1.

## Try a QNX 8 target

In a configured QNX SDP 8 environment, set `QCC_VARIANT` to your target
compiler variant and `PNG_PREFIX` to a prefix containing the target headers
and libraries for libpng and zlib.

```sh
qcc -V"$QCC_VARIANT" -std=c11 -O2 -Wall -Wextra -Werror \
  -I"$PNG_PREFIX/include" probe.c -L"$PNG_PREFIX/lib" -lpng -lz -o png-probe
```

Run `./png-probe` on that target with any required shared libraries installed.
Record its output separately.

## Recorded results

All 2 cases matched on QNX 8.0.0 x86_64 in QEMU (libpng 1.6.58) and on macOS ARM64 (libpng 1.6.58). The probe reported these runtime versions. The result covers this application test on these two systems. The downloadable test kit includes both text reports.

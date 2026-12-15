# libcurl firmware redirects

A device requests `https://updates.example.invalid/firmware/v2/current.bin`.
The server can point to the next file with a relative `Location` header.
If the updater saves only the origin, it loses the request directory.
The fix is to give libcurl the full request URL before setting the new location
on the same URL handle.

| Location | Before · origin only | After · full request URL |
| --- | --- | --- |
| `board.bin` | `/board.bin` | `/firmware/v2/board.bin` |
| `/board.bin` | `/board.bin` | `/board.bin` |
| `../stable/board.bin` | `/stable/board.bin` | `/firmware/stable/board.bin` |

The leading slash makes the second case work with either base. Testing that
case alone would miss both errors. The probe uses synthetic strings in memory.
It never contacts a server or downloads firmware.

## Run on a host

From this directory, use a C11 compiler and matching libcurl headers and
library with HTTPS and the URL API (`curl_url`, libcurl 7.62.0 or newer).

```sh
cc -std=c11 -O2 -Wall -Wextra -Werror probe.c -lcurl -o /tmp/curl-probe
/tmp/curl-probe
```

The probe prints the runtime libcurl version and both paths for each case.
It exits nonzero if a URL operation fails or either path differs from the table.

## Try a QNX target

Configure QNX SDP 8.0, set `QCC_VARIANT` for your target and set `CURL_PREFIX`
to a matching QNX build of libcurl with its development headers.

```sh
qcc -V"$QCC_VARIANT" -std=c11 -O2 -Wall -Wextra -Werror \
  -I"$CURL_PREFIX/include" probe.c -L"$CURL_PREFIX/lib" -lcurl -o curl-probe
```

Run `./curl-probe` on that target with the matching shared libraries installed.
Record the target, toolchain and output separately.

## Recorded results

All 3 cases matched on QNX 8.0.0 x86_64 in QEMU (libcurl 8.8.0) and on macOS ARM64 (libcurl 8.7.1). The probe reported these runtime versions. The result covers this application test on these two systems. The downloadable test kit includes both text reports.

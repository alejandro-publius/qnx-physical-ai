# zlib · Wait for a complete sensor batch

Three synthetic CSV rows form one batch. The sender calls `Z_SYNC_FLUSH` after
two rows. The first `inflate` call returns `Z_OK` with 12 readable bytes, even
though the final row and checksum have yet to arrive. The early consumer
publishes both rows immediately. The fixed consumer stages the bytes until
`Z_STREAM_END` confirms that zlib checked the Adler-32 trailer.

| Input | Final result | Early consumer | Fixed consumer |
| --- | --- | ---: | ---: |
| Input stops after two rows | `Z_BUF_ERROR` | 12 bytes | 0 bytes |
| Complete batch | `Z_STREAM_END` | 18 bytes | 18 bytes |
| Last checksum bit flipped | `Z_DATA_ERROR` | 12 bytes | 0 bytes |

The probe knows when input ends and has spare output space. In a live stream,
`Z_BUF_ERROR` can also mean the caller needs to supply more input or output
space. Keep the batch private while waiting.

## Run on the host

From this directory, use a C11 compiler with the host's zlib headers and library.

```sh
cc -std=c11 -O2 -Wall -Wextra -Werror probe.c -lz -o probe
./probe
```

The executable generates all inputs in memory and prints the runtime zlib
version and measured counts. Exit 0 requires the expected statuses, byte counts
and contents, including zero early bytes from the fixed consumer in the valid
case. To test the check, change the first `publish(&after, ...)` call's final
argument to `0` and rebuild. The probe should exit 1.

## Try a QNX target

With the QNX development environment configured for your target and matching
zlib headers and library available to the compiler, build with
`qcc -std=c11 -O2 -Wall -Wextra -Werror probe.c -lz -o probe`. Run the resulting
binary on that target with its matching zlib runtime. Host results apply only
to the host. This folder contains original example code and uses an external
zlib installation.

## Recorded results

All 3 cases matched on QNX 8.0.0 x86_64 in QEMU (zlib 1.2.13) and on macOS ARM64 (zlib 1.2.12). The probe reported these runtime versions. The result covers this application test on these two systems. The downloadable test kit includes both text reports.

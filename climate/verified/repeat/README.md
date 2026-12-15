# SHT31 replay on two QNX boots

Run this from the repository root with Node.js 22.14 or newer. The comparison is offline and does not launch a guest.

```sh
node scripts/verify-repeat.mjs
node scripts/verify-repeat.mjs --json
```

Two QNX 8.0.0 x86_64 boots in the same QEMU setup used simulated I²C input. Each tested the original sample, the checksum revision from PR #4 and the bounded repair. **All 89,259 outputs matched byte for byte** across the boots. Each program saw the same 29,753 inputs. Each decoded output is 56 bytes, giving 4,998,504 bytes compared.

## How to audit the comparison

The [verifier](../../../scripts/verify-repeat.mjs) reads the [first recording](../qnx-serial.txt.gz) and the [second recording](qnx-serial.txt.gz). Each contains only the measurement block between the guest's start and end markers, including the markers, with line endings normalized. The second block was extracted from the second boot with `serialBlock` and compressed with gzip. Before extraction, both complete run folders passed `node climate/guest.mjs verify RUN_DIR` against the same checkout.

The two boot IDs differ. The [first](../qnx-build.sha256) and [second](qnx-build.sha256) manifests report different hashes for the observer and boot image. The three sample executables, environment probe and disk image have matching hashes. The verifier rebuilds the plan from the pinned sources and inputs, checks the expected kernel and compiler, decodes both measurements, compares each with the reference model and WebAssembly, then compares each program's complete output buffers. The JSON option prints the boot identifiers, measurement and build digests, input digest and per-client results.

## What the bounded repair demonstrates

The [bounded source](../../bounded.c) has SHA-256 `d0c037611a6b4943cdc411b4463c9f6134cc969be13785f005def5c839ba96eb`. In each boot, 12,800 of the 15,625 six-attempt sequences contained three consecutive failures. The repair stopped in all 12,800 and continued in the remaining 2,825. All three programs accepted a replayed frame whose checksums were still valid.

These measurements concern the sensor test alone. They do not establish the seven-program service-restart result, behavior on physical hardware, an elapsed-time limit or independent third-party reproduction. Hashes verify file consistency and cannot authenticate the machine or operator.

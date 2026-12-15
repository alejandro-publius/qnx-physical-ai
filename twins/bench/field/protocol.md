# Can a supervisor see the failed close?

The LCD, light sensor and temperature sensor programs from [VActTechnologies/QNX_Projects at 31485c4](https://github.com/VActTechnologies/QNX_Projects/tree/31485c4f5e2939fa5c1baa7792ef25aeddae86b5) all hid a failed close. Fixing the library made `smbus_cleanup` return −4 and allowed a later read. Each process still exited 0. Checking the return value in each caller changed its exit status to 1. All nine clean-close controls exited 0. We observed the same sequence on QNX 8.0.0 x86_64 under QEMU, macOS arm64 and Linux x86_64.

| Failed close in each caller | Cleanup result | Process exit | Observer’s next read |
| --- | ---: | ---: | --- |
| Original files | 0 | 0 | Skipped. The mutex was busy and a stale descriptor remained. |
| Library changes only | −4 | 0 | Byte 73 |
| Library and caller changes | −4 | 1 | Byte 73 |

The LCD issued 7,794 simulated transfers per run, the light sensor issued two and the temperature and humidity sensor issued four. These counts exclude the observer’s read.

## Check the saved observations

From the Hub root with Node.js 22.14+ and Git, check the [macOS receipt](host.json), [Linux receipt](linux.json) and [QNX summary](qnx.json) offline.

```sh
node scripts/field-bench.mjs verify
node scripts/field-qnx.mjs verify
```

[The verifier](judge.mjs) checks the 12 input paths and SHA-256 hashes, the proposed patch hash, the host fixture identity, all three sets of build inputs, and each recorded outcome. A receipt digest covers the UTF-8 bytes of `JSON.stringify(packet.data)`. It detects changes and cannot authenticate the person running the test. The [automated tests](../../../tests/field-bench.test.mjs) pin the saved receipt digest and reject inconsistent results even when their checksums have been recomputed.

The second command compares six fields across all 18 observations per platform. It checks transfer count, cleanup result, process exit, cached descriptor, mutex and the next read. The QNX summary contains the three receipt digests and numeric outcomes. The runner validated the build receipts and full logs locally before producing that summary. Only the summary is in this repository. Use a new run to check the underlying build and console files yourself.

## Run the comparison locally

Use a trusted macOS or Linux host with a C11 compiler named `cc` and POSIX threads. Point `QNX_HUB_VACT` at a local copy of the pinned revision. The runner reads only the four files under each of `lcd-1602/src`, `llight_sensor/src` and `tempraturehumidity/src` listed in the receipt. Keep the original CRLF endings on the three callers and LF on the libraries and headers. The check uses file contents and works without Git history in that folder.

```sh
export QNX_HUB_VACT=/path/to/QNX_Projects
node scripts/field-bench.mjs run "$QNX_HUB_VACT" fresh.json
node scripts/field-bench.mjs verify fresh.json
node --test tests/field-bench.test.mjs
```

Choose a new output filename. The runner checks every original file before staging copies, applies the [copy planner’s](../i2c/checkout/copies.mjs) library-only and six-file patches to separate temporary trees with Git, then verifies every resulting file before compilation. Both headers in each tree and the three libraries match byte for byte across callers at each stage. The [host adapter](../i2c/checkout/host.c) can therefore share one library and one set of status codes. This directory contains observations and verification logic. The downstream callers remain in your own checkout.

## Run the callers on QNX

Use the same trusted checkout and the [configured guest runner](../i2c/checkout/README.md#run-a-new-qnx-comparison). The recorded target was QNX OS 8.0.0 x86_64, QEMU, two virtual CPUs and QNX SDP 8.0 with `qcc -Vgcc_ntox86_64` (GCC 12.2.0). Keep the new stages outside the source tree.

~~~sh
work=$(mktemp -d)
node scripts/field-qnx.mjs stage "$QNX_HUB_VACT" "$work/stages"
node scripts/field-qnx.mjs boot "$work/stages" original
node scripts/field-qnx.mjs boot "$work/stages" libraryOnly
node scripts/field-qnx.mjs boot "$work/stages" checked
node scripts/field-qnx.mjs collect "$work/stages" "$work/outcomes.json"
node scripts/field-qnx.mjs verify "$work/outcomes.json"
~~~

Staging checks all inputs and prepares private build trees. Each boot command requires a configured runner. On macOS set `MAC_QNX` to your configured installation. On Linux use a disposable SDK environment with a fresh empty writable `/vm` for **each** boot and keep the same stage directories between runs. The collector checks all three local runs before writing a new file. Keep the stage directories, build outputs, third-party source and full logs private.

## What the fixture exercises

Each QNX boot runs one version of the three callers. The test sends real `devctl` requests to a virtual I²C resource manager. It terminates the service before cleanup to exercise a failed close. A second instance provides the marker byte 73. The clean control leaves the service running until the close completes.

The [host runner](../i2c/checkout/suite.mjs) compiles each complete caller as `sample_main` with the original or patched open, close and cleanup helpers. It supplies the five status definitions from the pinned header, initializes the POSIX mutex, simulates transfers and bypasses delays and signal registration. Sensor loops stop after one iteration. Each clean or failed close runs in a separate process. The descriptor is real and backed by `/dev/null`. Closing it before cleanup produces `EBADF` on the library’s close.

After the caller returns, a worker tries to acquire the mutex. If the lock is free and the cached descriptor has cleared, [the observer](../i2c/recovery/application.c) requests a byte from the replacement simulated service in the same process. The observer performs that read. The caller itself never retries.

Each platform runs three seven-client comparisons. The 18 downstream observations cover three callers, three versions and two close conditions. The other 24 observations come from four Hub reference clients and serve as controls. The fixture tests the individual callers. The downstream build system, physical devices, sensor readings and hardware timing are outside this experiment. The [source survey](../../../docs/reuse.md) links to each caller and explains the scope of the sample.

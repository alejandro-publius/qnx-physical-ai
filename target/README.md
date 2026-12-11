# First real target run

**What this proves:** two distinct processes exchanged the supplied observations through a named QNX 8 local service; the replies matched a declared oracle. The fixture is entirely synthetic. This is not a robot controller, a safety certification, a hardware benchmark, or a measured hard real-time bound.

## On the development host

On an Apple Silicon Mac, a working Docker client is not an installed QNX SDK, and a Linux container is not a QNX target. [QNX's Mac development guide](https://qnx.software/en/blog/2026/how-to-use-macos-to-develop-for-qnx) describes using the Linux host tools in an Ubuntu container to cross-compile. Follow that guide with your own activated and deployed SDP 8.0 entitlement, not a third-party image or an entire home directory copied into a container. A myQNX account alone does not establish an entitlement.

For the least ambiguous target, use a supported **Ubuntu 22.04 or 24.04 QEMU host** following [QNX's QEMU guide](https://www.qnx.com/developers/docs/qnxeverywhere/com.qnx.doc.target_images/topic/qsti_qemu/about.html). Obtain `com.qnx.qnx800.quickstart.qemu` via your authorized QNX Software Center installation. The [official launch instructions](https://www.qnx.com/developers/docs/qnxeverywhere/com.qnx.doc.target_images/topic/qsti_qemu/getting_started.html) unpack the image, source the SDP on the Linux host, and run `mkqnximage --run` from the unpacked image directory. Do **not** assume this VM runs natively via macOS Docker or that Apple Silicon provides x86 KVM acceleration. An alternative is a separately available [supported Raspberry Pi 4 or 5 with the QNX target image](https://www.qnx.com/developers/docs/qnxeverywhere/com.qnx.doc.target_images/topic/qsti/install.html).

1. In a clean *source* checkout, record the full revision (`git rev-parse HEAD`). Have source changes reviewed and committed first; a dirty tree cannot be identified by HEAD alone.
2. In the **licensed build shell** where `qcc` is available, run:

   ```sh
   make -C native qnx QNX_VARIANT=gcc_ntox86_64
   cksum < native/build/parcel-qnx
   ```

   For the ARM64 Pi target select `QNX_VARIANT=gcc_ntoaarch64le` instead. Record the variant, toolchain installation version, opaque source revision, and binary checksum in your build notes. If the build fails, there is no target binary or guest evidence to report. Do not include license data or an environment dump.
3. Transfer only `native/build/parcel-qnx`, this folder's two capture/verification scripts, `bench.csv`, and `expected.csv` into one writable working directory on an isolated authorized guest. Use your normal guest transfer process. Do not publish proprietary toolchains or vendor VM images.

## In the QNX guest terminal

Use the **guest's** terminal. No root account or hardware I/O should be necessary for the demo. If the image's policy denies local named IPC, stop; retain the error and use a properly provisioned test image rather than disabling its security policy.

```sh
uname -srm
chmod u+x ./parcel-qnx
# Replace FULL_SOURCE_COMMIT with the real 40- or 64-digit revision from the build.
sh ./capture-guest.sh ./parcel-qnx bench.csv expected.csv run-001 FULL_SOURCE_COMMIT
cat run-001/status.txt run-001/receipt.txt run-001/comparison.txt
cat run-001/verdicts.csv
```

The capture refuses non-QNX or non-v8 systems, as well as an existing output directory. It starts its own `serve` instance, waits for its fresh ready signal, and launches `feed --timings` as a separate client. Registration and feed have finite waits. It cleans up only its own processes, never a separately running demo. A failed or interrupted recording retains the available logs and has no PASS receipt. If another server is running, finish that session yourself or use a fresh guest. Capture never changes networking, licenses, machine configuration or real-world devices.

The checker verifies *ordered observation identities* plus decisions, not just totals: normal samples establish CONTINUE; a missing reading forces HOLD; only two new clear samples recover. It also checks a service restart, an old-epoch message, the exact 300 mm toy threshold and a below-threshold reading. The authored 12-observation fixture expects **8 HOLD + 4 CONTINUE**. These are expectations; they become observed results only after a real run. For a new fixture, supply its own independent expected CSV with the same headers and both verdicts.

## The evidence packet

| File | Meaning |
|---|---|
| `receipt.txt`, `status.txt` | Guest-reported OS, release, machine and processor; caller-supplied source revision; input, binary and response CRCs; UTC start and finish; client exit and PASS/FAILED. A CRC detects transcription errors and is not a signature or authenticity attestation. |
| `input.csv`, `expected.csv`, `verdicts.csv`, `comparison.txt` | Actual delivered fixture, predeclared oracle, native replies and row-by-row comparison result. |
| `server.stdout`, `server.stderr` | Server startup and diagnostics from this run. |
| `timings.csv`, `timing-summary.txt` | Individual client round trips and observed min/mean/max for this particular run. These include IPC and request handling. Do not market them as hard real-time guarantees or physical measurements. |

To make the run independently inspectable, retain the raw output directory, match the binary checksum to the build, and record the guest terminal showing its OS identity, the capture command, PASS, and the rows before/after the gap. A browser replay or cross-compile alone does not establish guest execution. Review for personal data before sharing; do not publish the guest image or any credential. Do not present the source revision as cryptographically attested or the PASS as proof of physical robot use.

## Host-only regression checks

From the project root, after the portable build:

```sh
make -C native native-host
sh target/test-host.sh ./native/build/parcel-host
```

The suite compares the portable program against this same fixture and rejects changed verdicts, identities, partial/truncated, empty, and duplicated outputs. It checks the guest capture cannot manufacture a result on macOS/Linux. Without a binary argument it only tests parser plumbing. Neither mode writes a claimed native QNX receipt.

Keep exploratory round-trip timings local. The [non-commercial QNX Development License Agreement](https://www.qnx.com/nc_qdl) may restrict publishing evaluations of QNX software; follow the agreement and obtain any required permissions. In the contest materials, report our application's fixture verdicts and environment rather than OS-performance claims.

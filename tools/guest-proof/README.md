# Why a passing Mac build still needs QNX

The I²C service stops before cleanup. The QNX library returns `-4`, yet the uncorrected LCD caller exits `0`. The repaired caller exits `1`. The same process can read byte `73` from a replacement service in both cases. Reporting an error and recovering are separate checks.

## Check the recordings offline

Use Node.js 22.14+ and Git on macOS or Linux. Run from the Hub root. The verifier creates temporary files and invokes Hub's actual strict review command. It runs no sample binaries and needs no SDK, VM or network.

```sh
node tools/guest-proof/check.mjs
node tools/guest-proof/check.mjs --json
node --test tools/guest-proof/check.test.mjs
```

A successful verification exits 0 only when all positive and negative controls behave as expected. Bad evidence or a failed check exits 2. The JSON includes complete hashes, serial line ranges, raw observations, source transitions and individual review decisions.

| Reviewed QEMU console | Rows | What to check |
| --- | ---: | --- |
| [probe.serial.gz](probe.serial.gz) | 48 | Four library revisions, four service conditions and three repeats |
| [sweep.serial.gz](sweep.serial.gz) | 896 | 64 revisions, seven clients and two close conditions |
| [repeat.serial.gz](repeat.serial.gz) | 88 | One clean and one failed close per distinct client build. All 44 client hashes and the service hash match the sweep |
| [seven.serial.gz](seven.serial.gz) | 18 | The revised patch on two virtual CPUs. Four LCD controls plus 14 client observations |

The 1,050 rows include intentional failures, controls and repeats. The consoles have distinct boot IDs. All four manifests list the same resource manager binary digest (`79f1d33bbddd`) and the same service and probe sources. The first three agree with the [restart records](../../twins/bench/i2c/recovery/README.md). The fourth matches the [seven-program receipt](../../climate/verified/seven-qnx.json). The verifier reconstructs the source and observer for each schedule, checks the input manifests and compares the recorded build hashes. The combined job has [36 staged files](../../climate/verified/seven-inputs.sha256).

The gzip files preserve the reviewed serial bytes including CRLF, startup text and terminal control codes. Hash the full console before normalizing it. The final boot's full SHA-256 starts with `cd34d61535c5`. Its measured block starts with `07b4b833496e` when hashed with LF from HUB-START through HUB-END, excluding a final newline. Both values appear in the JSON.

Inspect the seven-program bytes independently on a Mac. The filter prints just the marked section.

```sh
gzip -dc tools/guest-proof/seven.serial.gz | shasum -a 256
gzip -dc tools/guest-proof/seven.serial.gz | tr -d '\r' | sed -n '/^HUB-START /,/^HUB-END /p'
```

## Read the failed close

In the combined run, `7 1 APP 7 4 9 -4 1 0 0 73 0 0 1` means executable 7, fault enabled, SHT3x client 7, four transfers, close errno 9 (EBADF), cleanup −4, caller return 1, no cached descriptor, free mutex, next byte 73, successful follow-up read and cleanup, process exit 1. The [test harness](../../twins/bench/i2c/recovery/application.c) makes the read after the sample returns. The [probe](../../twins/bench/i2c/recovery/probe.c) checks the lock from another thread and waits for the first QNX resource manager to exit. The virtual service uses 42 for the first generation and 73 for its replacement.

| SHT3x revision | Console line | Cleanup | Exit | Probe | Binary SHA-256 prefix |
| --- | --- | ---: | ---: | --- | --- |
| Original | sweep 32 | 0 | 0 | Skipped, lock busy | `445698a65693` |
| Library repaired | sweep 494 | −4 | 0 | 73 | `cbdfd22cae43` |
| Caller repaired | sweep 914 | −4 | 1 | 73 | `b27fb261f655` |
| [Revised sensor](../../climate/bounded.c) | seven 39 | −4 | 1 | 73 | `c8cd88e15c0a` |

The last two observations agree. Their sources and build hashes differ. Only six programs in [the patch](../../climate/all-seven.patch) match the old archive. Hub blocks the host-only review and accepts the exact returned QNX record. The verifier also changes the failure limit from 3 to 4 in a temporary patch, checks that it is valid, and confirms the old evidence is rejected. It changes the known-bad LCD control to claim that the caller reported the error and verifies rejection both before and after recalculating the checksum.

The seven-program job checks cleanup and subsequent access. The [sensor fault suite](../../climate/README.md) measures the retry policy separately. These records show consistency with a recorded QNX 8.0.0 x86_64 guest and virtual I²C service. They cannot authenticate a machine, operator or capture time, establish physical behavior, or verify actual executable contents from hashes alone. Someone who controls the recorder can fabricate evidence.

## Record and review a private run

Use the [configured QNX runner](../../twins/bench/i2c/checkout/README.md#run-a-new-qnx-comparison) with a trusted checkout, a C11 compiler and a fresh output path. The Mac route needs the prepared Mac-QNX environment and MAC_QNX set. The Linux route needs a disposable x86-64 SDK machine with an empty writable /vm. The scripts build a snapshot guest without a network interface. The SDK and guest images stay local.

```sh
mkdir -p .hub-local
node scripts/check-sensor-stack.mjs qnx .hub-local/my-run
node tools/guest-proof/review.mjs .hub-local/my-run
```

The first command starts the configured runner. The second only reads a completed run, checks its original stage, manifests and console with [verify-seven](../../scripts/verify-seven.mjs) and repeats the strict review controls against that run's receipts. A staged job alone fails this check. Keep private run directories and unreviewed logs local.

For a host-only rehearsal, use a different new path. The second command should exit 1 because the revised sensor still needs target evidence.

```sh
mkdir -p .hub-local
node scripts/check-sensor-stack.mjs stage .hub-local/rehearsal
node scripts/review-patch.mjs climate/all-seven.patch --result .hub-local/rehearsal/stack.json --strict --brief
```

## Check the sensor recordings with Python

Run `python3 -I -B tools/guest-proof/sensor.py` from the Hub root with Python 3.9+. Add `--json` for hashes and counts or `--capture FILE.sr` to compare the [original sigrok capture](../../climate/NOTICE.md). This separate check uses only the standard library. It decodes two recorded QNX boots and recomputes the expected bytes for 29,753 cases per client. The table counts accepted frames, including a stale replay with valid checksums.

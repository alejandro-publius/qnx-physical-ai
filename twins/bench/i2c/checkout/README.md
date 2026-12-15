# Check a QNX sample checkout

Does a caller report a failed close and leave its library ready for the next user? Run these commands from the extracted kit. From a full Hub checkout first change to `twins/bench/i2c`. Use Node.js 22.14+, Git, a C11 compiler named cc and POSIX threads on macOS or Linux. Only compile trusted code. No device or SDK is needed for the host tests.

## Try a review in two directories

```sh
node checkout/check.mjs init library before
node checkout/check.mjs init fixed after
node checkout/check.mjs test before before.json --junit before.xml
node checkout/check.mjs test after after.json --junit after.xml
node checkout/check.mjs compare before.json after.json --report review.md
node checkout/check.mjs verify after.json after
```

The Markdown report names the changed files, any regressions, the matching QNX builds and each unresolved input. It includes hashes and observations. It omits local paths and source text. Review it locally alongside both JSON files.

The first test deliberately exits 1. Both common library changes have been applied, yet four clients silently ignore the error. The second exits 0. Three direct callers and the PCA9685 wrapper now propagate it. Open the two JSON files in the offline reviewer's **Test a fix → Seven samples** view. Put the earlier version on the left. The order can be reversed to check how Hub reports regressions.

## Change one program

Use your own trusted checkout of [QNX's Raspberry Pi samples](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/tree/4d3db29046f3a732508f976bcb94970326838aba) in place of either example. Hub copies 11 source files to scratch space. It leaves your checkout untouched. The examples include only those files, the source license and attribution. They have no Git history. `init original NEW_DIR` reconstructs the unpatched sources.

In after/lcd-1602/c/src/lcd-1602.c, replace the cleanup test with `(void)smbus_cleanup(BUS);` and leave the final return 0. Test again into a new output.

```sh
node checkout/check.mjs test after reverted.json
node checkout/check.mjs compare after.json reverted.json
node checkout/check.mjs verify after.json after
```

Expect one regression and six matching QNX inputs. The last command rejects the stale record. A differently written correct fix can pass the host checks even when its own target coverage is missing. Matching uses the exact source, shared library, header and, for the PWM application, both wrapper files. One change to the shared library invalidates every dependent match. Matching inputs refer to a saved build and its measurements, never a new run of the whole checkout.

### For continuous integration

```sh
cmake -S checkout -B build -DHUB_CHECKOUT="$PWD/before"
ctest --test-dir build --output-on-failure
```

The failing example is intentional. Configure with a repaired checkout to obtain a passing run. The CLI returns 0 for a passing set, 1 for observed failures and 2 for malformed input, an incompatible source layout, a build failure or an incomplete observation. JUnit includes both conditions for each of the seven clients. Use a new file for each export.

## Run a new QNX comparison

With a trusted revision and a configured isolated QNX SDP 8 environment, run the following from the same directory. The example uses the original before tree. On a configured Mac set MAC_QNX to the absolute path of the Mac-QNX installation. On a disposable x86-64 Linux SDK machine see [the Linux runner](../recovery/linux-guest.sh). It needs an empty writable /vm, Node.js, QEMU and an activated installation under $HOME/qnx800. Neither route supplies the SDK.

```sh
node checkout/check.mjs stage before inspect-only
node checkout/check.mjs qnx before guest-before
node checkout/check.mjs verify guest-before/result.json before
```

Staging prepares private build inputs only. The qnx command creates a separate stage, launches the configured guest, then checks and writes a compact result. Use a new output directory for each command. Exit 1 is expected on the before example. To collect an existing completed stage, run `node checkout/check.mjs collect DIR`. Only the result.json is intended for review. Keep the source, images, credential files, full console log and work directories private.

The target is QNX 8.0.0 x86_64 QEMU with two virtual CPUs and qcc -Vgcc_ntox86_64 GCC 12.2.0. The guest runs nine clients twice. Two known LCD implementations exercise failing and passing behavior, followed by all seven applications built from your checkout. The observer checks the fixture, target, order, 18 observations and build entries. The checks detect accidental changes. A collaborator with control of the runner can fabricate evidence. Checksums cannot identify a person.

## Limits

This is a regression test of the seven pinned I²C application interfaces, the expected command counts and the cleanup contract. It expects matching paths, function signatures, return codes 0 and 1, the sample loop controls and the original helper layout. Host builds use the original open and cleanup helpers, initialize a static mutex for POSIX, use real descriptors on /dev/null and a real second thread, and simulate transfers. A host close failure is a preclosed descriptor. In QNX a virtual resource manager exits before cleanup. A probe in the same process attempts a fresh read only if the worker acquired the lock and the stale handle is gone. Seeing byte 73 identifies the second generation. The sample itself does not retry.

A clean shutdown test can miss individual write failures. Use **LCD writes** for the byte stream and the 7,794 fault positions. No physical device, hardware timing or independent tester is implied. On December 14, 2026 the QNX 8 guest ran the revised SHT3x client with the six other programs. All 14 observations matched the host and all four LCD control rows passed. The original archive covers six of those seven builds. The separate guest run supplies the SHT3x result. See [source credits](NOTICE.md).

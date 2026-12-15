# Did the fix reach the app?

Run seven QNX C sample programs against six versions of the I²C cleanup path.
Each version gets two ways to produce a close failure, each paired with a clean
control. The [QNX 8.0.0 recording](qnx.txt) and [macOS arm64 run](host.txt)
each contain 168 observations. All 168 match, including all 84 clean controls.
The QNX run used an x86_64 QEMU guest with two virtual CPUs and QNX SDP 8
(`qcc -Vgcc_ntox86_64`). The bus, locks and timing are simulated. In OS mode the
failed close uses a real private descriptor for /dev/null in the guest.

Run `node recording.mjs` to check the recorded result against the pinned runner,
host observations, boot identifier, [observation script](qnx-observe.sh) and
[recorded build hashes](qnx-build.sha256). The binary and image hashes
describe the original build. No SDK, image or executable is distributed.
These are checks for internal consistency. They cannot authenticate a machine.

## Keep the check on a later revision

Use Node 22.14+, Git and a C11 compiler on macOS or Linux. In the test kit
run `node keep.mjs --demo` from a fresh folder. In the repository run
`node twins/bench/i2c/keep.mjs --demo` from the root. This writes
`review.json` in the current directory and refuses to overwrite it. Open
**Wrapper → Open report** to inspect the return.

The demo builds three temporary source trees in sequence. Direct caller fixes
report 12 of 14 faults. The checked wrapper reports all 14. A deliberate
later change keeps the checked call but returns zero, bringing the result
back to 12 of 14. Each revision keeps 14 of 14 clean controls. The first
two are checked against the corresponding QNX observations. The third is
a host-only regression. Demo success means the regression was caught.

To check an actual revision, run `node keep.mjs --check /path/to/samples`
from the kit. This compiles and executes local C code. Only point it at a
trusted checkout with the same directory layout, helper definitions and
status contract as the pinned samples. It reads the selected 11 source
files, builds in a temporary directory and writes a report in the current
directory. Use a new results folder for each run. In CI, exit 0 means all
28 checks passed, 1 indicates a missed failure or a broken control and
2 indicates a setup or execution error. The digest identifies these files,
not the whole repository. The browser checks data shape and recomputes every
decision from the observations. Uploaded reports are self-reported. No
source is executed by the browser.

## See the difference in Hub

From the Hub repository root run `npm start` and choose **Labs → Wrapper test**.
Select **PCA9685 controller** under **Library + apps**. The failed close
reaches the library as `EBADF`, and cleanup returns −4. The wrapper drops
the value, so the program exits 0. Select **View wrapper fix** to see exit 1.
Switch to **Clean control** to see every exit return to zero. **Run on host**
rebuilds the programs and starts fresh host processes. The page also exports
the observed rows as CSV and the pinned sources, edits and runner as a ZIP.
The compact table uses *Both* for the library and direct callers and *Full*
for the additional checked wrapper.

## Reproduce offline

Use Node.js 22.14+, Git, a POSIX shell and a C11 compiler called `cc`.
In the repository change to `twins/bench/i2c`. In the downloaded kit, use the
unzipped root. The commands below do not require a network connection.

```sh
node run.mjs --verify host.txt
node run.mjs > fresh.txt && node run.mjs --verify fresh.txt
node compare.mjs sources
```

The second command checks the new run against the fixed expectations. The third
independently checks lock release and reopening in the descriptor helpers.
Both tests use temporary build directories. The checkout stays unchanged.

| Revision | Apps reporting the forced failure per mode | Clean exits per mode |
| --- | ---: | ---: |
| Upstream | 0/7 | 7/7 |
| PR #3 | 0/7 | 7/7 |
| PR #3 and library edit | 3/7 | 7/7 |
| PR #3 and three direct caller edits | 0/7 | 7/7 |
| PR #3 with library and direct caller edits | 6/7 | 7/7 |
| All changes including checked wrapper | 7/7 | 7/7 |

**Review policy.** A required close that fails should produce the documented −4
cleanup result and a nonzero application exit. Both should be zero on success.
A project may intentionally make cleanup best effort. A zero exit also says
nothing about a message written to stderr. These are shared handling patterns
across seven examples, not seven separate defects.

**The extra program.** Commit `d281894` froze the exit policy and a narrow
caller edit based on six examples before this review added the PCA9685 main.
The direct edit leaves its wrapper unchanged. The original failure remains
in the fifth column. After inspecting that result we added a checked variant,
so the final 7/7 is a regression result on known cases. The old void function
keeps its signature. Its new sibling reports the bus cleanup status only.
The driver’s other teardown operations are outside this check.

**Patch order.** Start with the PR #3 I²C revision. Review [cleanup.patch](cleanup.patch),
[clients.patch](clients.patch) and [wrapper.patch](wrapper.patch). The runner
applies those exact diffs to fresh copies and verifies the original input
hashes against [pins.json](pins.json). The one-line return change was submitted separately against main in [PR #13](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/13). The caller and wrapper changes are local proposals. The browser accepts no user-defined program, path or command.
This is a fixed case study, not an automatic reviewer for arbitrary repositories.

## How to read a record

Each row records the revision, client ID, mode, close condition, the marker
`OBS`, transfer count, close attempts, EBADF flag, cleanup status, main's return
and the separately observed process exit. The order and sample IDs come from
[matrix.mjs](matrix.mjs). Missing, reordered, inconsistent and unexpected
observations fail validation. The digest binds the fixture manifest, patches,
test code and image builder. It detects drift against a trusted copy. It
cannot authenticate a machine or user.

* In `mock` mode, the harness supplies a successful close or a simulated EBADF.
* In `os` mode, the OS opens a private descriptor for `/dev/null`. The failure
  case invalidates it immediately before the close under test, in a single
  thread without intervening opens. The host must return EBADF.
* Both modes use the complete selected application sources, the descriptor
  helpers extracted from the pinned library, and simulated bus transfers,
  locks, signals and delays. Long-running acquisition loops stop after one
  iteration. No physical I²C bus, device operation, driver restart, timing or
  concurrent recovery is exercised.

## QNX 8 guest path

In this checkout the optional launcher `Run-I2C.command` expects the
existing matching Mac-QNX installation next to the repository. It reuses
the private Hub VM, its installed SDK and local images. It uses the original
VM lock and starts no installer. The image builder and guest have no network.

```sh
./Run-I2C.command --check
./Run-I2C.command
```

The first command stages a disposable build and checks shell syntax. Only
the second attempts a boot. A successful serial check stores its matched
block in the local Hub state. Reload the page and choose **QNX 8**. A failed
run cannot replace an earlier recording. Treat a saved guest run as a replay.

The portable kit omits the Mac launcher, SDK and image. On a configured QNX
SDP 8 Linux host, `node run.mjs --stage NEW_DIRECTORY` produces the C inputs,
`build.sh` and `observe.sh`, and prints a fresh boot ID. From that directory,
run `sh build.sh` in the configured SDK shell. Include the produced
`bin/hub-case*` binaries under `/system/bin/` in a disposable x86_64 guest.
Run `sh observe.sh` in the guest. On the host use
`node run.mjs --guest SERIAL_LOG BOOT_ID` from the kit root to check its output.
The verifier checks the boot ID, QNX 8.0 x86_64 identity and the same 168
observations. A host recording cannot be imported as a guest run.

## Sources and notices

The files in `sources/` are unmodified, renamed public inputs from the QNX
Raspberry Pi Hardware Component Samples at `4d3db29` and the I²C PR at
`da92b86`. See [pins.json](pins.json) for exact source paths and hashes.
Copyright BlackBerry Limited, with the years indicated in each source.
[Apache License 2.0](Apache-2.0.txt) applies to those sources and their patch
context. The PCA9685 implementation also retains the Adafruit permission
notice. Hub's three patch files describe the changes to the temporary copies.
The recovery changes in PR #3 are credited to Mohit242-bit.

## Additional check of the library helpers

The helper can recover while the application still sees an incorrect success
code. This host test checks those two properties independently. It runs only
the pinned descriptor helpers, with open, close and mutex operations replaced
by test doubles. No physical device, QNX driver or real-time scheduling is
involved.

### What changed

[QNX's public header](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/blob/4d3db29046f3a732508f976bcb94970326838aba/common/rpi_i2c/public/rpi_i2c.h)
defines `I2C_ERROR_CLEANING_UP` as −4 for a disconnection failure.
[The implementation](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/blob/4d3db29046f3a732508f976bcb94970326838aba/common/rpi_i2c/rpi_i2c.c#L280-L292)
already sets that value in a local variable, then unconditionally returns zero.

[Mohit242-bit's pull request #3](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/3)
addresses resource recovery. The status issue predates the proposal. Hub's
independent [one-line follow-up](cleanup.patch) returns the computed status.
It applies on top of the reviewed I²C change. No upstream submission has been made.

| Simulated result | QNX main | PR #3 | PR #3 and follow-up |
| --- | --- | --- | --- |
| Unlock after failed open | No | Yes | Yes |
| Unlock after failed close | No | Yes | Yes |
| Forget unusable descriptor | No | Yes | Yes |
| Reopen and clean up after the failure | Skipped, state still held | Yes | Yes |
| Public status after failed close | 0 | 0 | −4 |
| Successful and repeated cleanup | 0 | 0 | 0 |

The runner resets the lock counter between independent fault cases. The
reopen check runs only when the lock is released and the descriptor cleared.
A zero in its output otherwise means recovery was unavailable to test.
The test does not exercise SPI, concurrent execution, real I/O or QNX DDK code.

### Reproduce

Use a host with Node.js 22.14+, Git and a C11 compiler. From the Hub root (skip the first line in the kit),
run the commands below to fetch three pinned inputs in memory. Each file
must match its SHA-256 before any code is extracted.

```sh
cd twins/bench/i2c
node compare.mjs --download
```

For offline comparison, place the three files below in a directory and
pass its path instead of `--download`. No external repository is modified.

| Filename | Pinned input |
| --- | --- |
| upstream.c | [QNX main at 4d3db29](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/blob/4d3db29046f3a732508f976bcb94970326838aba/common/rpi_i2c/rpi_i2c.c) |
| pr3.c | [Proposed I²C change at da92b86](https://github.com/Mohit242-bit/Raspberry-Pi-Hardware-Component-Samples/blob/da92b8628e80d15c1716afc2cf945e75d8936316/common/rpi_i2c/rpi_i2c.c) |
| rpi_i2c.h | [Public return codes at 4d3db29](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/blob/4d3db29046f3a732508f976bcb94970326838aba/common/rpi_i2c/public/rpi_i2c.h) |

The I²C source file in the pull request's original base at `fb1f9df` has
the same Git blob as the pinned main revision. The comparison checks the
amended source digest too. A successful exit means all three versions
exhibited their expected behavior, including the two incorrect successes.

### Attribution

Patch context from QNX Raspberry Pi Hardware Component Samples,
copyright (c) 2024 BlackBerry Limited, under [Apache 2.0](Apache-2.0.txt).
The release and recovery fixes in PR #3 belong to Mohit242-bit. QNX Hub
contributes the status return change and this separate regression test.

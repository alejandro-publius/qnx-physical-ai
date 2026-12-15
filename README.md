# QNX Hub

QNX Hub helps maintainers review patches for open source QNX projects. Find a project in the local marketplace, fork its tests and send back a fix with evidence anyone can check offline.

## Would you approve a fix that passed all 64 checks?

An observer holds a notification from request 41. At request 553, the eight-bit counter reads 1 again and the old notification looks current. A nine-bit counter passes all 64 identity checks on the inputs from two QNX recordings. **It fails at request 1065** when we keep the same sender running longer on the host.

[![The old pulse fools eight bits at R553 and nine bits at R1065. Holding the ticket rejects it at both points. R1065 is a host result.](docs/pulse-boundary.svg)](tools/pulse-guard/README.md)

**[Download the source ZIP](https://github.com/alejandro-publius/qnx-physical-ai/archive/refs/heads/main.zip)** · [Five-minute codelab](docs/pulse-codelab.md) · [Test your own C guard](tools/pulse-guard/README.md)

1. Extract the ZIP and open [QNX-Hub-Replay.html](trace/examples/fifo/QNX-Hub-Replay.html) from `trace/examples/fifo/`. No SDK or board required.
2. Choose **Hold ticket until checked**. The observer rejects the old pulse and keeps the real alert. Choose **Add 3 ms** to see a correct decision miss its time budget.
3. To test beyond the recordings, run `node tools/pulse-guard/check.mjs` from the project root on macOS or Linux with Node.js 22.14+ and a C11 compiler. The ticket rule passes 2,052 decisions in a fresh two-process run using POSIX pipes.

The four recorded QNX 8.0.0 x86-64 QEMU boots cover two experiments. One checks event orderings. The other uses pulses and synchronous acknowledgments between two processes. See the R553 rows for [one vCPU](trace/examples/fifo/evidence/bridge-1/serial.log#L40-L41) and [two vCPUs](trace/examples/fifo/evidence/bridge-2/serial.log#L40-L41). AArch64 builds are compile-only.

Verify the recordings and compare the three JUnit reports locally with Node.js 22.14+ and Python 3.

~~~sh
node trace/examples/fifo/native/verify.mjs
node scripts/verify-pulse-review.mjs
~~~

[How to build and capture on QNX](trace/examples/fifo/native/README.md) · [Compare results in CI](tools/port-review/GATE.md)

## Find the regression hidden in a jump from 4/7 to 6/7

A service stops. All seven programs can read again. Can the supervisor still tell which cleanup calls failed?

**[Review the patch](QNX-Hub-Challenge.html#35-61)** in a desktop browser after extracting the source. The review opens on sets 35 and 61. Pick any program that lost a pass and choose **Check my review**. You can inspect the original QNX output before deciding. No SDK, account or board required.

**Try the handoff.** Download the review kit before switching pairs. It includes the set 63 repair. In another copy you trust, review the same pair and choose **Verify a returned kit**. The unopened ZIP must match. The repair must also pass the checks. [Reproduce both decisions](tools/review-challenge/README.md).

**[Compare your own reports](tools/port-review/README.md)** or open the [offline tour](QNX-Hub-Guided-Tour.html), choose **Exit tour** and select **compare test results**. Add a third JUnit report to see whether the fix kept the earlier passes from both runs.

[Explore the marketplace](#explore-marketplace) · [Run the sensor codelab](docs/sensor-codelab.md) · [Contribute](CONTRIBUTING.md)

## Does this happen outside the sample?

In three published QNX runs of **180 libarchive utility tests**, the pass counts rose from **4 to 30 to 103**. Two passing tests failed in the middle run. The logs mention a temporary directory error. Both tests passed again in the third run. The other 44 failures and 33 skips still need attention.

[Inspect the six source lines](tools/port-review/README.md#three-runs-of-libarchive) · [Check two library upgrades](tools/port-review/RELEASES.md) · [Run the check in CI](tools/port-review/README.md#check-a-repair-in-ci)

Hub reads the published reports. These examples show what the checker finds in someone else's data. The project authors did not need to run Hub.

## Take the guided tour offline

Open [QNX-Hub-Guided-Tour.html](QNX-Hub-Guided-Tour.html) to find the Raspberry Pi samples, compare two pull requests and download a review. Pause to step through the tour or choose **Exit tour** to use the app. With reduced motion enabled, choose **Play** to start. [Rebuild the tour](tools/tour/README.md).

## Why did the LCD report success?

**All seven follow-up reads worked. Four programs still hid a failed close.** When the I²C service stopped, the library returned `-4`. The LCD program ignored it and exited `0`. A supervisor watching the exit code would see success.

[PR #13 by alejandro-publius](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/13) returns the cleanup error. The I²C changes in [PR #3 by Mohit242-bit](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/3) release the lock and clear the old descriptor. Hub combines them locally and checks the callers.

Open [QNX-Hub-Review.html](QNX-Hub-Review.html) **from disk** in a current browser. It replays recordings from QNX OS 8.0.0 x86_64 guests under QEMU with simulated I²C. No board, SDK or server required.

1. From **Pull request #13**, choose **View both library fixes**. Select **LCD 1602**. The program exits `0` even though cleanup failed. The test reads `73` from the replacement service.
2. Choose **View 4 caller fixes**. The LCD now exits `1` on failure. The test still reads `73`. **7/7** programs report the error and allow another read. Open **View logs** to check that a clean close still exits `0`.
3. Choose **View sensor patch** → **View Mac results**. All seven pass on the Mac, but the changed sensor lacks QNX evidence. Choose **View QNX results** to see the matching guest run, then **Download test kit** to pass it on.

[Recheck the kit offline](docs/quickstart.md#recheck-the-test-kit) · [Check your own patch](docs/patch-ci.md)

![QNX 8 guest with simulated I²C. Two library edits restore all seven reads. Three programs report the error. After four caller fixes all seven report it.](docs/review-result.svg)

## When the total goes up

With the same two library fixes, I compared all 120 pairs of 16 caller variants. In **28 of the 93 pairs with different totals**, the higher score lost at least one previous pass. All 27 tied pairs exchanged which programs passed. These are comparisons of controlled edits to seven samples. They do not estimate a failure rate in other projects.

| Recorded set | Programs passing | LCD after a failed close | Follow-up read by harness |
| --- | ---: | --- | ---: |
| 35 | 4/7 | Exits 1 and reports the failure | 73 |
| 59 | 6/7 | Exits 1 and reports the failure | 73 |
| 61 | 6/7 | Exits 0 and hides the failure | 73 |
| 63 | 7/7 | Exits 1 and reports the failure | 73 |

The [original lines](twins/bench/i2c/recovery/apps.txt#L500) for these four LCD failures are 500, 836, 864 and 892. Each clean control appears immediately above its failure line.

~~~sh
node tools/guest-proof/decision-audit.mjs
node tools/guest-proof/upstream.mjs
node scripts/verify-handoff.mjs --rising
~~~

The first command enumerates the decisions. The second separates the contributions from each pull request using three trials per library revision. The third rebuilds the offline kit, rejects a changed ZIP and a reversed pair, and reviews the repair in an empty folder. These are automated checks using recorded QNX data. No new guest starts.

## Verify the recording

From the extracted root on macOS or Linux, use Node.js 22.14+ and Git. The following checks run offline without a package install.

~~~sh
node tools/guest-proof/check.mjs
node tools/review-challenge/replay.mjs 35 61
~~~

The [first command](tools/guest-proof/README.md) reads four QNX console captures and checks 1,050 observations. A seven-program Mac pass still leaves the changed sensor without a matching QNX build. Strict review blocks it. Add the matching QNX recording and the patch passes. Change the failure limit or edit a recorded exit and the old result fails verification.

The [second command](tools/review-challenge/README.md) prints the original log lines behind your review. Replace `35 61` with `--audit` to check all 120 pairs of caller variants against three smaller QNX reruns. Testing only the next read would have accepted 32 of 64 edit sets. In 31 of those 32, at least one program hid a failure.

The [QNX recording](climate/verified/seven-qnx.json) comes from QNX OS 8.0.0 x86_64 under QEMU, built with QNX SDP 8.0 and `qcc -Vgcc_ntox86_64` (GCC 12.2.0). The [sample harness](twins/bench/i2c/recovery/application.c) sends real `devctl` requests to a [virtual resource manager](twins/bench/i2c/selection/bus.c). I²C data and delays are simulated. These checks verify recorded files and behavior under that configuration. They cannot establish physical timing or identify the operator.

[Audit the patch and logs](docs/combined-evidence.md) · [Build and run a new QNX guest test](twins/bench/i2c/checkout/README.md#run-a-new-qnx-comparison) · [Inspect the original 896 observations](twins/bench/i2c/recovery/README.md)

## Explore Marketplace

Run `node hub.mjs serve` from the repository root and open the local address it prints. The [developer guide](HUB-GUIDE.md) covers setup and how to contribute.

- **Find a sample.** Choose **Explore projects** and search by name, maintainer, version or target. Open **Raspberry Pi hardware samples** for the source, LCD Playground and sensor replay. The browser simulates the devices.
- **[Compare two QNX runs](HUB-GUIDE.md#compare-two-qnx-runs).** In **Changes → Compare QNX runs**, switch the Clock check limit from 250 ns to 251 ns. Both recorded boots now meet the limit. Select **Fork with this limit** and test the draft on your target.
- **[Check a dependency](docs/open-source-libraries.md).** Select **Explore libraries → Try OpenCV**. Its PNG decoder references libpng and zlib. Compare the x86_64 and AArch64 package indexes, then try a truncated stream in zlib. **Check results** compares 12 cases across SQLite, zlib, libpng and libcurl. All 12 matched on QNX 8.0.0 x86_64 in QEMU and macOS ARM64. Replay the [guest recording](ports/guest/README.md) with `node ports/guest/recording.mjs`.

## Try a contribution on your computer

Run the [walkthrough](scripts/community-roundtrip.mjs) from this folder on macOS or Linux with Node.js 22.14 or newer and a C11 compiler named `cc`.

~~~sh
node scripts/community-roundtrip.mjs --walk
~~~

The sample reads a clock and writes to a pipe. The first workflow checks only the pipe. Add the clock check, review the proposed version and rerun it before accepting. A clean checkout then discovers **event-pipe 1.1.0** and checks the same bundle. Enter `y` at each prompt to finish. Declining stops the exercise.

The three roles use temporary local copies on the host. The source match measures agreement between the detected API families and the workflow steps. Host runs and QNX recordings are labeled separately. [Share a proposal between two copies of Hub](docs/share-a-workflow.md).

## Why check again after Make?

A build can be current while the recorded result belongs to older source. [GNU Make and Hub](tools/benchmark/README.md) selected the same 18 of 42 builds across six edits. In a separate sensor edit, Make rebuilt one program and had nothing left to do. All 14 host observations still matched. The previous QNX result no longer covered the changed sensor.

Run `node tools/benchmark/make-baseline.mjs` with GNU Make and GCC or Clang as `cc` to reproduce the comparison. The [timing study](tools/benchmark/README.md#timing-against-full-rebuilds) measures selective builds against rebuilding every program on one Mac. [Build inputs](docs/impact-trial.md) · [Replay every edit order](tools/orders/README.md)

## Does it work outside the samples?

We found six identical copies of the I²C library in four public repositories. In one of them, [VActTechnologies/QNX_Projects](https://github.com/VActTechnologies/QNX_Projects/tree/31485c4f5e2939fa5c1baa7792ef25aeddae86b5), three callers differed from the QNX examples. Hub checked 12 files and proposed a six-file patch. We compiled the three callers in a macOS test fixture with simulated I²C.

**All three still exited 0 with the library repairs alone.** After the caller edits all three exited 1 on failure and the probe could still read from the new service. All nine clean controls exited 0. These are isolated host results. Project adoption, hardware behavior and downstream QNX builds remain unverified.

Choose **View 3 downstream callers** in the offline reviewer or run `node scripts/field-bench.mjs verify` for the 18 observations. [See the exact source paths](docs/reuse.md) · [Reproduce the experiment](twins/bench/field/protocol.md)

A [different QNX driver](tools/field-transfer/README.md) changed which writes it accepted. Hub’s LCD request uses one register byte and one data byte. Two of six sampled Waterloo Robotics revisions would reject it. Four later MPU6050 setup calls use that same layout. Run `node tools/field-transfer/replay.mjs verify` to check the saved comparison. This tests source conditions only. The external driver did not run in Hub.

## Use Hub in a project

| Goal | Start here |
| --- | --- |
| Check a driver copied into another project | [Find matching files](docs/copy-codelab.md) · [Six copies in four public repositories](docs/reuse.md) · [Preview a fix for three modified copies](docs/modified-copies.md) |
| Test a different C edit and return the result | [Host exercise](docs/return-example.md) · [CI and exit codes](docs/patch-ci.md) |
| Turn a sensor failure into a C regression test | [Sensor codelab](docs/sensor-codelab.md) · [Compare two recorded boots](climate/verified/repeat/README.md) |
| Browse, fork and share versioned examples | Run `npm start` and open the printed address · [Catalog guide](HUB-GUIDE.md) · [Contributing](CONTRIBUTING.md) |

Use `--base-result` with a matching QNX recording to [compare the next change against a verified revision](docs/patch-ci.md). To run tests without a local TCP listener, see [offline test mode](docs/offline-tests.md).

[Experiments and reference](EXPERIMENTS.md) · [License](LICENSE) · [Sensor credits](climate/NOTICE.md)

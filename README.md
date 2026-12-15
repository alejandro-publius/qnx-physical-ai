# QNX Hub

**QNX Hub puts a floating map of a QNX project beside VS Code. Open a file, see which devices depend on it, and switch between two versions at the moment something broke.**

Pick up someone else’s QNX 8 project in the local marketplace. Reproduce a failure and give the maintainer a fix with a test they can run. The map follows your editor. The device results come from labeled recordings of the selected code and target.

**[Download the source ZIP](https://github.com/alejandro-publius/qnx-physical-ai/archive/refs/heads/main.zip)** · [Use the floating map](docs/project-map.md) · [Try the repair codelab](docs/repair-codelab.md) · [Browse industries](docs/industries.md) · [Build and run](HUB-GUIDE.md) · [Contribute](CONTRIBUTING.md)

[![The floating project map follows QNX’s LCD example in VS Code at line 66. Both programs report success even though the service stopped.](docs/floating-map.png)](docs/project-map.md)

*VS Code and the installed QNX Hub Companion on Linux. The floating Chromium window shows the saved QNX 8 run. The [setup guide](docs/project-map.md#use-a-floating-window) covers the local connection and what the extension sends.*

## A display loses its connection. Why does the program report success?

Imagine you’re adapting QNX’s display example for a factory panel. On QNX, the service that handles a device can stop while your program keeps running. A replacement service comes up. Your test can read from it. The old connection still failed to close, and the display program just told its supervisor everything went fine.

**Try it in about two minutes.** Extract the ZIP and open [QNX-Hub-Guided-Tour.html](QNX-Hub-Guided-Tour.html) in a current browser. It runs offline without a board, account or SDK. Choose **Play** if it starts paused. For the interactive version choose **Exit tour → Open the floating project map**. Compare **Before**, **After** and **Revert** at the same failure.

Select **I²C library → All 7 programs**. Read across the LCD row. The original program reports success. Fixing the library alone leaves that answer unchanged. Only the last version tells its supervisor the close failed. Switch to **Normal close** to check that all seven programs still succeed when the service stays up.

Choose **Review and send the patch** to try the repairs one at a time. This starts with both library changes already applied.

1. Compare **Normal close** and **Service stopped**. The LCD exits with code 0 in both cases. On failure the library returns −4. [Lines 66 and 67](twins/bench/i2c/sources/program2.c#L66-L67) throw that result away.
2. Choose **Fix the display program**. The failure now produces exit 1. A normal close still produces exit 0. Three other programs ignore the same error.
3. Choose **Fix the other 3 programs**, then **Download repair kit**. A maintainer can choose **Open repair kit** in a fresh copy of Hub and review the complete patch before adding a local version.

[![The library returns an error, the LCD exits successfully, and the test harness reads 73 from the replacement service. Four programs miss the error.](docs/service-restart.png)](docs/repair-codelab.md)

The test ran on **QNX OS 8.0.0 in x86-64 QEMU** with a simulated I²C bus. The browser checks recorded results against the selected source. The harness makes the follow-up read. The display program’s exit answers a different question. [Inspect the guest observations](twins/bench/i2c/recovery/apps.txt) or [build a fresh QNX run](twins/bench/i2c/checkout/README.md#run-a-new-qnx-comparison).

The [QNX samples](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/tree/4d3db29046f3a732508f976bcb94970326838aba) are Apache-2.0. The comparison uses the I²C portion of [Mohit242-bit’s PR #3](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/3) and [alejandro-publius’s PR #13](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/13). Hub adds the caller repairs and tests the combinations locally. [Source credits](twins/bench/i2c/checkout/NOTICE.md) · [Where the code was copied](docs/reuse.md) · [Sensor follow-up](climate/NOTICE.md)

## Run the marketplace

On macOS or Linux, use Node.js 22.14 or newer. Run the following from the extracted folder. The server uses built-in Node.js modules.

~~~sh
node hub.mjs serve
~~~

Open the local address it prints. Saving a repair there adds a file under `sample-releases/`. In the single-file offline app, changes stay in that tab until reload. Neither version sends a change upstream.

| What you need | Where to start |
|---|---|
| A comparison you can repeat | Choose **Open the floating project map → Get source → Fetch and test from GitHub**. Hub checks pinned inputs and runs the C test on your computer. **Share test** saves a ZIP with both versions. |
| An example outside the display project | Choose **Bedside monitor**. Reproduce [Ebenworks Systems’ alarm fix](docs/project-map.md#try-another-teams-alarm-code) against two versions of Phila’s portable C code. The readings are synthetic. This is a host test with no clinical use. |
| An automotive project | Choose **Automotive → Map the cockpit files**. [Compare the checkout with the author’s Momentics layout](docs/project-map.md#inspect-an-automotive-cockpit). Nine unresolved includes become local paths. Select `common/cpu.h` to see the four programs that include it. |
| Package versions for your CPU | Choose **Workspace → QNX packages**. Search 2,417 names across QNX 8.0.3 and 8.0.5 on x86-64 and Arm64. [Check the indexes](docs/project-map.md#check-package-availability-before-you-build) before sharing a result. |
| A project, an issue or a tutorial | Choose an [industry](docs/industries.md) or search for `rail open issues`, `medical device projects` or `robotics PRs`. Choose **Technologies and tutorials** for the QNX product and codelab directories. |
| A file to review with a teammate | Find **ROS 2 graph** and choose **Map this project**. On the local server, fetch the two pinned files. Choose a call and **Save map**. A teammate can [open that line](docs/project-map.md#give-a-teammate-the-same-view) after checking a copy of the source. |
| Tests for code you inherited | Search for `ros2graphd.cpp`. Follow the message and shared memory calls to source. **Compare my copy** shows which tests a local edit adds or removes. |
| A repeatable review | Run `node scripts/repair-roundtrip.mjs`. Three temporary copies check the display repair, reject a host-only result and accept the sensor revision with a matching QNX recording. |
| A way to contribute | In **Marketplace**, choose **Contribute**. [List a project, fork a workflow or review a release](CONTRIBUTING.md). |
| A fresh build | [Build the offline app](tools/tour/README.md), [install a workflow](HUB-GUIDE.md) or [review a Git patch](docs/patch-ci.md). |

## What counts as a pass?

Hub checks each program in both conditions. Two different patches can each pass six programs and disagree about the LCD. The [seven-program challenge](QNX-Hub-Challenge.html) shows which pass was lost. You can also [compare your own JUnit reports](tools/port-review/README.md#check-your-own-project) by test name.

Now change the sensor program. Six saved builds still match. A Mac run passes all seven, but the changed program needs a separate QNX result. The [repair codelab](docs/repair-codelab.md) walks through that decision. The [build audit](docs/impact-trial.md) checks every proposed reuse against a fresh host build.

## Can a delayed alert reach the wrong request?

A receiver holds an alert from request 41. By the time it checks the alert, request 553 has taken the same slot. Both counters read 1. Giving the counter an extra bit fixes this pair. How long before the same mistake returns?

[![QNX Hub displays R41 and R1065 with the same nine-bit value. Both QNX guests reproduced the false alert in every trial.](docs/pulse-review.png)](docs/pulse-codelab.md)

**Try it in a minute.** Extract the ZIP and open [QNX-Hub-Review.html](QNX-Hub-Review.html) in a browser. The reviewer runs offline without a board or SDK.

1. Open the **Patch review** menu next to QNX Hub. Select **Pulse patch**.
2. Choose **Test past R553**. At R1065 the extra bit runs out. Select **View log** to check the guest’s decision.
3. Choose **Try reserved tickets**. R41 keeps its ticket until the observer replies. The receiver rejects the old alert and keeps the current one.

The longer test ran 100 times on each of two QNX 8.0.0 x86_64 QEMU guests. **The nine-bit rule failed in every trial. The ticket rule passed all 200.** The tradeoff is that a sender must wait when both tickets for a slot are busy.

**Would ten bits fix it?** Choose **Automotive → Catch a stale alert** on the home page. The ten-bit rule passes through R1067 and fails at R2089. [Repeat the mutation test](tools/pulse-guard/mutations/README.md) or download its rows and JUnit. The Linux run caught 11 planted changes across alert identity, ticket ownership and the 1 ms deadline. The new range and fault cases have no fresh QNX recording.

[Open the one-vCPU log](tools/pulse-guard/evidence/x86_64-1/serial.log#L1049) · [Open the two-vCPU log](tools/pulse-guard/evidence/x86_64-2/serial.log#L1049) · [Compare all three rules](docs/pulse-boundary.svg) · [Test your own C rule](tools/pulse-guard/README.md#send-one-editable-c-test)

## Which tests fit your code?

Open [QNX-Hub-Guided-Tour.html](QNX-Hub-Guided-Tour.html) from the ZIP. Choose **Exit tour** on the first screen, **Find tests for your code**, then **Try mailbox.c**. Or choose a C or C++ file. Hub reads it in your browser.

[![The matcher suggests message and pulse tests for mailbox.c. Two message runs missed the example limit.](docs/probe-timing.png)](tools/probe-matrix/README.md)

At 100 µs, two message runs missed the limit. Select the longest bar and check [line 624 in the guest log](tools/probe-matrix/evidence/x86_64-2/serial.log#L624). Try `192.435`, then `192.436`. One nanosecond changes the verdict. **Use limit in workflow** saves the limit in a draft for your own target.

The timings come from Hub’s probes. Your application never runs in this step. We ran [all 63 combinations of six probes](tools/probe-matrix/README.md#what-ran-on-qnx) ten times each on QNX. In [19 public files](tools/probe-matrix/SOURCES.md), the closest preset missed an operation four times. Hub suggests a test for each operation it recognizes.

## Check the results

From the extracted root on macOS or Linux, use Node.js 22.14+ and Git. These commands read the saved results offline.

~~~sh
node hub.mjs check
node scripts/repair-roundtrip.mjs
node tools/pulse-guard/check.mjs --target qnx
node tools/probe-matrix/target/verify.mjs
node scripts/field-qnx.mjs verify
node tools/port-review/retest/check.mjs
~~~

| Experiment | What to look for |
| --- | --- |
| [Pulse delivery](tools/pulse-guard/target/README.md) | The same old alert slips through at R1065 in both guests. The ticket rule passes all 4,104 distinct checks. Repetitions share the same test names. |
| [Three programs from VActTechnologies](twins/bench/field/protocol.md) | After the I²C library returned −4, all three programs still exited 0. Fixing each caller changed its exit to 1. All 18 observations matched on QNX, macOS and Linux. |
| [Two library upgrades](tools/port-review/RELEASES.md) | Eight JPEG encodes matched the earlier checksums. All six XML runs reported 500 passes each. Four wrote diagnostics to stderr. Hub flags them for review. |

The [pulse probe](tools/pulse-guard/sweep.c) uses [two processes](trace/examples/fifo/src/bridge.c) and real `MsgSendPulse`, `MsgReceivePulse`, `MsgSend` and `MsgReply` calls. The [I²C harness](twins/bench/i2c/selection/bus.c) uses a QNX resource manager and `devctl` with a simulated bus. The QNX runs used **QNX SDP 8.0**, `qcc -Vgcc_ntox86_64` and GCC 12.2.0. [Build a fresh guest and capture the console](tools/pulse-guard/target/README.md#make-a-new-recording).

The browser replays recorded decisions. The pulse and timing recordings include full console logs. The downstream and library retests include summaries and reproduction steps. We tested external code ourselves. We have no independent adoption or physical hardware measurements.

The [developer guide](HUB-GUIDE.md) lists platform requirements. Fresh host tests need Git, Bash and a C11 compiler named `cc`. The [reproduction notes](EXPERIMENTS.md) distinguish target measurements, host trials and simulations.

[Share a workflow](docs/share-a-workflow.md) · [Find copied drivers](docs/copy-codelab.md) · [Sensor codelab](docs/sensor-codelab.md) · [Source map](docs/architecture.md) · [License](LICENSE) · [Credits](climate/NOTICE.md)

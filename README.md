# QNX Hub

QNX Hub is a local marketplace for QNX 8 projects and their tests. Fork a workflow, check a patch on the host or a QNX target, and send the maintainer a failing C test they can run offline.

**[Download the source ZIP](https://github.com/alejandro-publius/qnx-physical-ai/archive/refs/heads/main.zip)** · [Pulse codelab](docs/pulse-codelab.md) · [Developer guide](HUB-GUIDE.md) · [Contribute](CONTRIBUTING.md)

## Would you merge a patch that passed all 64 checks?

A receiver holds an alert from request 41. By the time it checks the alert, request 553 has taken the same slot. Both counters read 1. A one-line patch gives the counter an extra bit. All 64 checks pass.

[![QNX Hub displays R41 and R1065 with the same nine-bit value. Both QNX guests reproduced the false alert in every trial.](docs/pulse-review.png)](docs/pulse-codelab.md)

**Try it in a minute.** Extract the ZIP and open [QNX-Hub-Review.html](QNX-Hub-Review.html) in a browser. The reviewer runs offline without a board or SDK.

1. Open the **Patch review** menu next to QNX Hub. Select **Pulse patch**.
2. Choose **Test past R553**. At R1065 the extra bit runs out. Select **View log** to check the guest’s decision.
3. Choose **Try reserved tickets**. R41 keeps its ticket until the observer replies. The receiver rejects the old alert and keeps the current one.

The longer test ran 100 times on each of two QNX 8.0.0 x86_64 QEMU guests. **The nine-bit rule failed in every trial. The ticket rule passed all 200.** The tradeoff is that a sender must wait when both tickets for a slot are busy.

[Open the one-vCPU log](tools/pulse-guard/evidence/x86_64-1/serial.log#L1049) · [Open the two-vCPU log](tools/pulse-guard/evidence/x86_64-2/serial.log#L1049) · [Compare all three rules](docs/pulse-boundary.svg) · [Test your own C rule](tools/pulse-guard/README.md#send-one-editable-c-test)

## Which tests fit your code?

Open [QNX-Hub-Guided-Tour.html](QNX-Hub-Guided-Tour.html) from the ZIP. Choose **Exit tour** on the first screen, **find tests for your code**, then **Try mailbox.c**. Or choose a C or C++ file. Hub reads it in your browser.

[![The matcher suggests message and pulse tests for mailbox.c. Two message runs missed the example limit.](docs/probe-timing.png)](tools/probe-matrix/README.md)

At 100 µs, two message runs missed the limit. Select the longest bar and check [line 624 in the guest log](tools/probe-matrix/evidence/x86_64-2/serial.log#L624). Try `192.435`, then `192.436`. One nanosecond changes the verdict. **Use limit in workflow** saves the limit in a draft for your own target.

The timings come from Hub’s probes. Your application never runs in this step. We ran [all 63 combinations of six probes](tools/probe-matrix/README.md#what-ran-on-qnx) ten times each on QNX. In [19 public files](tools/probe-matrix/SOURCES.md), the closest preset missed an operation four times. Hub suggests a test for each operation it recognizes.

## Check the results

From the extracted root on macOS or Linux, use Node.js 22.14+ and Git. These commands read the saved results offline.

~~~sh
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

## Run the marketplace

Run `node hub.mjs serve` and open the local address it prints. Host tests need Bash and a C11 compiler named `cc`. The app uses built-in Node.js modules.

- **Find a project.** Search for `R1065`, `VActTechnologies` or `libxml2`. Or open [the guided tour](QNX-Hub-Guided-Tour.html) from disk to follow two pull requests through a service restart.
- **Review a patch.** In the [seven-program challenge](QNX-Hub-Challenge.html), passes rise from four to six. Find the program that stopped reporting errors. [Check the guest logs](EXPERIMENTS.md#when-the-total-goes-up).
- **Bring your own results.** [Compare JUnit reports](tools/port-review/README.md#check-your-own-project) by test name. Add a third run to check that the repair preserved the earlier passes.
- **Send a change back.** Run `node scripts/community-roundtrip.mjs --walk` to [fork, test and accept a workflow](docs/share-a-workflow.md) across three local Git checkouts.

[Check a Git patch](docs/patch-ci.md) · [Find copied drivers](docs/copy-codelab.md) · [Sensor codelab](docs/sensor-codelab.md) · [Rebuild the offline app](tools/tour/README.md) · [Experiments](EXPERIMENTS.md) · [License](LICENSE) · [Credits](climate/NOTICE.md)

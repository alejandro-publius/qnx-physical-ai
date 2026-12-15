# Can an old QNX pulse fool a new request?

**About five minutes.** You are reviewing an alert handler that reuses two slots. A late notification can be misread as an alert for a newer request. Your job is to reject the old pulse, preserve the real one and decide whether the check ran on time.

Use a desktop browser. The optional host steps need Node.js 22.14+, a C11 compiler and Python 3 for the JUnit comparison. The recordings come from QNX 8.0.0 x86-64 in QEMU. You can work offline without an SDK.

## 1. Reproduce a false alert

Open [QNX-Hub-Replay.html](../trace/examples/fifo/QNX-Hub-Replay.html) from the extracted source. In the full offline app, exit the guided tour and follow **a stale pulse gets through**.

Choose **Slot reuse**. At order 16, request 41 has closed and request 42 is in another slot. The old rule rejects pulse 41. Choose **Reuse slot 0**. At event 7 of order 133, the observer still holds pulse 41, but now 43 occupies slot zero.

1. Select **View C**. Find the highlighted row below the predicate. The last three values are the expected decision, slot-only decision and corrected decision. Which one differs?
2. Close the dialog and select **Apply generation fix**. Keep event 7 fixed. Pulse 41 has generation 1. The active request has generation 2.
3. Choose **Check the valid alert**. At event 11, 43 must still alert. The two QNX recordings preserve all 93 required alerts across the three-request experiment.

The old rule failed 25 of 211 legal orderings. The extra generation check failed none within those bounds. These are exhaustive scripted orders for this model. Their proportions do not estimate field risk.

## 2. Find the boundary of the fix

Choose **Counter wrap**, **1 vCPU**, **No pause** and **8-bit counter**. The observer is now a separate QNX process. It keeps pulse 41 while acknowledging the intervening requests.

- Select **R551**. Slot zero has generation 256. What is the low byte?
- Select **R553**. Now the generation is 257. The low byte is 1 again. Both R41 and R553 present the same slot and low byte. The old pulse passes.
- Select **Inspect record**. Find the raw PAIR row. The collision mask is 511. Bits 0 through 8 are set, showing which widths accept the old pulse. Zero bits means slot alone. Check the other guest too.

**Predict the next failure.** Switch to **9-bit counter** and open **Review in CI** with timing off. All 64 decisions pass. Every second new request consumes the same slot. With b generation bits the first collision is 2 × 2^b later requests. For nine bits that predicts R1065. The QNX recordings stop at R553.

**Try it on the host.** From the source root, run `node tools/pulse-guard/check.mjs --rule 9`. Expect exit 1 and `R1065.stale`. The two-process C test checks every request through R1067 using POSIX pipes. Repeat with `--rule lease` and expect all 2,052 decisions to pass. [Test your own guard and compare the reports](../tools/pulse-guard/README.md). Close the dialog before continuing.

## 3. Protect the real alert

Select **Mute all**. It rejects the stale pulse but loses the valid alert. Switch to **Hold ticket**. R41 retains ticket zero until its check. R553 gets ticket one. The sender refuses another claim for that slot until it receives an acknowledgment. Look for the refusal in the evidence.

The reservation scheme trades capacity for identity. Each slot has two tickets, one owner manages them and the experiment assumes reliable delivery. A lost acknowledgment could exhaust the pool. A production protocol needs a recovery policy before recycling anything.

## 4. Separate identity from time

Keep **R553** and **Hold ticket**. Set **Limit** to **1000 µs**. Compare **No pause** with **Add 3 ms**. The latter selects an existing recording with an intentional pause. It does not start a VM. On one vCPU the time from the current send to the check changes from 26.657 µs to 4,065.456 µs. In both cases R553 is recognized.

Open **Review in CI**. All 64 identity decisions pass. Enable the timing requirement. The extra 32 checks include 16 injected delays over budget. The guest timestamps include scheduling, synchronization and emulation. They do not isolate the kernel or establish a device guarantee.

## 5. Give a maintainer a failing test

Turn off the timing option. Select **8-bit counter** and **R553** before choosing **Get C test**. Save it in a new folder and run the two commands shown there. The host test should exit 1. Repeat in another folder with **Hold ticket**. This time expect exit 0. Replace the predicate with a guard you trust to test your own logic. The file tests two decisions. It does not exercise ticket allocation.

For a second review, select **Review in CI → Save review**. A teammate can open that JSON in another trusted copy under **Review in CI**. The receiver recomputes the verdict before restoring the case. Try editing a decision in the saved JSON and watch the check reject it. The receipt verifies consistency only.

To check all archived cases from the source root, run these independently. The first exits 1. The second exits 0. Select new filenames on each run.

~~~sh
node trace/examples/fifo/native/verify.mjs --rule 8 --junit before.xml
node trace/examples/fifo/native/verify.mjs --rule lease --junit repaired.xml
~~~

## 6. Review the reports as a patch

Open [Hub](../QNX-Hub-Guided-Tour.html), exit the tour and choose **compare test results → Your files**. Under `trace/examples/fifo/evidence/reports`, choose `8.xml` as Before, `quiet.xml` as After, then `lease.xml` as Rerun. The proposed suppression gains four stale checks and loses all 32 current checks. The repair keeps every pass. Try the same steps on three reports from your own project.

~~~sh
node tools/port-review/gate.mjs trace/examples/fifo/evidence/reports/8.xml trace/examples/fifo/evidence/reports/quiet.xml --rerun trace/examples/fifo/evidence/reports/lease.xml
~~~

**What to send back.** Identify the pulse that fooled the counter, the valid alert that survived, the observation that exceeded the limit and one assumption that could break the proposed repair. Include the saved review if your project permits it.

[Source and target instructions](../trace/examples/fifo/README.md) · [JUnit comparison](../tools/port-review/GATE.md) · [Back to Hub](../README.md)

# Can a stale QNX pulse look current?

Open **QNX-Hub-Replay.html** locally in a browser. No server, account, packages or live target are needed. Keep the full repository to rebuild the file or run the command-line checks.

## Review the patch

The nine-bit change passes 64 checks. Choose **Test past R553**. At R1065, R41 looks current again. Select **View log** to inspect the recorded decision, then **Try reserved tickets**. Use **Review files** to save the C test or pass the exact case to another reviewer.

The [extended recordings](../../../tools/pulse-guard/target/README.md) contain 100 trials each on one and two virtual CPUs. From this folder, run `node ../../../tools/pulse-guard/check.mjs --target qnx` to verify them offline.

## Start with the two-process failure

Choose **Counter wrap**, then **R551** and **R553**. After 256 reuses of slot zero the eight-bit counter cannot distinguish the new request from R41. Select **Hold ticket**. Each pulse has a different ticket. Select **Add 3 ms** to see a correct but late alert. The browser reads recorded data only.

[Five-minute codelab](../../../docs/pulse-codelab.md) · [Recording format and guest build](native/README.md)

From this folder, verify the four original QNX boots offline with Node.js 22.14 or later. The lease command exits 0. The eight-bit rule exits 1. The last command uses a host C11 compiler to check the parser, exported C cases, two-process pipe control and damaged evidence.

~~~sh
node native/verify.mjs
node native/verify.mjs --rule 8
node tests/native.mjs
~~~

## Follow the slot reuse failure

Choose **Slot reuse** in the top bar.

1. **Start on order 16.** The observer holds pulse 41 while request 42 occupies another slot. Slot equality rejects the old pulse.
2. **Choose Reuse slot 0.** Order 133 adds one close and one open before that same check. Request 43 reuses slot 0. Its generation is 2. The old pulse still has generation 1.
3. **Apply generation fix.** The check stays on event 7. Toggle the two rules to see why a valid slot can still identify the wrong request.
4. **Check the valid alert.** Event 11 keeps the warning for 43. Silencing every pulse would fail here.
5. **Verify every order.** Open Evidence to inspect the stored host output, the C source, and links to the archived control files.

The arrows step through events. Play stops at each check by default. The order selector includes all cases and a filter for the 25 original failures. A free replay can return to its guide checkpoint. The C view highlights the current check in the one-vCPU guest transcript. This is a replay debugger, with no live process attached.

## QNX FIFO results · December 15, 2026

| Equal-priority experiment | Legal orders | Slot-only failing orders | Repaired failing orders | Required alerts kept |
| --- | ---: | ---: | ---: | ---: |
| Two requests, two slots | 22 | 0 | 0 | 9 of 9 |
| Three requests, two slots | 211 | 25 | 0 | 93 of 93 |

Fresh Linux x86-64 C11 execution with GCC 14.2.0 and a separate JavaScript state machine with Node 24.24.0 agreed on each decision. The capture contains 44 checks for the control and 633 checks for reuse. The test oracle uses request identity and the independent interval check uses open and close positions. Only the two rule functions see the pending bit and tokens. A mismatch count is per order. Required alerts are per check. These are exhaustive orders under this model, with no probability weighting.

**Native status** — Two independent boots of QNX OS 8.0.0 x86-64 in QEMU, one with one vCPU and one with two, ran the exact C source. Each guest returned 677 matching decisions. See [one vCPU](evidence/replay-1/qnx.txt) and [two vCPUs](evidence/replay-2/qnx.txt). The POSIX host control uses a C array. QNX uses MsgSendPulse and MsgReceivePulse on a private channel. This single-threaded harness scripts legal orders. The separate bridge experiment exercises two processes and timestamps. No physical board was tested.

## Model and scope

The sender alternates open-and-send (O) and close (C). The observer alternates receive (D) and check (K). Receive requires a queued pulse. Each request sends one pulse. Delivery is exact and FIFO. Equal priority is fixed. Slot allocation alternates between 0 and 1. Each slot increments its generation on allocation, starting at 1. The test uses 41–43 for explanation and auditing. These numbers do not enter the decision functions.

The repair requires the request to be pending and both the slot and generation to match. A production implementation would also need to keep generations distinct while an old pulse can survive, and coordinate updates to pending, slot and generation. Counter wrap, process restarts, duplicate delivery, loss and concurrent writers are outside this fixture.

## Reproduce on the host

Use Node 22 or later and a C11 compiler on Linux or macOS. Run these from the extracted directory. The first command builds in a new temporary directory and compares a fresh run against the model. An optional new text filename after "host" saves the output. No npm install is needed.

~~~sh
node check.mjs host
node tests/verify.mjs
node check.mjs priority
node src/build.mjs
~~~

The included VS Code workspace exposes local tasks for the same commands and for reading a capture. The commands and workspace JSON were checked separately. The editor GUI was not exercised. To repeat the optional browser tests with Python Playwright and Chromium already installed, run "python3 tests/browser.py". Set CHROMIUM to the browser executable if needed.

## Collect a fresh QNX return

Use a configured QNX SDP 8 host with qcc and an existing disposable QNX 8 guest. The guest needs a writable, executable /tmp, a POSIX shell, and a preconfigured SSH alias with noninteractive authentication and a known host key. Replace qnx-lab with that alias. Use a new directory each time.

~~~sh
node check.mjs capture qnx-lab x86_64 run-01
node check.mjs verify run-01/qnx.txt
~~~

For an Arm target, change x86_64 to aarch64. The architecture is selected explicitly. The remaining check.mjs commands run locally. The capture command cross-compiles with HUB_REQUIRE_QNX, checks the ELF architecture, generates a random run ID, and sends only the probe binary over SSH. It checks the remote OS, uses a unique temporary directory and removes the temporary probe on shell exit. If the connection fails, a temporary probe may remain. No repository or system configuration is changed.

A successful run saves the exact source, ELF, transcript, and a receipt containing SHA-256 hashes, the run ID, reported release and architecture, host completion time and successful status. Retain all four together. Under **QNX capture**, open qnx.txt. The page checks every order, decision and summary against the model, checks the supplied source hash and rejects the HOST header. Standalone verification checks consistency. Text fields alone cannot establish origin or freshness. During live capture the runner also checks its own nonce, expected CPU and SSH exit status.

Native API references — [ChannelCreate](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/c/channelcreate.html), [MsgSendPulse](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/m/msgsendpulse.html), [MsgReceivePulse](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/m/msgreceivepulse.html).

## Recheck the control

At [ECG Replay Lab fa26650453e5](https://github.com/jeerun/ECG-Replay-Lab/commit/fa26650453e519e72c59cdded8064e445a228f85), all 44 shared decisions matched each of the [host](https://github.com/jeerun/ECG-Replay-Lab/blob/fa26650453e519e72c59cdded8064e445a228f85/evidence/pulse-race-host.txt), [one-vCPU](https://github.com/jeerun/ECG-Replay-Lab/blob/fa26650453e519e72c59cdded8064e445a228f85/evidence/pulse-race-1.txt) and [two-vCPU](https://github.com/jeerun/ECG-Replay-Lab/blob/fa26650453e519e72c59cdded8064e445a228f85/evidence/pulse-race-2.txt) text files. Both QNX 8 recordings are x86-64. The additional request changes the assumptions. It establishes no defect in ECG.

The original format starts after the first open. Hub displays that event as well, so the original fourth event of order 16 is the fifth in this trace. Save the three original text files without edits and pass them in host, one-vCPU, two-vCPU order. Only these data files are read. Their hashes and the comparison results are in evidence/compare.json.

~~~sh
node check.mjs compare pulse-race-host.txt pulse-race-1.txt pulse-race-2.txt
~~~

## Separate priority experiment

The priority directory includes the earlier private Hub priority source, its model report, and a new host C report. The C run and model agreed on 60 focused checks and 96 summaries with rolling checksums. Five requests, four tags, two possible priorities, up to two waiting pulses and one held yield 32 priority assignments with 20,016 orders apiece. Cycling tags failed 2,584 combinations. Releasing at receipt failed 1,908. Holding the reservation through the check failed zero and retained 449,432 required alerts. This tests a different policy and queue model. These totals do not rank the projects or estimate field failure rates.

Run "node priority/hub-priority.mjs trace 2" for a concrete example. At step 15 an old pulse for request 1 shares the tag used by request 5. At step 19 the genuine warning survives. The priority folder here contains the host and model comparison. The larger project includes a separate priority study with its own QNX evidence in trace/evidence. It is outside the four boots evaluated here.

# QNX Hub — Can a stale pulse look current?

Open **QNX-Hub-Replay.html** locally in a browser. No server, account, packages or live target are needed for the guide. This standalone investigation leaves the Hub repository untouched.

## Follow the failure

1. **Start on order 16.** The observer holds pulse 41 while request 42 occupies another slot. Slot equality rejects the old pulse.
2. **Choose Reuse slot 0.** Order 133 adds one close and one open before that same check. Request 43 reuses slot 0. Its generation is 2. The old pulse still has generation 1.
3. **Apply generation fix.** The check stays on event 7. Toggle the two rules to see why a valid slot can still identify the wrong request.
4. **Check the valid alert.** Event 11 keeps the warning for 43. Silencing every pulse would fail here.
5. **Verify every order.** Open Evidence to inspect the stored host output, the C source, and links to the archived control files.

The arrows step through events. Play stops at each check by default. The order selector includes all cases and a filter for the 25 original failures. A free replay can return to its guide checkpoint. The C view highlights the current check in the compiled host transcript. This is a replay debugger, with no live process attached.

## What ran on December 13, 2026

| Equal-priority experiment | Legal orders | Slot-only failing orders | Repaired failing orders | Required alerts kept |
| --- | ---: | ---: | ---: | ---: |
| Two requests, two slots | 22 | 0 | 0 | 9 of 9 |
| Three requests, two slots | 211 | 25 | 0 | 93 of 93 |

Fresh Linux x86-64 C11 execution with GCC 14.2.0 and a separate JavaScript state machine with Node 24.24.0 agreed on each decision. The capture contains 44 checks for the control and 633 checks for reuse. The test oracle uses request identity and the independent interval check uses open and close positions. Only the two rule functions see the pending bit and tokens. A mismatch count is per order. Required alerts are per check. These are exhaustive orders under this model, with no probability weighting.

## QNX 8 guest runs on December 15, 2026

The same C program ran in QEMU on QNX OS 8.0.0 x86-64 with one and two virtual CPUs. Each run matched all 677 decisions across 233 scripted orders. Checking the generation reduced the number of failing three-request orders from 25 to zero and kept all 93 required alerts. These runs exercise QNX pulses in a fixed sequence. They measure neither scheduler behavior nor hardware latency.

The standalone page starts with the host recording. Open **QNX capture** and import the [one-vCPU transcript](native/runs/replay-1.tjdHajjK/qnx.txt) or [two-vCPU transcript](native/runs/replay-2.Q8tZnUN3/qnx.txt). Both come from the adjacent serial logs. To compare each transcript with the local model, run these commands from this directory.

~~~sh
node check.mjs verify native/runs/replay-1.tjdHajjK/qnx.txt
node check.mjs verify native/runs/replay-2.Q8tZnUN3/qnx.txt
~~~

In a separate [two-process experiment](src/bridge.c), a sender and an observer exchanged 2,186 messages across 16 cases per boot. A held pulse stayed distinguishable from the current one even after 512 intervening requests. See the [one-vCPU](native/runs/bridge-1.r20AyHrb) and [two-vCPU](native/runs/bridge-2.epVvjUwz) records. The [Arm64 cross-build](native/aarch64-build.txt) covers compilation only.

Each capture includes the original source, run ID, program and image hashes, and raw serial bytes. Run `shasum -a 256 -c verified.sha256` inside a capture directory to check its files. The SDK, binaries and guest images are excluded. The scripts in `native/` use a separately configured Mac-QNX environment. The guest instructions below use SSH instead.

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

For an Arm target, change x86_64 to aarch64. The architecture is selected explicitly. No QNX target is contacted by any other command. The capture command cross-compiles with HUB_REQUIRE_QNX, checks the ELF architecture, generates a random run ID, and sends only the probe binary over SSH. It checks the remote OS, uses a unique temporary directory and removes the temporary probe on shell exit. If the connection fails, a temporary probe may remain. No repository or system configuration is changed.

A successful run saves the exact source, ELF, transcript, and a receipt containing SHA-256 hashes, the run ID, reported release and architecture, host completion time and successful status. Retain all four together. Under **QNX capture**, open qnx.txt. The page checks every order, decision and summary against the model, checks the supplied source hash and rejects the HOST header. Standalone verification checks consistency. Text fields alone cannot establish origin or freshness. During live capture the runner also checks its own nonce, expected CPU and SSH exit status.

Native API references — [ChannelCreate](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/c/channelcreate.html), [MsgSendPulse](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/m/msgsendpulse.html), [MsgReceivePulse](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/m/msgreceivepulse.html).

## Recheck the control

At [ECG Replay Lab d868d622dce7](https://github.com/jeerun/ECG-Replay-Lab/commit/d868d622dce7bc626cfeaf0181481c9a3d2b15f5), all 44 shared decisions matched each of the [host](https://github.com/jeerun/ECG-Replay-Lab/blob/d868d622dce7bc626cfeaf0181481c9a3d2b15f5/evidence/pulse-race-host.txt), [one-vCPU](https://github.com/jeerun/ECG-Replay-Lab/blob/d868d622dce7bc626cfeaf0181481c9a3d2b15f5/evidence/pulse-race-1.txt) and [two-vCPU](https://github.com/jeerun/ECG-Replay-Lab/blob/d868d622dce7bc626cfeaf0181481c9a3d2b15f5/evidence/pulse-race-2.txt) text files. Both QNX 8 recordings are x86-64. The additional request changes the assumptions. It establishes no defect in ECG.

The original format starts after the first open. Hub displays that event as well, so the original fourth event of order 16 is the fifth in this trace. Save the three original text files without edits and pass them in host, one-vCPU, two-vCPU order. Only these data files are read. Their hashes and the comparison results are in evidence/compare.json.

~~~sh
node check.mjs compare pulse-race-host.txt pulse-race-1.txt pulse-race-2.txt
~~~

## Separate priority experiment

The priority directory includes the earlier private Hub priority source, its model report, and a new host C report. The C run and model agreed on 60 focused checks and 96 summaries with rolling checksums. Five requests, four tags, two possible priorities, up to two waiting pulses and one held yield 32 priority assignments with 20,016 orders apiece. Cycling tags failed 2,584 combinations. Releasing at receipt failed 1,908. Holding the reservation through the check failed zero and retained 449,432 required alerts. This tests a different policy and queue model. These totals do not rank the projects or estimate field failure rates.

Run "node priority/hub-priority.mjs trace 2" for a concrete example. At step 15 an old pulse for request 1 shares the tag used by request 5. At step 19 the genuine warning survives. This supplementary experiment has host and model results only.

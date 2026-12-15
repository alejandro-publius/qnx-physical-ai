# QNX Hub | Why did R5 get R1’s warning?

Open **QNX-Hub-Trace.html** in a browser. The page works offline and opens on a recorded QNX 8.0.0 run. No SDK or server is needed to inspect the evidence. In the full Hub, run `npm start` from the parent directory and visit [the trace](http://127.0.0.1:4173/trace.html).

## Reproduce the observation in 30 seconds

1. At **step 15**, R1 has closed. The receiver still holds its pulse. R5 has reused tag 0. The check looks only at the pending flag and the two tags, so it raises a warning against R5.
2. Choose **Received** to return to step 13. Two priority-2 pulses passed R1 at priority 1. Advance to step 14 and watch R5 take tag 0. Advance again to see the stale warning.
3. Select **Release on receipt** in the policy menu. This still fails because the receiver holds the old pulse after dequeueing it.
4. Select **View fix**. Reserving the tag through the check gives R5 tag 1. The receiver rejects the stale pulse. Choose **View valid alert** to see R5’s own warning at step 19.
5. Open **Show records** for the exact application rows and filtered kernel events. Change **Boot A** to **Boot B** to compare the same step from a separate run. **Save run** exports the selected capture. **Evidence** has the two full sweep reports and receipts.
6. To send a regression to a teammate, choose **Review a run**, then **Use QNX 8 run**, accept the checked report and export it. Opening that JSON in another copy of the review page restores the selected case, policy and step. This review uses the full one-vCPU report. To exchange the focused kernel trace, use **Save run** instead.

## Results from four QEMU boots

The experiments ran on December 13, 2026 Pacific time. Receipts use December 14 UTC. All four guests ran QNX 8.0.0 x86_64 in QEMU TCG on a Mac.

| Tag reuse rule | False alerts | Missed | Required alerts preserved |
| --- | ---: | ---: | ---: |
| Cycle through four tags | 2,584 | 0 | 449,432 |
| Release on receipt | 1,908 | 0 | 449,432 |
| Reserve through check | 0 | 0 | 449,432 |

**Full sweeps.** The one-vCPU and two-vCPU boots each ran 20,016 legal event orders × 32 priority assignments = **640,512 cases per policy**. Each boot independently produced the table above. The counts are per boot. Both matched the reference on 60 focused decisions and all 96 summaries, including ordered checksums. The full reports contain the focused checks and aggregate results for each priority pattern. They do not store a kernel trace for every case.

**Focused traces.** Two additional one-vCPU boots each ran four cases under three policies. Each recording contains 240 application rows, 241 ordered user markers and 120 QNX kernel communication events. The 60 sends and 60 receives match the process and server connection and fall between their expected markers on CPU 0. The verifier checks the bytes printed alongside each user marker. Each policy is a separate recorded execution of the same scripted order. The Linux comparison records POSIX message queue operations at application level.

The kernel establishes that communication occurred. The application reports the pulse code and tag, pending state and alert decision. The probe puts the request ID in the code for auditing and the two-bit tag in the value. Receive rows use −1 when the priority is unavailable. Application timestamp pairs bracket individual operations. The chart uses event order and makes no cross-clock latency measurement.

**Scope.** A single thread scripts five requests, one active request, four tags and two priority levels. At most two pulses wait and one is held. Ties keep arrival order. The C probe uses QNX channels and sends and receives actual pulses. This demonstrates an application tag reuse error under these bounds. It does not establish a defect in QNX, hardware timing, a field failure rate or reliability under arbitrary concurrency. A deployed receiver would also need synchronized reservation, exhaustion handling and recovery after lost messages and restarts.

## Recheck the supplied evidence

Use Node 22.14 or later from this directory. These checks require no npm dependencies and do not start a guest. The host test also needs a C11 compiler.

~~~sh
node tests/qnx.mjs
node capture/run.mjs verify evidence/qnx-trace-1.json
node capture/run.mjs verify evidence/qnx-trace-2.json
node tests/transport.mjs
node tests/check.mjs
node capture/sweep/selftest.mjs
node scripts/build.mjs
~~~

The QNX test checks the original transcripts, serial framing, source hashes and summaries. It also edits one row at a time, recomputes the corresponding digest and expects all 1,202 damaged returns to fail. The build validates the four recordings before rebuilding both HTML entry points. To check the distributed files before rebuilding, run `LC_ALL=C shasum -a 256 -c SHA256SUMS` here. Hashes provide consistency checks. They cannot independently authenticate the machine that created an uploaded file.

The optional browser test uses Node Playwright with Chromium. With that package available, run `node tests/guest-ui.cjs` in the full project’s trace directory. It checks five viewport sizes, all 720 recorded rows, exact downloads, rejected changes, a fresh browser handoff and the local Hub link. Run `npm test` in the parent directory for the Hub suite.

## Run the C sweep on a configured QNX guest

Use an SDP 8 host with the environment loaded. Build for an x86_64 guest.

~~~sh
qcc -Vgcc_ntox86_64 -std=c11 -O2 -Wall -Wextra -DHUB_REQUIRE_QNX lab/priority.c -o pulse
~~~

Copy the binary to an executable location in your test guest. Run `./pulse` and confirm it ends with END. Then run `./pulse --all > qnx.txt`. Copy the report back to this folder and run `node pulse-kit.mjs --verify qnx.txt`. This checks the report against the model. It does not produce a kernel trace.

## Record a new focused trace

Use an isolated, disposable, single-vCPU QNX 8.0 guest with instrumentation, tracelogger, trace privileges, executable /tmp and no competing trace session. The logger changes trace settings and may capture unrelated activity. Keep the entire output directory private. Only the filtered replay is intended for exchange after review.

### Configured Mac with a serial-only guest

These are the launchers used for the included captures. They require the project's existing Mac-QNX installation, its matching helper, a configured SDK container and QEMU. The installation, license, SDK and boot images are external. Set `QNX_HUB_PROJECT` to the parent directory of Mac-QNX before running either launcher. The scripts create new output directories.

~~~sh
bash capture/sweep/Run-QNX-Proof.command
bash capture/sweep/Run-QNX-Proof.command --two
bash capture/serial/run.command
~~~

The last command creates a fresh one-vCPU guest with networking disabled. It returns the probe transcript and trace over the serial console and decodes the trace using the SDK. Run it again for an independent recording. The final line identifies the verified replay. Recheck the private originals with `node capture/run.mjs verify PATH_TO_PRIVATE_RUN` on the recording host.

### Alternative host with SSH

An SDP 8 host needs qcc, traceprinter, Node and an existing noninteractive SSH alias with a verified host key. Replace qnx-lab with that alias and use a new directory. The supplied recordings used the serial route. The SSH route is provided for other labs.

~~~sh
node capture/run.mjs qnx qnx-lab x86_64 qnx-01 --isolated-guest
node capture/run.mjs verify qnx-01
~~~

Open the new replay JSON with **Load capture**. Full .kev and decoded .trace files can include unrelated processes and are excluded from this distribution.

### Linux comparison

On Linux with a C11 compiler and POSIX message queues, choose new output directories.

~~~sh
node capture/run.mjs linux linux-01
node capture/run.mjs verify linux-01
node capture/run.mjs sweep sweep-01
~~~

## Files to inspect

| Path | Contents |
| --- | --- |
| evidence/guest-1 and evidence/guest-2 | Full C reports, serial test output, receipts, exact source and build manifests for the two sweeps |
| evidence/qnx-trace-1.json and evidence/qnx-trace-2.json | Filtered QNX kernel lines with original positions, application rows and capture hashes |
| evidence/linux-queue.json and evidence/posix-sweep.txt | Linux application recording and comparison sweep |
| evidence/validation | Checks for this release. Older text files in the evidence root record host and Linux checks only. |
| capture/transport.c and capture/verify.js | Focused probe and shared transport verifier |
| lab/priority.c and capture/sweep | Full C experiment, launcher and serial verifier |
| app/transport.js and scripts/evidence.mjs | Interactive event mapping and recording checks |

Open [Pulse review](examples/fifo/QNX-Hub-Replay.html) to check the nine-bit patch against 200 trials on two QNX guests. Four earlier boots cover timing, counter wrap and slot reuse. The [codelab](../docs/pulse-codelab.md) walks through the failure and an editable C test. These observations are separate from the priority experiment above.

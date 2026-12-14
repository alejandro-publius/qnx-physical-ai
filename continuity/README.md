# When a QNX queue stops before it replies

A packing station submits one order. The receiver stops halfway through a file write. A replacement receiver stops again, just after appending the work. The third request receives a reply. How many tickets should the operator see?

In this codelab you will **reproduce a lost job and a duplicate, repair the queue, and hand another developer the exact failing case**. The browser exercise takes about three minutes. The portable build needs Node.js 22.14 or later and a C11 compiler named `cc` on macOS or Linux. The last step adds a QNX SDP 8 build and x86_64 guest.

## 1. Predict the result

Open QNX-Hub-Review.html and select **Recovery → Both failures**. Click **Replay exits**. Before the third attempt, predict the ticket count in each column.

| Design | What survived the first two interruptions | After the final reply |
|---|---|---|
| ID first | A saved ID tells the worker to skip a job it never completed. | 0 |
| Work first | The queue holds a complete job. Its separate ID marker is missing. | 2 |
| One record | The complete job already contains the ID that recognizes a retry. | 1 |

Try **No fault**. All three pass. Choose **Duplicate** for a minimal counterexample and look under **Inspect the actual process records**. The client cannot infer the work count from its lost reply. A separate observer reads the file after each worker exits. Use **Save replay** to preserve the selected attempt and recording in one offline HTML file.

## 2. Catch the regression

Download and extract the test kit or change into the source directory containing this README. The following commands create new, separate output folders. Use fresh paths if you repeat the exercise.

~~~sh
node verify.mjs
mkdir before after
(cd before && node ../check.mjs --candidate ../late.h)
~~~

**Expect exit 1** from the last command. There are 35 failures in 85 sequences. The shortest duplicate is QC. The first receiver completed a job and exited before saving a separate ID. The second accepted the same job again. Open `before/recovery.json` in **Recovery → Test your C change → Open result**. It highlights QC. Save the replay and open that file offline. The selected report contains counts, process IDs and source identifiers. It contains no edited header or local paths.

## 3. Change where the ID lives

Compare `late.h` with `candidate.h`. In the repaired version, `lookup` searches complete WORK entries. A complete record is 16 bytes and contains a type, key, payload and check word. A later request with the same key and a different payload must be rejected.

~~~sh
(cd after && node ../check.mjs)
node check.mjs --verify after/recovery.json
mkdir shortest
(cd shortest && node ../check.mjs --case QC --candidate ../late.h)
~~~

Expect zero candidate failures in the first two commands. The last command intentionally fails the single QC case. Change the candidate to `../early.h` in a fresh directory to see 42 missing orders. The first is IC. Each run emits `recovery.json` for Hub and `recovery.xml` for JUnit readers. Only the candidate determines the regression exit. The two split designs are controls. Exit 2 means invalid input, incomplete execution or setup trouble. Existing report files are preserved.

For your own change, copy `candidate.h` to a new header. Keep its interface and the interruption checkpoints. Only compile your own trusted code. Use `--candidate /path/to/your.h` and optionally `--id 137`. Open the resulting file in Hub. It identifies a changed header by SHA-256. The portable runner uses pipes and separate processes. A host pass does not validate that change on QNX. Changing the workload or file format requires a new test contract.

## 4. Trace a real QNX restart

Read `exchange` in trial.c. A new child creates a QNX channel and reports its channel ID through a bootstrap pipe. The parent calls ConnectAttach and MsgSend. The worker calls MsgReceive, opens a private file, rebuilds state and either exits at a checkpoint or calls MsgReply. The client stays alive and waits for each child to terminate before opening a new connection. The interrupted sends in these two x86_64 recordings returned −1 with errno 3.

Each path is a sequence of zero through three interrupted attempts followed by one healthy request, C. There are 1 + 4 + 16 + 64 = 85 schedules per implementation. Some checkpoints have identical observable effects. A repeated ID can short-circuit the requested write and exit with code 64 before replying.

| Code | Scheduled exit |
|---|---|
| I | Immediately before appending work |
| T | After a 7-byte prefix of the 16-byte work record |
| Q | After the complete job, before any late ID marker |
| R | After all writes, immediately before the reply |

The prior job must survive. After the last reply two fresh workers try a conflicting payload and a distinct ID. Every trial checks all three controls. The observer logs actual child PID, exit code, reply or −1, transport errno, matching work count, tail length and complete record count. The final four counts cover the prior, requested, conflicting and distinct jobs. A good result ends in 1,1,0,1.

## 5. Repeat on QNX 8

~~~sh
node stage.mjs build-42 42
node stage.mjs build-137 137 reverse
~~~

1. Use a configured QNX SDP 8 environment. From the new build directory run `shasum -a 256 -c inputs.sha256`, then `cd src` and `sh build.sh`. The command uses `qcc -Vgcc_ntox86_64`. Install the resulting `bin/hub-case-recovery` under `/system/bin` in an isolated QNX 8 x86_64 QEMU test image with writable `/tmp`. Use two virtual CPUs for order 42 and one for 137.
2. Boot the guest. Run the staged `observe.sh` inside the guest and save just the serial lines from HUB-START to HUB-END inclusive. Use a fresh staging directory for each new boot ID. The included image.sh is an optional helper for an otherwise empty disposable /vm environment with the matching Linux SDP and QEMU image layout. It is specific to the original runner.
3. In the kit, run `node verify.mjs your-boot.txt` or use **Open result**. An imported recording must match the exact plan, source, order and target. Only the two bundled plans are recognized in the published viewer. The check is for consistency. It cannot identify who ran the experiment.

Both included boots use the same compiled binary and have 255 trials each. Each trial has an explicitly successful final transport, regardless of whether the application saved the right work. This single-writer fixture tests **process restarts with a surviving temporary file**. It deliberately truncates only an incomplete final record, and rejects a malformed complete record. It models no power loss, concurrent writers, disk failure, transactional physical output or real-time latency bound. The counts are coverage, not field probabilities.

Hub’s C experiment and viewer are independent work under the supplied MIT license. QNX SDK files and guest images are excluded.

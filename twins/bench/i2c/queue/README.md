# One order. Two tickets.

You maintain a queue on a packing line. The I²C service stops while a client submits an order. The write returns −3. Is it safe to retry?

## Reproduce it in five minutes

1. Open the Job queue tab in QNX Hub. Select **Retry the write**. The left service exits before the queue receives the order. The right one exits after the queue accepts it. The application observes the same error in both cases.
2. Select **Stop on error**. Which order is lost? Select **Check the order ID**. Confirm that both orders now produce one ticket. Pick **Erase history** to see a duplicate again.
3. Select **View 15 sequences**. Choose the cell for **Keep the ID**, sequence **AAA**. The client received no replies, even though the queue kept one job. Choose **BBB**. The same three errors now correspond to zero jobs. Reconciliation is necessary when the retry budget runs out.
4. Select **Download test kit**. In the extracted folder run the following commands on macOS or Linux with Node 22.14+, Git and a C11 compiler named cc. You can also run them from this source directory with a fresh working directory for the output.

~~~sh
node check.mjs --id 42
node check.mjs --verify review.json
~~~

5. Open **review.json** in a second copy of the page under **Open report or log**. The client compiles two versions in a temporary folder, applies **change.patch** between builds and checks all 15 schedules for 240 possible starting IDs. The chosen ID identifies the example included in the return. The runner refuses to overwrite an existing return. Change a count in a copy and check that the viewer rejects it.

Across 3,600 modeled cases per version, blind retries produced duplicates in 1,920 cases. Keeping a stable key and remembering accepted keys produced none. These are enumerated test cases, with equal weight per case. They say nothing about field failure rates. The host exercise makes no QNX calls. The C implementations are in policy.h and the configuration in choice.h.

## Check your own policy

The portable test includes a regression gate. Copy policy.h to candidate.h. Keep the C interface, use the KEEP selection and change job_key or accept_job. Only compile your own trusted code. In a new output folder with the extracted kit, run the following commands.

~~~sh
node gate.mjs candidate.h
node gate.mjs --verify review-gate.json
~~~

For a failing control, change the condition in job_key from \`policy == REKEY\` to \`(policy == REKEY || policy == KEEP)\`. This plausible change gives each attempt a new ID. Open the resulting review-gate.json under **Open report or log**. The first counterexample occurs at ID 1 in ACC. The service exits after acceptance, then a retry queues a second job. Restore the original header and run the check from another fresh folder. It should pass all 3,600 portable cases.

Exit 0 means the reported policy meets the contract, 1 means a regression and 2 means invalid data or setup. Run the gate against a trusted header during CI and retain review-gate.json as an artifact. Use a fresh output directory. The compact report records seven single digits per case in schedule and ID order, covering attempts, reply, arrivals, queued, ignored, resets and the count after a distinct job. The viewer recomputes the outcome from those records. No source code is sent in a return. An edited header does not inherit a native result. The host gate measures behavior with a serialized queue and bounded IDs, not source equivalence or real-time performance.

## What ran on QNX

The client calls smbus_write_byte_data on the pinned Raspberry Pi library. The open wrapper maps one particular path to the isolated virtual device /dev/hub-ticket-test. The command is a real DCMD_I2C_SEND devctl with register 0x21 and one byte for the ID. A QNX resource manager exits either before sending the job or immediately after receiving the queue owner's MsgReply but before replying to the application. A separate process owns a QNX channel, serializes the check and insertion with MsgReceive and MsgReply, and stays alive across resource manager exits.

The queue counts jobs. It models a ticket printer and never touches physical hardware. Each successful write ends an attempt sequence. Each failure goes through the real library cleanup, with service restart between attempts. No transport response is synthesized in the QNX client. The client uses the return code alone. The observer checks the queue afterwards, then sends a distinct control ID and requires one more job.

- **B** means exit before sending to the queue. **A** means exit after acceptance. **C** means return a reply. Trailing C characters are padding once a reply is observed. The stop policy attempts only the first write.
- **15 schedules** cover the seven possible successful endings within three attempts plus all eight ways to lose three replies. Five policies yield 75 tests per boot. The stop policy repeats some first attempts. These are controlled tests, not 75 distinct bugs.
- On both QNX OS 8.0.0 x86_64 QEMU boots, the interrupted devctl returned 3, the library returned −3 and cleanup returned −4. Blind retries produced duplicates on eight schedules. The guarded policy confirmed one job on all seven recoverable schedules. After all three replies were lost the client was uncertain in eight cases. The queue kept one job in seven and none in BBB.
- Each trial uses one logical order and one distinct control. A fresh ID on retry defeats the check. Clearing queue memory on service exit defeats it too. No restart of the queue owner, persistence across power loss, concurrent producers, identifier wrap, physical printing or real-time bound is claimed. A production design needs a key lifecycle, crash-consistent storage with the side effect and an explicit reconciliation path.

## Compare the recordings

**native.txt** contains job 42 in forward order on two virtual CPUs. **repeat.txt** contains job 137 in reverse order on one. Both have an independent boot marker. Their client and service binary hashes agree. In the full source tree run the following commands from QNX-Hub.

~~~sh
node twins/bench/i2c/queue/verify.mjs
node twins/bench/i2c/queue/stage.mjs /tmp/hub-queue-42 42
node twins/bench/i2c/queue/stage.mjs /tmp/hub-queue-137 137 reverse
~~~

For the small downloaded kit, run `node prepare.mjs /tmp/hub-queue-42` instead of the stage command. It creates the first plan with a new boot ID. Use a new directory. Keep the SDK and system image private.

1. Source the QNX SDP 8 environment. From the staged src folder run `sh build.sh`. It uses qcc -Vgcc_ntox86_64. Put both bin/hub-case-* executables in /system/bin of a disposable QNX 8 x86_64 guest. Run `sh observe.sh` there. Use the private pathname with no other test service running.
2. Alternatively, with a configured Linux SDK environment at $HOME/qnx800, copy the staged src into a new empty /vm and run `bash src/image.sh`. This helper targets the QEMU startup layout used here. Boot with networking disabled, a serial console and a disposable disk snapshot. If the generated startup script differs, use the manual method.
3. Save only lines from HUB-START through HUB-END inclusive. Import that log in the page. For the full source CLI append a path to verify.mjs, followed by the job number and optionally reverse. Use `node twins/bench/i2c/queue/verify.mjs /tmp/queue.txt 137 reverse`. Only the two bundled schedules are recognized by the browser.

A row starts with JOB, policy index 0–4, path, starting ID and attempt count. Each tuple lists the actual job ID, devctl status, library status and cleanup status. The last five values count arrivals, jobs, ignored repeats, resets and final jobs after the separate control order. The observer checks counts after the policy finishes. Intermediate queue positions in the viewer are illustrations. Digests bind the data to test inputs. The verifier does not authenticate who ran the test.

## Source and credit

This experiment is a Hub test fixture. The Raspberry Pi library derives from [QNX samples at 4d3db29](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/tree/4d3db29046f3a732508f976bcb94970326838aba) with [Mohit242-bit's change](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/3) and [our separate return-status change](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/13) combined locally. The sample sources retain their Apache 2.0 notices. Hub contributions use the MIT license. The new example requires cooperation from the queue owner. It does not add automatic retries to the upstream library.

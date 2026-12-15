# When does an old alert look new?

A receiver is still holding the alert for request R41. While it waits, the sender alternates between two request slots. It might be tempting to store a generation in a few bits and accept a pulse when that value matches. How many bits are enough?

**Try it.** Open the [offline application](../../../QNX-Hub-Guided-Tour.html) from the extracted repository, choose **Exit tour → Automotive → Catch a stale alert** and leave **10-bit counter** selected. Choose **Old limit · R1067**. The old alert is rejected. Now choose **First miss**. At R2089, generation 1,025 and generation 1 both end in the same ten bits. The receiver accepts both alerts. Step back one request. Only the current alert is accepted.

This is a controlled experiment in two processes. Dashboard wording gives the example a setting. No cockpit code, vehicle or physical device was involved.

## Run it on a laptop

From the repository root on Linux or macOS with Node.js 22.14 or later and a C11 compiler named `cc`, use a fresh directory name.

~~~sh
node tools/pulse-guard/mutations/verify.mjs host my-result
node tools/pulse-guard/mutations/verify.mjs verify my-result
~~~

The first command builds [the test](test.c) in a temporary directory. It uses the same [sender, reservation logic and transport](../../../trace/examples/fifo/src/bridge.c) as the QNX bridge experiment. On the host it uses POSIX pipes. The second command scores the output again without running any code in the result folder. A result includes `host.txt` or two small guest captures, `junit.xml`, `review.json` and `review.sha256`. No packages or network are required.

In Hub, **Download evidence** gives you the [Linux run](../../../web/pulse-observations.json) shown in the browser. Extract the ZIP to `returned` and check the digest against this copy of the repository.

~~~sh
node tools/pulse-guard/mutations/verify.mjs verify returned ead6368cfac9cf8edd1e00baec0a559fc0abc3feb7e0900585d4dc0560d0edc0
~~~

Fresh runs have their own digest. Processes, clocks and run IDs change. [Tests](../../../tests/pulse-mutations.test.mjs) check the exported ZIP, recompute the results and reject missing rows, altered reports, changed guest manifests, repeated IDs and reversed CPU counts.

## What the test catches

The [checker](oracle.mjs) uses request order to decide which event should be accepted. It tracks live tickets with a set and compares nanoseconds against an inclusive deadline. A clean control must pass each family. Each candidate changes one decision or ownership rule in C. We count a mutation once if the program differs from the intended behavior at least once.

| Change | First disagreement in the Linux run |
|---|---|
| Compare slot alone | R43 shares R41’s slot. |
| Compare ticket alone | R42 uses the same ticket in the other slot. |
| Keep 8, 9 or 10 generation bits | R553, R1065 and R2089 respectively. |
| Reject every pulse | R42’s current alert disappears. |
| Reuse the held ticket early | R43 receives ticket 0 while R41 still owns it. |
| Assume every reply releases a ticket | After a withheld release the sender offers a ticket that is still busy. |
| Ignore a release | A confirmed release leaves the sender waiting. |
| Reject equality | 1,000,000 ns is wrongly classified late. |
| Round down to microseconds | 1,000,001 ns is wrongly classified on time. |

The Linux run detected **11 of 11** planted changes. At the previous stopping point, R1067, only five of six identity changes had been detected. The ten-bit case goes wrong just once in 4,100 decisions. The cases were chosen for these rules. This is a test of sensitivity to those changes. It does not measure defect prevalence, overall coverage, vehicle reliability or adoption.

The sender keeps R41 outstanding, then tries 2,050 current requests. A separate test exercises both receipt and absence of an application release bit. The synchronous reply itself always arrives. This tests ticket accounting when permission is withheld. It does not simulate a crashed observer or recovery from a blocked kernel call. Two clock intervals are measured. Five exact boundary inputs test the arithmetic without depending on scheduler jitter.

## Run the same C program on QNX 8

On a licensed Linux x86-64 host with QNX SDP 8.0 and its QEMU target, load `qnxsdp-env.sh`. You need `qcc -Vgcc_ntox86_64`, `mkqnximage`, `qemu-system-x86_64`, Bash, Node.js, Python 3, `sha256sum` and `file`. Run in an empty directory without spaces outside the checkout.

~~~sh
hub=/absolute/path/to/QNX-Hub
bash "$hub/tools/pulse-guard/mutations/record.sh" returned
node "$hub/tools/pulse-guard/mutations/verify.mjs" verify returned
~~~

The runner creates separate one- and two-vCPU QEMU boots with no network interface. On QNX the two processes exchange `MsgSendPulse`, `MsgReceivePulse`, `MsgSend` and `MsgReply`. The verifier checks QNX OS 8.0.0 x86-64, CPU counts, unique run IDs, source and binary hashes, matching binaries, complete serial output, and the ordered observations. To collect two existing mutation captures, use `node tools/pulse-guard/mutations/verify.mjs qnx CPU1_DIR CPU2_DIR NEW_DIR`. Earlier sweep recordings do not qualify as new mutation captures.

Return **only** the inspected `returned` directory. Keep images, binaries, build logs and SDK files private. Send the printed SHA-256 separately so the recipient can run `verify returned EXPECTED_SHA256`. The checker regenerates JUnit and review JSON from the rows. A checksum by itself does not authenticate an author, prove the output came from hardware or establish independent validation. The report records origin as unverified.

## What actually ran

The [two earlier sweep boots](../target/README.md) recorded 1,026 token pairs each. The [two bridge boots](../../../trace/examples/fifo/native/README.md) recorded 16 pairs each. Every review checks the overlapping token and decision fields against these archives. The first 1,026 pairs cover the ticket, eight-bit and nine-bit decisions. The separate bridge cases also cover slot-only decisions. The Linux test exercised the longer range, ownership changes and deadline boundaries. No new native mutation capture is bundled.

Raw rows begin with `I` for a request, slot, generation, ticket, stale decisions and current decisions. The seven bits in each decision field are ticket control, slot only, ticket only, eight bits, nine bits, ten bits and reject all. `O` rows carry the ownership rule, withheld flag, two ticket numbers, stale decision, next reservation and retry. `T` rows carry a case, nanoseconds and the inclusive, strict and rounded results. JUnit has four control checks and eleven mutation detections per target. The CLI returns 0 for a verified complete detection, 1 for surviving mutations and 2 for an incomplete or inconsistent run.

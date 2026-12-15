# Catch a stale QNX pulse and send back a failing C test

A reviewer has proposed a one-line change. The receiver uses eight bits of a counter to identify a request. The patch gives it nine. Every existing check passes.

**Your job is to find the first request that breaks the patch, then make the receiver reject the old alert without losing the current one.** Allow five minutes for the browser exercise and another five to edit the C test.

[Download the source ZIP](https://github.com/alejandro-publius/qnx-physical-ai/archive/refs/heads/main.zip), extract it, and open [QNX-Hub-Replay.html](../trace/examples/fifo/QNX-Hub-Replay.html) in `trace/examples/fifo/`. You can also open `QNX-Hub-Review.html` and choose **Pulse patch** from the menu. The browser replays QNX 8.0.0 x86-64 recordings. You can finish the exercise offline. A fresh guest run requires the QNX SDK.

## 1. Read the two requests

In **Patch review**, select **8 bits**. R41 and R553 both used slot 0. The receiver has already taken the pulse for R41 but hasn’t finished checking it. It now has a second pulse for R553.

- R41 had generation 1. R553 has generation 257.
- The shaded bit cells are discarded. In eight bits both counters read 1.
- **R41 accepted** is the bug. The receiver treated an old alert as a new one. **R553 kept** is correct.

Choose **Try 9 bits**. The display now reads 1 and 257. All 64 checks pass. Open **View log** to inspect the original QNX observation, then close it.

Each check asks one of two questions. Did the old alert stay out? Did the real alert get through? Eight request gaps, two pause settings and two guests give 32 pairs and 64 decisions.

## 2. Predict the next collision

The sender alternates slots 0 and 1. A slot’s counter advances every second request. A nine-bit value repeats after 512 uses of that slot.

**Starting at request 41, what request number would you test next?**

Choose **Test past R553**. Watch the high bit drop out. Use the left and right arrows below the two rows to inspect the requests on either side.

<details>
<summary>Check the calculation</summary>

The first collision comes at `41 + 2 × 512 = 1065`. Generation 513 is `1000000001` in binary. Removing the leading bit leaves `000000001`. That is the same value as generation 1. R1064 and R1066 use slot 1, so both reject R41.

</details>

Select **View log**. The first extended trial shows this row on [line 1049](../tools/pulse-guard/evidence/x86_64-1/serial.log#L1049).

~~~text
1024 0 513 1 1 1 1 1 0 1
~~~

| Fields | Meaning |
| --- | --- |
| `1024 0 513 1` | Gap from R41, slot, full generation, current ticket |
| `1 1` | Eight bits accepted both pulses |
| `1 1` | Nine bits accepted both pulses |
| `0 1` | Tickets rejected R41 and kept R1065 |

Close the log. Select any colored square in the **2 vCPUs** row and choose **Inspect trial**. The process ID, pause setting and line number can differ. The decisions at R1065 should match. Trial 1 printed every request. The remaining 99 trials per boot printed every failure and a checksum over all the decisions. Moving to an unprinted request switches back to trial 1.

## 3. Take the failure into C

Stay on **9 bits**, select **R1065** below the graph and choose **Review files → Save C test**. In a terminal, change to the folder containing `pulse-case.c`. Use a C11 compiler on macOS or Linux.

~~~sh
cc -std=c11 -Wall -Wextra -Werror pulse-case.c -o pulse-case
./pulse-case
~~~

The first run should exit 1 and print `R41 stale 1 (want 0), R1065 current 1 (want 1)`. In `accept()`, keep the slot comparison and change the second half of the expression.

~~~c
return event.slot == active.slot && event.ticket == active.ticket;
~~~

Compile and run the same commands again. Expect exit 0 and `R41 stale 0 (want 0), R1065 current 1 (want 1)`. The file is a host test for this exact pair. It does not send pulses. To exercise your own predicate through 1,026 request gaps, [use the host runner](../tools/pulse-guard/README.md#try-your-own-predicate).

**Why can’t we just discard both alerts?** Try `(void)event; (void)active; return 0;` as the body of `accept()`. The first check passes. The second fails because the real alert is gone.

### Check all 1,026 pairs with your fix

Choose **Test your C guard on all 1,026 pairs** and **Save pulse-guard.c**. This file includes all the distinct token pairs from the two extended QNX runs. Use a new folder for the C file and run these two commands.

~~~sh
cc -std=c11 -Wall -Wextra -Werror pulse-guard.c -o pulse-guard
./pulse-guard > pulse.txt
~~~

The nine-bit rule should exit 1. Choose **Open pulse.txt**. The browser jumps to the one failure in 2,052 decisions. Try the ticket comparison in `pulse_accept()` and repeat. All 2,052 should pass. Use [a fresh two-process run](../tools/pulse-guard/README.md#send-one-editable-c-test) to check the returned decisions against your own code.

## 4. Find the part the receiver can’t fix alone

Close the dialog and select **Try reserved tickets**. All 200 trials passed. What stops the sender giving R41’s ticket to another request too soon?

Read [the sender and observer](../trace/examples/fifo/src/bridge.c). The sender reserves a ticket for each outstanding use of a slot. It sends the generation and ticket with [MsgSendPulse](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/m/msgsendpulse.html). The slot is encoded in the pulse code. A second channel carries a synchronous control message.

The observer calls [MsgReceivePulse](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/m/msgreceivepulse.html) and holds R41’s ticket 0. It uses [MsgReply](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/m/msgreply.html) on the **control message** to say which tickets can be released. A pulse itself has no reply. The serial number is the test’s answer key. The guard never sees it.

R1065 gets ticket 1. Both tickets for slot 0 are now busy. A third claim must wait. The [long test](../tools/pulse-guard/sweep.c) checks refusal at R1067 and the sender checks reuse after acknowledgment. This scheme assumes a single owner, one held pulse and reliable acknowledgments. A lost acknowledgment could exhaust the pool. A production design needs a recovery policy.

## 5. Check the deadline separately

Select **Counter wrap**, then **1 vCPU**, **Hold ticket** and **R553**. Leave the limit at 1,000 µs. Compare **No pause** with **Add 3 ms**.

On the recorded guest the send-to-check interval rose from 26.657 µs to 4,065.456 µs. The identity decision stayed correct. In **Review in CI**, turn on the timing requirement. The 64 identity decisions still pass, but 16 of the 32 time checks miss the limit. These times include synchronization and emulation. Measure again on your target before setting a device deadline.

## 6. Send back a review somebody can check

Return to **Patch review**, choose **Extended**, **9 bits** and **R1065**. Under **Review files**, save the review JSON. Reopen it in another copy using **Review files → Open an extended review**. Choose **Show this case**. Changing a decision in the JSON should make the page reject it.

From the repository root with Node.js 22.14 or later, verify the same file. Replace the path with the actual download location.

~~~sh
node tools/pulse-guard/check.mjs --target qnx --review /path/to/sweep-R1065.json
~~~

Expect `BLOCK` and exit 1. The review identifies the two guest records and the exact trial. It cannot prove who sent the file. To write JUnit for the repair, use a new output filename.

~~~sh
node tools/pulse-guard/check.mjs --target qnx --rule lease --junit fixed.xml
~~~

Expect `PASS` and 4,104 checks. Each combination of CPU count, request and decision has one name. Repeating a trial does not add new test names.

**A useful review comment** could read “The extra bit buys us 512 more requests. At R1065 the receiver accepts R41 again. Reserving the ticket kept the real alert in both guests. What releases a ticket if the observer exits before replying?”

[Build a fresh QNX recording](../tools/pulse-guard/target/README.md) · [Explore all 211 event orders](../trace/examples/fifo/README.md#follow-the-slot-reuse-failure) · [Compare JUnit files](../tools/port-review/GATE.md) · [Back to QNX Hub](../README.md)

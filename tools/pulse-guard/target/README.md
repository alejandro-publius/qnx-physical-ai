# Reproduce the R1065 collision on QNX 8

**R41 had already closed. At R1065 the receiver accepted its alert again.** This happened on every trial with the nine-bit guard. Reserving a ticket until the observer finished checking it kept the two alerts distinct.

## Read the recorded runs

Run these from the repository root with Node.js 22.14+. No compiler or SDK is needed.

~~~sh
node tools/pulse-guard/target/verify.mjs
node tools/pulse-guard/check.mjs --target qnx
~~~

The two QNX OS 8.0.0 x86_64 guests ran the same executable in QEMU. Each boot started 100 sender processes in sequence. These are 200 repetitions of a controlled workload across two boots.

| Rule | Incorrect old alerts per trial | Trials with an error | Real alerts dropped |
| --- | --- | ---: | ---: |
| 8 bits | At R553 and R1065 | 200/200 | 0 |
| 9 bits | At R1065 | 200/200 | 0 |
| Reserved tickets | None through R1067 | 0/200 | 0 |

Inspect R1065 on [one vCPU](../evidence/x86_64-1/serial.log#L1049) or [two vCPUs](../evidence/x86_64-2/serial.log#L1049). Both contain the row below.

~~~text
1024 0 513 1 1 1 1 1 0 1
~~~

The first four fields are the request gap, slot, full generation and ticket. The last six are accept decisions in pairs for eight bits, nine bits and tickets. Within each pair the first number refers to the old alert and the second to the current alert. Only `0 1` is correct. [Walk through it in the browser](../../../docs/pulse-codelab.md).

## How the sender and observer coordinate

The [sweep](../sweep.c) uses the original [bridge](../../../trace/examples/fifo/src/bridge.c). Two private QNX channels separate the event from the acknowledgment.

1. A child sends a pulse with `MsgSendPulse`. The pulse code identifies the slot. Its value packs the generation and ticket. The child calls `MsgSend` on the control channel with the full current state and waits for a reply.
2. The parent checks the sender with `MsgReceive`, takes the event with `MsgReceivePulse` and compares the decoded fields with that state. It retains a copy of the first event, R41. There is no requirement that a pulse remain queued for 1,024 requests.
3. For each new request from R42 through R1067 the observer checks the retained token and the current token against the active request. Each guard sees only two tokens. The sequence number stays in the harness.
4. `MsgReply` releases the current ticket after inspection. R41’s ticket stays busy until the last comparison. At R1067 the sender checks that a third reservation in slot 0 is refused. After acknowledgment it checks that the ticket is reusable.

Slots alternate. Slot 0 has generation 1 at R41, 257 at R553 and 513 at R1065. Cutting 513 down to nine bits leaves 1. Each boot cycles through four schedules 25 times. Around the R1065 receive, the observer requests a 1 ms pause before, after, both or neither. The experiment tests identity, with no deadline requirement.

Each guard makes 2,052 decisions per trial. The first trial logs all 1,026 rows. Every later trial logs every error. All trials include a checksum over the ten ordered fields of every row, error counts, sender PID and measured pause time. The [checker](../sweep.js) predicts the fields independently using integer arithmetic. It verifies the complete first trial and the shorter records against that prediction. It uses one JUnit name per CPU count, request and decision, so repeated trials give **4,104 distinct checks** per rule.

Each boot directory contains the console bytes, run ID, UTC times and source, program and image manifests. [Verification](verify.mjs) pins the two receipt hashes and compares the recorded source to the repository. The ordered 32-bit checksum catches inconsistent rows. SHA-256 handles file changes. Neither identifies the operator.

## Make a new recording

Use a private Linux x86_64 build machine with an activated QNX SDP 8.0, QEMU image components for x86_64, `mkqnximage`, Bash, Python 3, Node.js 22.14+, file, GNU coreutils and `qemu-system-x86_64`. Our compiler was `qcc -Vgcc_ntox86_64` with GCC 12.2.0. We used QEMU 8.2 with TCG. From the repository root, adjust the SDK path and use a work directory without spaces.

~~~sh
kit="$PWD/tools/pulse-guard/target"
work=$(mktemp -d)
cd "$work"
source "$HOME/qnx800/qnxsdp-env.sh"
bash "$kit/record.sh" 1
bash "$kit/record.sh" 2
~~~

The wrapper creates a new directory and run ID each time. It builds the probe and a disposable QEMU image. [The image step](../../qnx-guest/image.sh) checks the generated startup layout, leaves a serial console and removes network startup from this image. QEMU runs with no network adapter and a temporary disk overlay. Each recording stops after the final marker or a timeout. Our archive used the same build and boot scripts with the SDK and emulator in separate Linux containers.

Recheck a new directory with `node "$kit/verify.mjs" --capture /path/to/pulse-1.XXXXXXXX`. The verifier checks consistency and labels the origin unverified. Keep binaries, SDK files and images private.

**Limits.** This test assumes one owner per slot, two tickets, a single retained pulse and reliable acknowledgments. Backpressure can block new work. Lost replies, restarts, device latency and concurrent writers need separate tests. The probe also cross-compiled for AArch64. The runtime evidence here covers x86_64 only.

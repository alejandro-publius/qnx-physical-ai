# Catch a wrong QNX reply that fixes itself

**10 minutes · Node.js 22.14+ · Linux or macOS · C11 compiler named cc**

A station sign starts a new generation when the publisher restarts. Replies
from an earlier generation can arrive late. Your task is to keep a message
from the old publisher from changing the platform, without rejecting valid
updates from the current one.

The first three exercises run from the root of the downloaded kit or a Hub
checkout. They require no network or SDK. The last exercise uses QNX SDP 8.0
and a QNX OS 8.0 x86_64 target such as a QEMU guest.

## 1. Decide whether the sign is correct

The original and repaired programs finish on platform 14 in both saved boots.
Would a check of the final line catch a stale update?

```sh
node runtime/replay/check.mjs --input
node runtime/replay/check.mjs
```

The first number is the message count. Each line then gives the generation,
the sequence inside that generation and the assigned platform. Read rows 4–6.
The sign says 12. A message from the old generation asks for 9. A current
message asks for 13. Write down your expected replies before continuing.

## 2. Turn your answer into a test

```sh
work=$(mktemp -d)
cc -std=c11 -O2 -Wall -Wextra -pthread runtime/replay/platform.c -o "$work/sign"
node runtime/replay/check.mjs --input > "$work/input"
"$work/sign" host legacy < "$work/input" > "$work/legacy"
"$work/sign" host fixed < "$work/input" > "$work/fixed"
diff -u "$work/legacy" "$work/fixed"
```

The diff should identify a single changed line at reply 5. A difference
returns status 1. Check both streams using the same rule, including the
duplicate request at position 7.

```sh
node runtime/replay/check.mjs --verify < "$work/legacy"
node runtime/replay/check.mjs --verify < "$work/fixed"
```

The first command intentionally exits 1 with expected 12 and observed 9.
The second exits 0. A malformed or incomplete stream exits 2. To check
another implementation, pass the same input to it and pipe its eight
newline-terminated decimal replies into the verifier. No installation in
the producer repository is necessary.

The old generation reset the stored revision in [platform.c](../runtime/replay/platform.c).
The fix preserves it. A valid new assignment can still move to a lower
platform number. A rule that simply keeps the largest number is wrong.

## 3. Find a smaller test

```sh
node runtime/replay/check.mjs --sweep
```

This checks every nonempty subsequence of the eight original messages in
order. There are 255, since each message can be retained or removed. Both
C variants run in a new process for every case. An independent JavaScript
reference compares generation and sequence as a pair. The legacy variant
disagrees in 96 cases. Of those, 84 end correctly. The fixed variant agrees
in all 255. These are related variations on one trace, not 96 distinct bugs.

Messages 4, 5 and 6 form a shortest example. Two messages can demonstrate
a rollback, but a third is needed to hide it at the end. Try changing the
last platform from 13 to 7 and predict the result. A current 7 should win.

## 4. Repeat on QNX 8 and measure the timing

In an SDP 8.0 environment on the build host, run the following.

```sh
qcc -Vgcc_ntox86_64 -std=c11 -O2 -Wall -Wextra runtime/replay/platform.c -o sign
qcc -Vgcc_ntox86_64 -std=c11 -O2 -Wall -Wextra runtime/probes.c -o probes
node runtime/replay/check.mjs --input > input.txt
```

Copy the two executables and input to your prepared x86_64 guest. From
that directory on QNX OS 8, run the following.

```sh
uname -s
uname -r
uname -p
./sign x86_64 legacy < input.txt > legacy.txt
./sign x86_64 fixed < input.txt > fixed.txt
./probes x86_64 ipc,pulse 500 > mailbox.json
```

Bring the replies back and run the step 2 verifier on each file. Inspect
[transport.h](../runtime/replay/transport.h). In the native path the sender
waits in MsgSend while a receiver calls MsgReceive and MsgReply on a private
channel. The host substitute uses POSIX pipes. A local pulse in
[probes.c](../runtime/probes.c) has no reply. Compare each operation against
its own budget.

**Can p99 pass while some requests take longer than 100 µs?** The saved
mailbox-pair round trips have p99 values of 72.045 and 74.219 µs. The
maximums are 236.720 and 204.126 µs. Each 500-sample run has between one
and five observations over the example limit. Rank 495 passes, rank 500
fails, and no individual timings were saved. These are emulated timings,
not physical device performance or a worst-case guarantee.

## Evidence and scope

- [Original records](../runtime/replay/boots.json) contain the serial transcripts,
  launch commands, build manifests and capture metadata from two QNX 8.0.0
  x86_64 QEMU boots on Dec 11, 2026 Pacific time. The checker verifies pinned
  digests and hashes the included C sources. Hashes establish consistency
  with the saved records. They cannot authenticate a machine.
- The four instrument examples use deterministic synthetic display frames.
  The host C program checks all 1,440 frames across three scenarios. There
  are no patient inputs, device connections or clinical conclusions.
- [Light data](../runtime/replay/light.json) contains two decoded excerpts from
  [sigrok's public BH1750 captures](https://github.com/sigrokproject/sigrok-dumps/tree/0ad13477abc959d37fc9a5acbd23901c371c9c76/i2c/rohm_bh1750).
  The [conversion](https://cdn.velleman.eu/downloads/29/infosheets/bh1750fvi-e_datasheet.pdf#page=11)
  uses the recorded mode and measurement time. This checks interpretation
  of captured bytes. It does not test a physical sensor or driver.
- Keep the exported files together. The archive includes SHA256SUMS.
  A fresh run should be labeled separately from the bundled evidence.

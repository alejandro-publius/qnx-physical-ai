# Find the first request that fools a pulse guard

A receiver holds the pulse for R41 while the sender reuses two request slots. A maintainer proposes widening the counter by one bit. The proposed guard passes all 64 identity checks on the recorded inputs. How long does that fix last?

**Until R1065.** We checked all 1,026 gaps from R41 through R1067 in two QNX 8.0.0 x86_64 QEMU guests. The nine-bit rule accepted R41 at R1065 on all 200 trials. The ticket rule rejected R41 and kept the real alert each time.

From the source root, verify the [recordings and build protocol](target/README.md) with Node.js 22.14+. The first command returns 0. The second returns 1 and writes a JUnit file with the failing case on both CPU configurations.

~~~sh
node tools/pulse-guard/check.mjs --target qnx
node tools/pulse-guard/check.mjs --target qnx --rule 9 --junit qnx-nine.xml
~~~

To run a fresh host control on macOS or Linux, use a C11 compiler named `cc`. Set `CC` to another compiler executable if needed. No package installation or SDK is required.

~~~sh
node tools/pulse-guard/check.mjs
~~~

| Rule | On 32 recorded pairs | Fresh host decisions | Old pulse accepted at |
| --- | ---: | ---: | --- |
| Eight-bit counter | 60/64 | 2,050/2,052 | R553 and R1065 |
| Nine-bit counter | 64/64 | 2,051/2,052 | R1065 |
| Reserved ticket | 64/64 | 2,052/2,052 | None through R1067 |

R41 starts at generation 1 in slot zero. The same slot comes up every other request. R1065 has generation 513. Its low nine bits also read 1. A ticket works here because the sender reserves ticket 0 for R41 and issues ticket 1 for the next request in that slot. If both are in use, another claim must wait for acknowledgment.

## Send one editable C test

In [the replay](../../trace/examples/fifo/QNX-Hub-Replay.html), choose **Test your C guard → Save pulse-guard.c**. Or generate the same file from the source root. The default starts with the nine-bit patch.

~~~sh
node tools/pulse-guard/check.mjs --export-c pulse-guard.c
cc -std=c11 -Wall -Wextra -Werror pulse-guard.c -o pulse-guard
./pulse-guard > pulse.txt
~~~

The C file includes the 1,026 different token pairs shared by both extended guest runs. It needs only a C11 compiler. Expect exit 1. Open `pulse.txt` in **Test your C guard**. The first failure is R1065. Drag the slider one step left and the decision changes. Edit only `pulse_accept()`, rebuild and compare.

The browser checks every input and shows what the file reports. To confirm the decisions, inspect the C source first and run this command only with code you trust.

~~~sh
node tools/pulse-guard/check.mjs --guard ./pulse-guard.c --confirm ./pulse.txt --junit confirmed.xml
~~~

Hub compiles the same function into a separate sender and observer with live POSIX pipes. It compares all 2,052 decisions with your file before writing JUnit. A mismatch stops the review with exit 2. A reproduced failure exits 1. A reproduced pass exits 0. This checks the host rule. The QNX recordings remain unchanged.

## Try your own predicate

Save this example as `my-guard.h` in a new folder. The runner supplies the `Token` type with integer fields `slot`, `generation` and `ticket`. Return nonzero to accept a pulse. Use a pure predicate with no side effects.

~~~c
static int pulse_accept(Token event, Token active) {
    return event.slot == active.slot &&
           (event.generation & 511) == (active.generation & 511);
}
~~~

Use `--guard` only with your own trusted source. The command compiles and runs it on your machine. Substitute your header path and use a new output filename for each report.

~~~sh
node tools/pulse-guard/check.mjs --guard /path/to/my-guard.h --junit candidate.xml
~~~

Expect exit 1. Keep the slot comparison and replace the counter comparison with `event.ticket == active.ticket`. Run again with a different output filename. Both rejection of the stale pulse and acceptance of the current one must pass at every step. A guard that drops both fails 1,026 current checks.

## Reproduce a review in CI

Run each command separately. The candidate and the two-report comparison intentionally return 1. The other commands return 0. The last two need Python 3.

~~~sh
node tools/pulse-guard/check.mjs --rule lease --junit before.xml
node tools/pulse-guard/check.mjs --rule 9 --junit candidate-nine.xml
node tools/pulse-guard/check.mjs --guard /path/to/my-fixed-guard.h --junit fixed.xml
node tools/port-review/gate.mjs before.xml candidate-nine.xml
node tools/port-review/gate.mjs before.xml candidate-nine.xml --rerun fixed.xml
~~~

Use the edited ticket predicate for `my-fixed-guard.h`. To rehearse without writing a header, replace `--guard /path/to/my-fixed-guard.h` with `--rule lease`. The comparison names `hub.pulse.host::R1065.stale` as lost and then restored. You can also import the XML in [Hub](../../QNX-Hub-Guided-Tour.html) under **compare test results → Your files**.

The default command evaluates all three built-in rules and uses the ticket rule for the exit status. Select one of `--rule 8`, `--rule 9`, `--rule lease` or `--guard FILE` to choose what gets scored and exported. Exit 0 means the selected predicate passed, 1 means a wrong decision and 2 means the check could not be completed.

## What ran where

- **Recorded QNX inputs.** The [archive verifier](../../trace/examples/fifo/native/verify.mjs) checks the four saved boots. The two bridge recordings contain eight request gaps, two delay settings and two CPU configurations. The checker matches the host tokens and built-in decisions to every recorded pair. Repeated inputs count separately. Custom code executes only on the host.
- **Fresh host sweep.** The [test](sweep.c) compiles the [original probe](../../trace/examples/fifo/src/bridge.c) unchanged into a new harness. Its sender and observer run as separate processes using POSIX pipes. The observer retains R41 and compares it with every request from R42 through R1067. The [checker](check.mjs) independently predicts the collision points and verifies every row. JUnit includes only these host decisions.
- **Extended QNX runs.** The [other two boots](target/README.md) use QNX pulses and synchronous messages. The checker verifies 100 trials per boot. With `--target qnx` the XML contains 4,104 unique checks across the two CPU configurations. To inspect a saved browser review, replace `--rule 9` with `--review FILE.json`.
- **Limits.** The experiment assumes one owner per slot, reliable acknowledgments and a single held pulse. It checks identity. It cannot establish board latency, recovery from a lost acknowledgment or correctness beyond the tested sequence.

[Inspect the QNX experiment](../../docs/pulse-codelab.md) · [Run the regression tests](../../tests/pulse-guard.test.mjs)

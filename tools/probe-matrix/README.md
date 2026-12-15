# Which QNX tests fit this file?

[mailbox.c](../../examples/mailbox.c) sends a pulse on line 13 and asks for a reply on line 19. Hub suggests two tests. One times pulse delivery. The other times a message round trip.

Open [QNX-Hub-Guided-Tour.html](../../QNX-Hub-Guided-Tour.html) from the extracted source ZIP. Choose **Exit tour** on the first screen, then **find tests for your code** and **Try mailbox.c**. In the local server, use **Workspace → Find matching workflows**.

![Ten runs of the message and pulse probes. The second guest missed a 100 microsecond message limit twice.](../../docs/probe-timing.png)

## Read a single run

Leave **Message passing** selected. For a 100 µs example limit, all five runs in the first guest qualify. The second guest missed twice.

| Run | One vCPU, p99 in µs | Two vCPUs, p99 in µs |
| ---: | ---: | ---: |
| 1 | 27.316 | 84.690 |
| 2 | 25.282 | 54.082 |
| 3 | 32.853 | 72.474 |
| 4 | 24.556 | [192.436](evidence/x86_64-2/serial.log#L624) |
| 5 | 23.010 | [139.270](evidence/x86_64-2/serial.log#L948) |

Select the longest bar. Its process ID is 1032209. [Line 624](evidence/x86_64-2/serial.log#L624) lists both results in nanoseconds. The message p99 is 192436. In that run, 495 of 500 message round trips took at most 192.436 µs. Try `192.435` and then `192.436`. One nanosecond changes the count from nine to ten because equality passes. The underlying recordings stay the same.

**Save comparison** writes a small JSON file. To check it in a second copy of the app, return to **Find matching workflows** and select **Open a saved comparison**. Hub recalculates the result from the two recordings. The file contains the selected tests, one limit, run IDs, hashes and measurements. It omits the C source and filenames.

**Use limit in workflow** starts a draft with the selected probe’s p99 limit in nanoseconds. The other probe has no limit. The draft carries no results. Choose a limit from your application requirements and [run the tests on your target](../../docs/runner.md). QEMU scheduling alone can change a measurement. A single boot at each CPU count cannot show that adding a CPU caused the difference.

## Check it from a terminal

Use Node.js 22.14+ from the repository root. These commands read both original guest logs offline.

~~~sh
node tools/probe-matrix/target/verify.mjs
node tools/probe-matrix/check.mjs --probe ipc --limit 100 examples/mailbox.c
node tools/probe-matrix/check.mjs --probe ipc --limit 192.436 examples/mailbox.c
~~~

The 100 µs comparison exits 1. The 192.436 µs comparison exits 0. Exit 2 means Hub could not check the input. You can pass several C or C++ files. Choose a detected probe from `clock`, `mutex`, `pipe`, `shm`, `ipc` and `pulse`. The limit is in microseconds with up to three decimal places.

To save a comparison from the terminal, use a fresh output name. A limit miss still produces a complete file.

~~~sh
node tools/probe-matrix/check.mjs --probe ipc --limit 100 --json examples/mailbox.c > mailbox.json
node tools/probe-matrix/check.mjs --review mailbox.json
~~~

The same command reads a comparison saved in the browser. It checks the probe order, precise measurements, limit decisions, CPU counts, process IDs, console line numbers and recording IDs. Anyone can choose a different limit or set of probes. A comparison cannot prove who chose them or which source file they used.

## What ran on QNX

Hub reads C and C++ as text and groups recognized calls by operation. For this example the ordered list is `ipc,pulse`. [See the results for 19 public files](SOURCES.md). Only [Hub’s C probes](../../runtime/probes.c) ran in these guests. Hub never executes the input application.

* The message test uses two threads. The sender calls `MsgSend` with a four-byte token and checks that the server replies with the inverted bits. The pulse test sends a value with `MsgSendPulse` and reads it back on the same thread with `MsgReceivePulse`. Each timing includes the call to `TimerTimeout`.
* Six probes give 63 nonempty sets. The [driver](driver.c) runs every set five times per boot. Each pass visits all 63 in a different order. Within a set the probe order always matches the scanner. Each process runs once and exits. A host build of the driver can only list the plan with `--list`.
* The one-vCPU and two-vCPU QNX OS 8.0.0 x86_64 guests each launched **315 probe processes**. Across both boots the probes produced 1,920 results. Each result summarizes 500 samples, for 960,000 samples in total. The consoles preserve the median, p99 and maximum, plus functional status. Individual samples were discarded. The [percentile calculation](../../runtime/probes.c#L359) takes the 495th of 500 sorted values for p99.
* The [verifier](target/verify.mjs) checks the source and program manifests, console hashes, run order, unique process IDs within each boot, target, statuses, timings and exit codes. It reproduces [the browser data](../../web/probe-records.mjs) byte for byte. Use `--write` only to regenerate that file from the pinned logs.

[One-vCPU console](evidence/x86_64-1/serial.log) · [Two-vCPU console](evidence/x86_64-2/serial.log) · [Source matcher](../../web/match.mjs) · [Browser tests](browser.cjs)

## Record your own runs

Use an activated QNX SDP 8.0 on Linux x86_64 with the [same host tools and QEMU image components as the pulse experiment](../pulse-guard/target/README.md#make-a-new-recording). Our compiler was `qcc -Vgcc_ntox86_64 -std=c11 -O2 -Wall -Wextra` with GCC 12.2.0. The driver also uses `-Werror`. We used QEMU 8.2 with TCG. From the repository root, adjust the SDK location and use a work directory without spaces.

~~~sh
kit="$PWD/tools/probe-matrix/target"
work=$(mktemp -d)
cd "$work"
source "$HOME/qnx800/qnxsdp-env.sh"
bash "$kit/record.sh" 1
bash "$kit/record.sh" 2
~~~

Each command builds the two programs and a disposable guest with no network adapter. It starts QEMU, checks the serial output and prints a directory name. A timeout, missing final marker or invalid run stops the check. Keep the generated image, SDK and binaries private. To recheck an individual directory, use `node "$kit/verify.mjs" --capture /path/to/matrix-1.XXXXXXXX`. A valid capture establishes consistency only. It does not identify the operator.

For the archived runs we used the build and boot steps in separate Linux containers. The combined [single-host wrapper](../qnx-guest/record.sh) is provided for convenience. We have not run it end to end on a licensed single-host installation.

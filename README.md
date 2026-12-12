# QNX Hub

**Find the first wrong value, isolate the events that caused it and keep a test for the next release.** QNX Hub combines a local Git history viewer, a C replay runner, a virtual display workbench and libraries of test cases and workflows for QNX 8.0 developers.

## Start with the evidence

| Question | Where to start | What to look for |
| --- | --- | --- |
| When did the behavior change? | [Compare](docs/revision-study.md) | Review up to 64 first-parent revisions with saved observations. The included six-commit example has a failure, recovery and recurrence. |
| Which messages do I need? | [Replay](docs/reduction.md) | Minimize eight messages to three and confirm the wrong value and recovery with two C builds. |
| Can the screen be wrong while every digit looks valid? | [Devices](docs/device-bench.md) | Select **Reproduce 0005 → 0009**. Compare 70 simulated faults with two [pinned C programs](docs/display-lab.md) on a host. |
| How can a colleague reproduce this? | [Casebook](docs/casebook.md) | Fork a versioned case and export it with a fingerprint. Open it in Replay to [export a standalone workflow](docs/replay.md). |
| What should I measure on QNX? | [Registry and Builder](docs/compatibility.md) | Review source hints, select probes, run locally and [compare captures](docs/compare-targets.md) from a prepared target. |

The Git example uses constructed history and actual C recordings. Compare reads committed observations, so a missing snapshot leaves a gap. A change in recorded output is a lead for investigation. It does not establish which line caused the change. The device experiments use simulated pins and time. Native QNX execution and use by independent developers remain open.

[Try the codelab](docs/codelab.md) · [Inspect recorded runs](docs/evidence/README.md) · [Prepare a QNX runner](docs/runner.md) · [See real source matches](docs/field-check.md) · [Share a recipe](CONTRIBUTING.md)

## Does the display show what the app sent?

Open **Replay → Virtual displays** to compare two unchanged C programs from the QNX Raspberry Pi samples. A host model records the segment pins. Across a full count on each display, all 10,010 clean values matched. Switch off one segment in the model for one count and the visible 8 becomes 0. The next 9 displays normally. [Reproduce the experiment](docs/display-lab.md) from the pinned sources.

## Can a delayed message roll back an application?

After a reconnect, a delayed message tries to replace 12 with 9. At event 5 a scoreboard and a platform sign both accept the old value. The patch ignores it. The next valid update must still appear.

| Local experiment | Result |
| --- | --- |
| [50 clean and 50 delayed streams](replay/validate.mjs) per C display | Each original failed all 50 delayed cases. Each patch passed all 100 cases. |
| [Transfer to a new Git project](scripts/consumer-check.mjs) | An authored JavaScript example reproduced the mismatch and rejected truncated data. |

These 400 C executions used POSIX pipes on the host. QNX message passing requires a prepared target and remains unverified. The inputs and defects were created for this exercise.

## Try it in a minute

Use macOS or Linux with Node.js 22.14+, Bash and a C11 compiler named `cc`. Use Git 2.30+ for local history analysis. The app uses only built-in Node modules.

```sh
git clone --single-branch --branch qnx-hub https://github.com/alejandro-publius/qnx-physical-ai.git qnx-hub
cd qnx-hub
node hub.mjs serve
```

Open [127.0.0.1:4173](http://127.0.0.1:4173/). To change ports, pass a number after `serve`.

For a walkthrough, open [Compare](http://127.0.0.1:4173/#compare), select the third revision and choose **Open in Replay**. Click **Minimize case → Use reduced case → Run both versions**. At event 2, the original shows 9 while the patch holds 12. At event 3 both advance to 13. Choose **Save to Casebook** to keep a copy in this browser.

For a self-contained demo, run `node scripts/demo.mjs > qnx-hub-demo.html` and open the HTML in a modern browser. Compare, Replay, Devices and Casebook run locally. The offline demo uses embedded host recordings and recomputes edits with browser models. Running C programs and generating installation bundles require the local Hub or CLI.

Open [Replay](http://127.0.0.1:4173/#replay) and select **Run both versions**. Switch the display, edit the events with **Fork case**, or try the clean control. The browser labels modeled, measured and imported results separately. The [replay guide](docs/replay.md) explains how to test another application and use the native runner.

## Build a workflow from source

1. Select **Match my code → Try mailbox.c**. Inspect the five source matches. A pulse carries an update. A synchronous message asks for the current value. Choose **Build from code** to create an editable two-probe workflow.
2. Select **Install**, switch between x86_64 and aarch64le, and inspect the digest and generated YAML. Download a ZIP or choose a clean project folder in a compatible browser. Review all seven files before committing them together.
3. In **Codelab**, run the POSIX baseline twice. Compare the runs. Try the deliberately tight **1 ns** pipe limit. A correct transfer can fail its latency budget, and a failed run still produces a report.
4. Follow the [native runner guide](docs/runner.md) to take measurements on QNX 8.0. Bring the JSON report back to **Runs** with the exact recipe and Hub revision.

## What you can share

The [catalog](registry) contains nine workflows across ten versions. Five work on a POSIX host. Four require native QNX APIs. Choose a version, change probe order, set sample counts and add p99 limits. Each release is a data-only JSON document. The local registry rejects replacement versions and unrecognized fields, including shell commands.

Contributors share recipes and version-specific reviews through Git. Local changes stay in your checkout until you share the JSON or commit them. Source matching runs in the browser. The local server accepts recipes, replay data and reports. Your C/C++ files stay in the browser. Reviews use self-reported handles. Browser bookmarks and local run history are private to the workstation.

[Five public inputs](docs/field-check.md) exposed a gap in preset selection. Only two had an exact catalog match. The custom builder covers the full set of detected probe families, including combinations such as mutexes and pulses. These are static recommendations. Review them against the actual build and deployment.

## What runs

| Probe | Measurement | Environment |
| --- | --- | --- |
| `clock` | Monotonic reads and ordering | Host or QNX |
| `mutex` | Uncontended lock, counter update, unlock | Host or QNX |
| `pipe` | 32-bit token transfer with a value check | Host or QNX |
| `shm` | Write through one shared mapping, read through another | Host or QNX |
| `ipc` | Request, receive and verified reply between threads on a private channel | QNX only |
| `pulse` | Send and receive a local pulse, check code and payload | QNX only |

The [C probes](runtime/probes.c) sample the selected system operations in isolation. They do not execute or validate the application's business logic. Run them under representative load. Example limits are starting points. Clock resolution, virtualization and scheduling affect results. Use a comparable machine for baselines.

The compiler writes one manual-dispatch workflow, a versioned recipe, a SHA-256 manifest, a standalone Node runner, a report validator and the C and shell runtime. It pins external actions by commit. The native path uses a Linux self-hosted runner with QNX SDP 8 and an already booted QEMU guest or board. No images, credentials or license files are distributed. Host previews cannot run the native-only probes.

## CLI

```sh
node hub.mjs doctor
node hub.mjs inspect examples/mailbox.c
node hub.mjs match examples/mailbox.c
lab=$(mktemp -d)
node hub.mjs reduce replay/late-score.json > "$lab/reduced-case.json"
node hub.mjs suggest examples/mailbox.c > "$lab/recipe.json"
node hub.mjs install "$lab/recipe.json" x86_64 "$lab/native"
node "$lab/native/.qnxhub/run.mjs" --verify
node hub.mjs run posix-baseline > "$lab/host.json"
node hub.mjs verify "$lab/host.json"
node hub.mjs --help
```

Use the installation's separately recorded digest as the last argument to `--verify` for a trusted reference. Report checks recompute the recipe, digest and budget verdicts. They cannot prove who ran the probes or authenticate a remote system. A measurement above budget returns status 1, a setup or verification error returns 2. Keep timing data private until you have reviewed your license and project policy.

## Reproduce the checks

```sh
npm test
npm run check
```

The test suite covers native dispatch with simulated toolchain and transport responses, real portable execution, report and bundle integrity, failed budgets, local publication, reviews, the API and ZIP installation. The catalog compiles to 26 compatible version–target bundles. That count represents generated artifacts.

The same portable bundle ran on macOS arm64 and Ubuntu x86_64 in GitHub Actions. The [recorded runs](docs/evidence/README.md) include a deliberate timing failure and commands to verify all three reports. Native QNX compilation and execution still need a prepared runner and guest or board.

Independent Developer Tooling & Host Tools project for QNX 8.0. [MIT license](LICENSE). Earlier robotics setup notes are [preserved separately](docs/physical-ai-setup.md).

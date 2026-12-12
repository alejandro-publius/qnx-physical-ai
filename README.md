# QNX Hub

**Test a change before you have the board.** QNX Hub connects source review, real-time scheduling experiments, software replay, device models and shareable workflow recipes for QNX OS 8.0. It runs locally with Node.js and a C compiler. No npm dependencies.

[Start locally](#try-it-in-a-minute) · [Codelab](docs/codelab.md) · [Verify a pack](docs/run-pack.md) · [Collect native evidence](docs/target-check.md) · [Contribution guide](CONTRIBUTING.md)

## Would your test still catch the bug?

Open [Share → Change requests](http://127.0.0.1:4173/#forks) or run `node scripts/demo.mjs --forks --out changes.html`. A late parcel count makes two old C receivers show 9 instead of 5. Both fixed receivers pass after a proposed edit. So do the broken ones. Choose **Try removing event 1**, then **Keep both tests**, to see why adding the smaller case preserves more coverage.

In [400 single edits](docs/replay-sensitivity.md) to this constructed stream, the fixed programs passed every time. **Four edits also hid the original failure.** Explore them in **400 edits**. The host sweep checked 1,600 fresh C processes against the model. This is a controlled example, with no estimate of real-world defect frequency.

[Change requests](docs/change-requests.md) connect the [project catalog](docs/exchange.md) to a new review workflow. Fork an input, [search for a counterexample](docs/challenge.md), check the behavior side by side, discuss the proposed revision and preview a three-way merge. The [CI checks](.github/workflows/hub-ci.yml) compare committed packs. The local app exports review files and never posts to GitHub.

## Can an application return success while the device is wrong?

Open [Hardware lab](http://127.0.0.1:4173/#studio) or build a standalone copy with `node scripts/demo.mjs --studio --out hardware.html`. Start with **Climate sensor**. A one-bit error changes a 25.000 °C reading into a plausible 30.469 °C. Select the clean control, then inspect the proposed patch. Both versions ran as host C against a virtual device. [See the source, limits and reproduction steps](docs/studio.md).

| Pinned QNX example | Measured outcome | Original | Proposed patch |
| --- | --- | ---: | ---: |
| [SHT3x](docs/studio-climate.md) | Single-bit frame changes accepted | 48 / 48 | 0 / 48 |
| [MAX7219](docs/studio-matrix.md) | Failed chase writes followed by exit 0 | 16 / 16 | 0 / 16 |
| [Keypad](docs/studio-keypad.md) | One held key reported twice after a failed release read | 8 / 16 | 0 / 16 |
| [BH1750](docs/studio-light.md) | Post-open failures without a cleanup call | 5 / 5 | 0 / 5 |

These are constructed faults. A failed LED turn-off can still leave a row lit. The light patch leaves the conversion unchanged. Download the diffs, save a case to Exchange or [compare your own run](docs/studio-compare.md). The experiments use unmodified source at one public revision as the baseline. The changes are independent proposals.

## Review a change in a real driver

Choose **Workflows → Project review**. Between two public QNX revisions the scanner found one new hardware header among 103 eligible files. Open the [PCA9685 experiment](docs/project-review.md) and compare **1. Reset channels** with **2. Set mode 2**. Both failures returned the same I/O error. Only the second reached cleanup. See every transfer, download the six startup recordings or follow the result to the upstream code. The driver ran on a host with a virtual I²C bus.

To **review your own change**, drop source ZIPs into Compatibility or bundle two Git revisions, build diagnostics, CSV recordings and an optional test campaign in one offline HTML file. [Create a review](docs/project-review.md#review-your-own-change).

## What can go wrong?

Open the overview and toggle **Stuck on**. The program still sends 0005. One stuck segment makes the display read 0009. Over all 10,000 counts, this specific fault produces 2,000 wrong readings and zero invalid numbers. Choose **Inspect first fault** to explore the pin state and compare the browser model against recorded host C runs.

| Question | Start here | Evidence you can inspect |
| --- | --- | --- |
| Did the port introduce a new dependency? | [Workflows → Compatibility](docs/audit.md) | Compare source folders or local Git commits. Follow a finding to its line and turn API matches into a workflow. A static scan cannot prove a successful build. |
| Which diagnostics are new? | [Debug → Build logs](docs/build-log.md) | Compare compiler and linker output, jump to a line and export a redacted summary. |
| Did my application recover? | [Debug → Traces](docs/traces.md) | Compare [C recordings](docs/capture.md) in order and test the same inputs in Replay. |
| Can I verify a run without the runner? | [Share → Test results](docs/results.md) | Recompute verdicts from local campaign reports. For labs without SSH use the separate [field kit](docs/field-kit.md). |
| Which change first broke the display? | [Debug → Compare](docs/revision-study.md) | The example uses real C recordings in six constructed commits. Missing observations remain unknown. |
| How small can the failure get? | [Debug → Replay](docs/reduction.md) | Reduce eight events to three, retain the stale value and recovery, then [take a ZIP](docs/replay.md) into another repository. |
| Who pays for a recovered deadline? | [Simulate → Playground](docs/playground.md) | Explore case 83. Compare thread deadlines with and without inheritance across 2,048 constructed inversion workloads. |
| Is the device showing the right value? | [Simulate → Displays](docs/device-bench.md) | Recompute 70 display faults against two [pinned upstream programs](docs/display-lab.md) with virtual pins. |
| What if scans arrive out of order? | [Simulate → Conveyor](docs/twin.md) | Compare 13,520 routing decisions with an independent C controller. ID matching prevented 1,480 wrong routes at the cost of 361 additional holds in the study. |
| How do I hand this to a teammate? | [Share → Casebook](docs/casebook.md) and [Exchange](docs/exchange.md) | Fork a release, compose a pack or check out five shared packs. Run the same inputs locally or in CI and export JUnit results. |
| What can run on QNX? | [Registry and Builder](docs/compatibility.md) | Author host and native probes, export a workflow and [compare captures](docs/compare-targets.md) from a prepared runner. |

The scheduling studies model a single processor. Conveyor and GPIO experiments use simulated inputs. Host C results confirm specific software behavior. Native execution and independent user adoption remain open.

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

For a self-contained demo, run `node scripts/demo.mjs > qnx-hub-demo.html` and open the HTML in a modern browser. The standalone app includes seventeen views with the registry, source scanner, experiments and pack catalog. It supports local project imports and creates workflow and replay ZIPs offline. It uses host recordings and browser models. Running C, reading Git objects and collecting native results require the checkout. If browser storage is blocked, export your work before closing the tab.

Open [Replay](http://127.0.0.1:4173/#replay) and select **Run both versions**. Switch the display, edit the events with **Fork case**, or try the clean control. The browser labels modeled, measured and imported results separately. The [replay guide](docs/replay.md) explains how to test another application and use the native runner.

## Build a workflow from source

1. Open **Workflows → Registry**. Select **Match my code → Try mailbox.c**. Inspect the five source matches. A pulse carries an update. A synchronous message asks for the current value. Choose **Build from code** to create an editable two-probe workflow.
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

## Reproduce the portable experiments

Run the following from the Hub root. The local campaign creates a new directory for the reports. A pack contains only validated data. Its runner exercises the bundled programs and distinguishes host checks, model observations and checks that need QNX.

```sh
lab=$(mktemp -d)
node scripts/run-pack.mjs --example > "$lab/example.pack.json"
node scripts/run-pack.mjs "$lab/example.pack.json" --junit
node scripts/catalog-packs.mjs
node scripts/target-check.mjs run "$lab/host"
node scripts/target-check.mjs verify "$lab/host" --expect host
node scripts/scheduler-study.mjs
node scripts/sorter-study.mjs
node hub.mjs audit examples --json
```

See [the native checklist](docs/target-check.md) for the opt-in cross-compile and guest or board run. The [CI workflow](.github/workflows/hub-ci.yml) also audits two pinned revisions of the official Raspberry Pi examples and packages a standalone page, source comparison, test pack and host reports with each successful run.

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

# QNX Hub developer guide

[Start with the job queue](README.md) · [Test the next revision](docs/keep-the-test.md) · [Explore the catalog](#what-you-can-share)

**Replay a missing reply.** Open [the offline viewer](QNX-Hub-Review.html) or start the catalog with `npm start` and choose **Replay a lost reply**. Compare retries, inspect the two guest recordings and hand a regression test to another checkout. Follow the [queue codelab](twins/bench/i2c/queue/README.md) to test your own C header.

**Explore the [QNX 8 trace](http://127.0.0.1:4173/trace.html).** Start the local server with `npm start`, or open `trace/QNX-Hub-Trace.html` directly. Recreate a false alert at step 15, switch the tag policy and check the valid alert at step 19. Open **Show records** for the communication events and **Evidence** for the exhaustive runs. [Read the trace guide](trace/README.md) or run `node trace/tests/qnx.mjs`.

**Replay a delayed pulse.** Start with [Priority replay](http://127.0.0.1:4173/priority.html) after `npm start`. Two urgent pulses pass a delayed one. Choose **Apply fix**, then **Valid alert**. The [reproduction guide](trace/README.md) includes a standalone C runner and the verified results from one- and two-vCPU QNX 8.0.0 guests. The recorded events concern a bounded software test in QEMU. No physical device was exercised.

**Try the pulse debugger.** Run `npm start` in the extracted directory and open [Pulse review](http://127.0.0.1:4173/pulse.html). The alert at step 7 belongs to a previous request that shared the same ID. Keep the order fixed and switch to a generation check. Export the selected step to C and VS Code. [Reproduce the experiment](runtime/pulse/README.md). The demo uses synthetic events. Native QNX execution requires a configured target.

**Start with a failing test.** From the extracted folder run `npm start` and open [Release replay](http://127.0.0.1:4173/release.html). Both signs finish on 14. Only one was right throughout the trip. [Follow the review](docs/release-review.md) to isolate the wrong reply, download a five-message C regression and check another implementation.

**Return a tested change.** Open **Explore projects → POSIX baseline → Fork**. Change the sample count, choose **Propose change**, and export the tested proposal. A teammate can open it in **Change review** and rerun the host checks before accepting.

The catalog lives in this Git checkout. **Publish locally** writes a new version here. To share it, exchange JSON files or propose a pull request with the test target and results. Hub does not host public accounts or automatically push changes. QNX runs require a prepared runner and guest or board.

[Try the codelab](docs/codelab.md) · [Inspect recorded runs](docs/evidence/README.md) · [Prepare a QNX runner](docs/runner.md) · [See real source matches](docs/field-check.md) · [Share a recipe](CONTRIBUTING.md)

## Release replay

Start Hub with `npm start` and open [Release replay](http://127.0.0.1:4173/release.html).
Both station signs finish at 14. Find the wrong platform in the middle and
download a standalone C test. Two recorded QNX 8 boots, synthetic instrument
replays and captured light readings are labeled separately. The
[codelab](docs/release-replay.md) runs offline with Node and a C compiler.
Run `node runtime/replay/check.mjs --sweep` to compare all 255 nonempty
subsequences on the host.

## Genome Lab

### Instrument twins

Run `npm start` and open [the 3D viewer](http://127.0.0.1:4173/twins.html). Select **Bedside monitor** and **Next fault**. At 9 seconds the received number matches, but the device still hears from A after switching to B. The inspector shows why a number-only check would miss the error. Compare this with the [lab robot](http://127.0.0.1:4173/twins.html#robot), [sequencer](http://127.0.0.1:4173/twins.html#sequencer) and [imaging scanner](http://127.0.0.1:4173/twins.html#scanner).

Drag to rotate, use **Parts** to inspect each model and select a time in **Event log**. Switch between clean, single and repeated faults with the same data seed. Each replay contains 120 synthetic frames. A missing reading stays blank. A rejected update is withheld. The receiver checks identity and order, so an incorrect value with plausible metadata can escape detection.

Export JSON and open it with **Verify report** to replay every decision locally. The [independent C verifier](twins/README.md) reads the CSV export. A matching report establishes consistency with this model only. All four instruments are illustrations of data delivery with synthetic values, independent of physical devices, biological procedures, patient data and native QNX execution.

The included browser bundle works without a runtime install. WebGL 2 enables the 3D view. Without it the inspector and replay use a static equipment preview. For development, run `npm install --prefix web/twins` followed by `node web/twins/build.cjs` from this project. To also generate a portable, self-contained version use `node web/twins/build.cjs /tmp/Genome-Lab-Twins.html`. Run `node --test tests/twins-*.test.mjs` for the twin checks.

### Synthetic packet delivery

[Launch the lab locally](http://127.0.0.1:4173/#genome) · [Read the codelab](genome/README.md) · [Inspect the relay](genome/relay.c)

Can 384 packets hide 16 missing regions? Replay synthetic coverage summaries against a real C receiver, examine a chromosome map and export the experiment as a GitHub Action. **Match relay.c** connects the lab to the workflow builder. Each product works on a laptop. QNX message passing needs a prepared QNX 8 guest or board.

## Try it in a minute

Use macOS or Linux with Node.js 22.14+, Bash and a C11 compiler named `cc`. The app uses only built-in Node modules.

```sh
# Run from the extracted folder containing hub.mjs
node hub.mjs serve
```

Open [127.0.0.1:4173](http://127.0.0.1:4173/). To change ports, pass a number after `serve`.

1. Select **Match my code → Try mailbox.c**. Inspect the five source matches. A pulse carries an update. A synchronous message asks for the current value. Choose **Build from code** to create an editable two-probe workflow.
2. Select **Install**, switch between x86_64 and aarch64le, and inspect the digest and generated YAML. Download a ZIP or choose a clean project folder in a compatible browser. Review all seven files before committing them together.
3. In **Codelab**, run the POSIX baseline twice. Compare the runs. Try the deliberately tight **1 ns** pipe limit. A correct transfer can fail its latency budget, and a failed run still produces a report.
4. Follow the [native runner guide](docs/runner.md) to take measurements on QNX 8.0. Bring the JSON report back to **Run history** with the exact recipe and Hub revision.

## What you can share

The [catalog](registry) contains nine workflows across ten versions. Five work on a POSIX host. Four require native QNX APIs. Choose a version, change probe order, set sample counts and add p99 limits. Each release is a data-only JSON document. The local registry rejects replacement versions and unrecognized fields, including shell commands.

Contributors share recipes and version-specific reviews through Git. Local changes stay in your checkout until you share the JSON or commit them. Source matching runs in the browser. The local server accepts recipes and reports, never your C/C++ files. Reviews use self-reported handles. Browser bookmarks and local run history are private to the workstation.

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
node hub.mjs match examples/mailbox.c
lab=$(mktemp -d)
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

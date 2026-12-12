# QNX Hub

**Turn the QNX calls in a C or C++ project into a repeatable check of the operating system it will run on.** Select source files locally, review matched calls, choose a workflow or compose one, then install a self-contained GitHub Actions bundle.

[Try the codelab](docs/codelab.md) · [Inspect recorded runs](docs/evidence/README.md) · [Prepare a QNX runner](docs/runner.md) · [See real source matches](docs/field-check.md) · [Share a recipe](CONTRIBUTING.md)

## Genome Lab

[Launch the lab locally](http://127.0.0.1:4173/#genome) · [Read the codelab](genome/README.md) · [Inspect the relay](genome/relay.c)

Can 384 packets hide 16 missing regions? Replay synthetic coverage summaries against a real C receiver, examine a chromosome map and export the experiment as a GitHub Action. **Match relay.c** connects the lab to the workflow builder. Each product works on a laptop. QNX message passing needs a prepared QNX 8 guest or board.

## Try it in a minute

Use macOS or Linux with Node.js 22.14+, Bash and a C11 compiler named `cc`. The app uses only built-in Node modules.

```sh
git clone --single-branch --branch genomics-life-sciences https://github.com/alejandro-publius/qnx-physical-ai.git qnx-hub
cd qnx-hub
node hub.mjs serve
```

Open [127.0.0.1:4173](http://127.0.0.1:4173/). To change ports, pass a number after `serve`.

1. Select **Match my code → Try mailbox.c**. Inspect the five source matches. A pulse carries an update. A synchronous message asks for the current value. Choose **Build from code** to create an editable two-probe workflow.
2. Select **Install**, switch between x86_64 and aarch64le, and inspect the digest and generated YAML. Download a ZIP or choose a clean project folder in a compatible browser. Review all seven files before committing them together.
3. In **Codelab**, run the POSIX baseline twice. Compare the runs. Try the deliberately tight **1 ns** pipe limit. A correct transfer can fail its latency budget, and a failed run still produces a report.
4. Follow the [native runner guide](docs/runner.md) to take measurements on QNX 8.0. Bring the JSON report back to **Runs** with the exact recipe and Hub revision.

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

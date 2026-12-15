# QNX Hub developer guide

[Browse by industry](docs/industries.md) · [Return a tested repair](docs/repair-codelab.md) · [Test the next revision](docs/keep-the-test.md) · [Share a workflow](docs/share-a-workflow.md) · [Architecture](docs/architecture.md)

Use Marketplace to find a workflow, run it on your host or a QNX target, and share a proposed change with its test report. QNX Hub keeps releases and reviews in your Git checkout. You decide which files to share.

## Start QNX Hub

For the interactive offline app, extract the ZIP and open [QNX-Hub-Guided-Tour.html](QNX-Hub-Guided-Tour.html) in a current browser. Choose **Exit tour** to explore. Offline decisions stay in the open tab. Download a repair or listing to keep it across reloads.

For a persistent local checkout use macOS or Linux with Node.js 22.14 or later. The app uses only built-in Node.js modules. Install Git, Bash and a C11 compiler named `cc` to build and run fresh host tests.

```sh
# Run from the extracted folder containing hub.mjs
node hub.mjs serve
```

Open [QNX Hub](http://127.0.0.1:4173/). To change ports, pass a number after `serve`.

Press **⌘K** on macOS or **Ctrl+K** on Linux to search QNX Hub. In [Marketplace](http://127.0.0.1:4173/#registry), press **/** to search projects. Try `clock-check@1.0.0` and switch versions to see which release has recorded guest results. Select **Save** to find the workflow again under **Saved**.

## Test a pulse patch

Choose **Test a pulse patch** on the home page. Select **Test past R553**, then **View log**. Check why the receiver treated R41 as R1065. The [pulse codelab](docs/pulse-codelab.md) shows how to fix the test and export a review. To check your own C code, choose **Test your C guard** and open the output from the downloaded test. Hub reads the result locally.

In Marketplace, search for `R1065` to find the two guest runs. Search for `VActTechnologies` to inspect the external callers, or `libxml2` to compare a library release with the [focused retests](tools/port-review/retest/README.md).

## Find a library

Select **Explore libraries**. Choose files to find SQLite, zlib, libpng or libcurl references without uploading the code. Use **Try OpenCV** to see a recorded example from an upstream file. Each library page links to the upstream project, its license and the QNX package listings. The C tests check application behavior. The included runs cover macOS. [Reproduce a scan or check a target result](docs/open-source-libraries.md)

## Run a workflow on your host

1. In Marketplace, open [POSIX baseline](http://127.0.0.1:4173/#workflow/posix-baseline) and select **Run on host**. Each of the four probes collects 500 samples.
2. Select **Re-run workflow**. Use **Compare with** to see how the p99 timings changed. To see both reports later, open **Workflow runs** in **Workspace**.
3. Open [Codelab](http://127.0.0.1:4173/#codelab) and select **Try 1 ns limit**. The pipe can transfer the right value and still exceed its timing limit. Compare the reported p99 with the limit.

## Propose changes

1. Open the latest release of **POSIX baseline** and select **Fork**.
2. In **Workflow builder**, change **Samples per probe** from 500 to 1,000. Select **Propose changes**.
3. Enter your **Contributor name** and **Change summary**. Select **Run on host** to test the proposed version.
4. Review the results. Select **Download proposal** and send the JSON file to a maintainer.

To test on QNX, open **Propose changes**. If the workflow also runs on a host, expand **Use a report from another run**. Select **Install workflow** and run that version on your target. Reopen **Propose changes** and select **Attach report**. The report must match the proposed version, target, and bundle.

### Review changes

Select [Changes](http://127.0.0.1:4173/#changes). On the **Proposed changes** page, select **Open proposal** to load a JSON file, or **Review changes** for a proposal already in your checkout.

Compare the versions and check the report. **Accept changes locally** saves the new release and review in your checkout. For a host report, QNX Hub first reruns the checks and requires them to pass. For a QNX report, it relies on the contributor’s results. It can’t verify the runner’s identity or repeat the QNX run during acceptance. If the proposal is out of date, fork the latest release and test the changes again.

## Find matching workflows

1. In **Workspace**, select **Find matching workflows**, then **Try mailbox.c**. Scroll down to the five calls under **Detected APIs**. A pulse carries an update. A synchronous message requests the current value.
2. Under **Ten runs of these probes**, select the longest message bar. On the second guest, run 4 had a p99 of 192.436 µs. Try a limit of `192.435` and then `192.436`. Equality counts. These [recordings](tools/probe-matrix/README.md) time Hub’s probes. The app only reads your source as text.
3. **Save comparison** exports the timings and limit without the source or filenames. Open **Find matching workflows** again and choose **Open a saved comparison** to check the file against the two recordings.
4. **Use limit in workflow** carries one limit into the builder in nanoseconds. **Create workflow** starts with neither probe limited. Set a budget for your own target. Use **Export workflow** to save the workflow file for later.
5. Select **Install workflow** and switch **Target** between `x86_64` and `aarch64le`. Review the generated YAML and save the SHA-256 digest for the target you choose.
6. Select **Download ZIP** or, if your browser supports it, **Install to folder**. Review all seven files before you commit them together.
7. Follow the [runner guide](docs/runner.md) to measure the probes on QNX 8. In [Workflow runs](http://127.0.0.1:4173/#runs), select **Import report** and choose both the report and the workflow file. Use the same QNX Hub revision that generated the bundle.

## Compare two QNX runs

Open **Changes → Compare QNX runs** for Clock check v1.1.0. Each boot recorded 200 clock measurements on QNX 8 x86_64 in QEMU. Both recorded a 99th percentile (p99) of 251 ns. The shipped limit is 1 ms. Expand the release diff to see what changed since v1.0.0, which has no QEMU report.

1. Choose **250 ns**. Neither boot meets that trial limit.
2. Choose **251 ns**. Both meet the limit because equality counts.
3. Select **Fork with this limit**. The builder carries your limit into a new draft. It has no test results until you run it. A proposed change to v1.1.0 uses v1.1.1.

All nine workflows in the current catalog have two matching recordings. For a second example, open **Marketplace → POSIX baseline → Compare QNX runs**, select **Mutex** and try 294 ns. One of two boots meets that limit. Use 334 ns to cover both.

**Repeat in a checkout.** Run each command separately in the project folder with Node.js 22.14 or later.

```sh
node hub.mjs replay-limit clock-check@1.1.0 clock 250
node hub.mjs replay-limit clock-check@1.1.0 clock 251
node hub.mjs replay-limit posix-baseline@1.0.0 mutex 294
```

| Trial | Boots within the trial limit | Exit |
| --- | ---: | ---: |
| Clock read at 250 ns | 0/2 | 1 |
| Clock read at 251 ns | 2/2 | 0 |
| Mutex at 294 ns | 1/2 | 1 |

Exit 2 means the inputs are invalid or the recordings cannot be verified. The JSON output includes the bundle digest and both capture hashes. Hub compares the saved reports with the release and the serial logs. This preview checks one timing limit. It leaves the original verdicts and private history unchanged. Emulation timings do not establish a production deadline or predict a hardware result.

## Share a change

Follow [Share a tested workflow](docs/share-a-workflow.md) to change the POSIX baseline and review the result. To exercise the handoff from the command line, run `node scripts/community-roundtrip.mjs`. It creates three temporary checkouts, tests a contribution on the host, verifies the original version, and rejects an outdated proposal. It leaves your registry unchanged.

## What you can share

The [workflow catalog](registry) includes nine workflows across ten versions. Five workflows run on a POSIX host. Four require QNX APIs. Each version is a JSON file that selects probes, their order, the sample count, and optional p99 limits. QNX Hub rejects duplicate versions and unknown fields, including shell commands.

- **Publish locally** adds a version to your checkout. To share it, export the workflow or open a pull request with the target and test results. QNX Hub never pushes changes automatically.
- **Import workflow** opens a workflow file in the builder for review. **Workflow file** downloads the JSON for a particular release.
- **Save locally** adds a review to the selected version in your checkout. Use **Export review** to share it. QNX Hub doesn’t verify reviewer names or provide public accounts.

Source matching runs in your browser. The local server receives workflows and reports. Your C and C++ files stay in the tab. Saved workflows and private run history stay on your workstation.

Only two of [five public code samples](docs/field-check.md) matched a catalog workflow exactly. The builder can combine all the suggested probes, including mutexes and pulses. Check the suggestions against your build and deployment.

[Try the codelab](docs/codelab.md) · [Inspect recorded runs](docs/evidence/README.md) · [Prepare a QNX runner](docs/runner.md) · [Contribute a workflow](CONTRIBUTING.md)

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

The bundle includes a GitHub Actions workflow you can start manually, the versioned workflow file, a SHA-256 manifest, a standalone Node.js runner, a report validator, and the C and shell runtime. It pins external actions by commit. QNX probes require a self-hosted Linux runner with QNX SDP 8 and a running QEMU guest or board. You provide the images, credentials, and license files.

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

Pass the digest you saved separately as the last argument to `--verify`. QNX Hub uses the workflow file to recalculate the bundle digest and check the timing limits. It can’t verify who ran the probes or authenticate the remote system. A timing failure returns exit code 1. A setup or verification error returns 2. Review your license and project policy before sharing timing data.

## Replay a failure

**Replay a missing reply.** Choose **Job queue** in the view menu of [the offline reviewer](QNX-Hub-Review.html#queue) or start QNX Hub with `npm start` and open **I²C job queue** in Marketplace. Compare retries, inspect the two guest recordings and hand a regression test to another checkout. Follow the [queue codelab](twins/bench/i2c/queue/README.md) to test your own C header.

**Explore the [QNX 8 trace](http://127.0.0.1:4173/trace.html).** Start the local server with `npm start`, or open `trace/QNX-Hub-Trace.html` directly. Recreate a false alert at step 15, switch the tag policy and check the valid alert at step 19. Open **Show records** for the communication events and **Evidence** for the exhaustive runs. [Read the trace guide](trace/README.md) or run `node trace/tests/qnx.mjs`.

**Replay a delayed pulse.** Start with [Priority replay](http://127.0.0.1:4173/priority.html) after `npm start`. Two urgent pulses pass a delayed one. Choose **Apply fix**, then **Valid alert**. The [reproduction guide](trace/README.md) includes a standalone C runner and the verified results from one- and two-vCPU QNX 8.0.0 guests. The recorded events concern a bounded software test in QEMU. No physical device was exercised.

**Try the pulse debugger.** Run `npm start` in the extracted directory and open [Pulse review](http://127.0.0.1:4173/pulse.html). The alert at step 7 belongs to a previous request that shared the same ID. Keep the order fixed and switch to a generation check. Export the selected step to C and VS Code. [Reproduce the experiment](runtime/pulse/README.md). The demo uses synthetic events. Native QNX execution requires a configured target.

## Release replay

Start QNX Hub with `npm start` and open [Release replay](http://127.0.0.1:4173/release.html). Both station signs finish at platform 14. Find the wrong platform at message 5 and download a standalone C test. [Follow the review](docs/release-review.md) to check another implementation.

The replay labels the two recorded QNX 8 boots, synthetic instrument replays, and captured light readings separately. The [codelab](docs/release-replay.md) runs offline with Node.js and a C compiler. Run `node runtime/replay/check.mjs --sweep` to compare all 255 nonempty subsequences on the host.

## Genome Lab

### Instrument twins

Run `npm start` and open [the 3D viewer](http://127.0.0.1:4173/twins.html). Select **Bedside monitor** and **Next fault**. At 9 seconds the received number matches, but the device still hears from A after switching to B. The inspector shows why a number-only check would miss the error. Compare this with the [lab robot](http://127.0.0.1:4173/twins.html#robot), [sequencer](http://127.0.0.1:4173/twins.html#sequencer) and [imaging scanner](http://127.0.0.1:4173/twins.html#scanner).

Drag to rotate, use **Parts** to inspect each model and select a time in **Event log**. Switch between clean, single and repeated faults with the same data seed. Each replay contains 120 synthetic frames. A missing reading stays blank. A rejected update is withheld. The receiver checks identity and order, so an incorrect value with plausible metadata can escape detection.

Export JSON and open it with **Verify report** to replay every decision locally. The [independent C verifier](twins/README.md) reads the CSV export. A matching report establishes consistency with this model only. All four instruments are illustrations of data delivery with synthetic values, independent of physical devices, biological procedures, patient data and native QNX execution.

The included browser bundle works without a runtime install. WebGL 2 enables the 3D view. Without it the inspector and replay use a static equipment preview. For development, run `npm install --prefix web/twins` followed by `node web/twins/build.cjs` from this project. To also generate a portable, self-contained version use `node web/twins/build.cjs /tmp/Genome-Lab-Twins.html`. Run `node --test tests/twins-*.test.mjs` for the twin checks.

### Synthetic packet delivery

[Launch the lab locally](http://127.0.0.1:4173/#genome) · [Read the codelab](genome/README.md) · [Inspect the relay](genome/relay.c)

Can 384 packets hide 16 missing regions? Replay synthetic coverage summaries against a real C receiver, examine a chromosome map and export the experiment as a GitHub Actions workflow. **Match relay.c** connects the lab to the workflow builder. Each product works on a laptop. QNX message passing needs a prepared QNX 8 guest or board.

## Reproduce the checks

```sh
npm test
npm run check
```

The test suite covers native dispatch with simulated toolchain and transport responses, real portable execution, report and bundle integrity, failed budgets, local publication, reviews, the API and ZIP installation. The catalog check builds 26 bundles for compatible versions and targets. Building a bundle doesn’t run its probes.

The same portable bundle ran on macOS arm64 and Ubuntu x86_64 in GitHub Actions. The [recorded runs](docs/evidence/README.md) include a deliberate timing failure and commands to verify all three reports. Native QNX compilation and execution still need a prepared runner and guest or board.

Independent Developer Tooling & Host Tools project for QNX 8.0. [MIT license](LICENSE). Earlier robotics setup notes are [preserved separately](docs/physical-ai-setup.md).

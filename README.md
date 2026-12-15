# QNX Hub

**See which QNX programs your edit affects and share a fix another engineer can test.**

QNX Hub pairs a local marketplace for QNX 8 projects with a floating map that follows you through VS Code. Pick a project by industry, trace a dependency and compare two versions. In the display example below, one line hides a device failure from the program’s supervisor.

**[Download the source ZIP](https://github.com/alejandro-publius/qnx-physical-ai/archive/refs/heads/main.zip)** · [Two-minute tour](#two-minute-tour) · [Architecture](#architecture) · [Connect VS Code](#run-the-marketplace) · [Verify the results](#verify-the-results) · [Contribute](CONTRIBUTING.md)

[![VS Code at line 66 of the LCD program. The floating map shows the QNX service stopped while both the display and light sensor report success.](docs/floating-map.png)](docs/project-map.md)

*The I²C service has stopped. Why does the program report success? The editor selection is live. The map shows a recorded QNX 8 test on a simulated I²C bus.*

## Two-minute tour

The tour runs offline in a browser without an account, board or SDK. Open [QNX-Hub-Guided-Tour.html](QNX-Hub-Guided-Tour.html) on GitHub, choose **Download raw file** and open the saved file. If you already extracted the source ZIP, open the same file at the top level. Choose **Play** if it starts paused.

To try the failure yourself, choose **Exit tour**, click the **QNX Hub** logo to return home, then choose **Open the floating project map**.

1. Select **Stop service**. The LCD program exits with code `0`. To the supervisor watching that program, shutdown looks normal.
2. Choose **I²C library → All 7 programs**. Follow the LCD row across the three versions. Fixing the shared library still leaves four programs hiding the error.
3. Select **LCD display → After**. The exit changes to `1`. Switch to **Normal close** and it returns to `0`. **Revert** restores the preview and leaves your files untouched.

### Why four programs still reported success

On QNX, a device service can stop while its clients keep running. In this test, the display tries to close its old connection. QNX reports `EBADF`. With both library fixes applied, `smbus_cleanup` returns `-4`. The [original display code](twins/bench/i2c/sources/program2.c#L66-L67) discards that result.

```diff
-    smbus_cleanup(BUS);
+    if (smbus_cleanup(BUS)) return 1;
     return 0;
```

| Version | LCD exit after service loss | Programs reporting the error | Normal exits |
| --- | ---: | ---: | ---: |
| Before · original QNX sample | `0` | 0 of 7 | 7 of 7 |
| Library · both library fixes | `0` | 3 of 7 | 7 of 7 |
| After · four callers repaired too | `1` | **7 of 7** | **7 of 7** |

With both library fixes, the test harness reads `73` from the replacement service [before](twins/bench/i2c/recovery/apps.txt#L471-L472) and [after](twins/bench/i2c/recovery/apps.txt#L499-L500) the LCD edit. A test that checked only the next read would miss the bug.

These runs used **QNX OS 8.0.0 in x86-64 QEMU**, a [QNX resource manager](twins/bench/i2c/selection/bus.c#L26-L65) and a simulated I²C bus.

[Library patch](twins/bench/i2c/recovery/pair.patch) · [Three direct callers](twins/bench/i2c/clients.patch) · [Servo controller wrapper](twins/bench/i2c/wrapper.patch) · [Repeat the QNX test](#build-and-run-on-qnx-8)

### Give the repair to a maintainer

Choose **Review and send the patch**. The workbench starts with both library fixes applied. Choose **Fix the display program → Fix the other 3 programs → Download repair kit**.

In a second browser tab, open the tour and choose **Exit tour**. Click the **QNX Hub** logo, choose **Try a repair → Open repair kit** and select the ZIP. Review the patch and choose **Keep v1 in this tab**.

Choose **Try the next sensor edit → Compare the host result**. All seven programs pass on a laptop. Only six still match their recorded QNX builds. Choose **Check the QNX rerun** to see the separate run that covers the edited sensor.

[Eight-minute repair codelab](docs/repair-codelab.md) · [Review a different patch with the CLI](CONTRIBUTING.md#return-a-sample-repair)

## Architecture

The editor tells Hub **where you are**. The source files and test records determine **which results still apply**.

```mermaid
flowchart TD
    accTitle: How QNX Hub reviews a display repair
    accDescr: VS Code selects a line through a local server. The browser maps source dependencies and matches each build to recorded QNX tests. A maintainer can recheck the repair in a second copy of Hub.
    editor("VS Code companion") --> server["Local Node.js server"]
    source("Sample and patch") --> deps["Build inputs per program"]
    guest("QNX 8 in QEMU") --> results["Recorded tests"]
    server -->|"Active file and line"| map("Floating project map")
    deps -->|"Source hashes"| map
    results -->|"Exit codes and reads"| map
    map -->|"Review all seven programs"| kit("Patch and test results")
    kit --> review("Maintainer rechecks the kit")
    classDef origin fill:#eef4ff,stroke:#7499d6,color:#152f58
    classDef local fill:#f0f4f8,stroke:#8396af,color:#24364d
    classDef focus fill:#1649a5,stroke:#679eff,color:#ffffff,stroke-width:2px
    classDef checked fill:#def7ed,stroke:#16836b,color:#103e36
    class editor,source,guest origin
    class server,deps,results local
    class map focus
    class kit,review checked
```

The [browser](web/project-model.mjs) compares each program’s inputs with the recorded builds. A changed input without a match needs a new run. The [local runner](lib/reproduce.mjs) can compile the display and monitor examples on your computer. With the server running, use **Get source → Fetch and test from GitHub** to verify and compile the pinned files. A host run cannot fill a gap in QNX coverage.

[System design](docs/architecture.md) · [How Hub chooses what to retest](docs/impact-trial.md) · [How a maintainer checks a repair](docs/architecture.md#two-exchange-formats)

## Run the marketplace

For the live editor link and browser-based C builds, start the local server. Run this command from the extracted source folder with **Node.js 22.14 or newer** on macOS or Linux.

```sh
node hub.mjs serve
```

Open the address printed in the terminal. The local marketplace stores accepted repairs in `sample-releases/`. The offline tour keeps them in the tab until reload. Neither sends patches upstream.

### Float the map over VS Code

Use desktop VS Code 1.95 or newer with a local folder. Start from the server address printed above.

1. Choose **Open the floating project map → Save copy**. Extract the sample and open its root folder in a trusted local VS Code window.
2. In Hub, choose **Connect VS Code → Download extension**. In VS Code, use **Extensions → … → Install from VSIX** and open `lcd-1602/c/src/lcd-1602.c`.
3. Run **QNX Hub: Follow Active File** from the command palette. Enter the pairing code from Hub and choose **Pop out project map** in Hub.
4. Edit the LCD file without saving. One program needs a retest. Undo the edit and change `common/rpi_i2c/rpi_i2c.c` instead. All seven depend on it.

[Keep the map on top](docs/project-map.md#use-a-floating-window) in Chrome or Edge with Document Picture-in-Picture. Other browsers can use a regular window.

The [companion](tools/companion/README.md) sends the line number, unsaved flag and SHA-256 fingerprints of the active file’s path and text to `127.0.0.1`. It sends no source text or debugger values. Click **QNX Hub** in the VS Code status bar to stop sharing.

### Explore another project

Browse [all eight industries](docs/industries.md) for projects, issues, pull requests and tutorials. Try `rail open issues` or `robotics PRs` in search.

| Start in Hub | What to inspect |
| --- | --- |
| [Automotive → Map the cockpit files](docs/project-map.md#inspect-an-automotive-cockpit) | Preview the author’s Momentics layout. Nine missing include paths resolve. Follow `common/cpu.h` to four programs. This compares source layouts only. |
| [Medical devices → Unplug a simulated probe](docs/project-map.md#try-another-teams-alarm-code) | Compare two versions of Ebenworks Systems’ Phila monitor. Watch the alarm clear or stay on when the probe disconnects. The host test uses synthetic readings. |
| [ROS 2 graph → Map this project](docs/project-map.md#give-a-teammate-the-same-view) | Select a shared memory call in `ros2graphd.cpp`. Save the map so a teammate with matching files can open the same line. |
| [Workspace → QNX packages](docs/project-map.md#check-package-availability-before-you-build) | Compare 2,417 package names across QNX 8.0.3 and 8.0.5 on Arm64 and x86-64. The index shows availability. Check the version installed on your target separately. |

For your own C or C++ project, use **Open folder** to inspect files locally, then **Open second folder** to compare revisions. Hub follows literal includes and recognizes calls such as `name_open` and `MsgReceivePulse`. Generated headers, macros and compiler flags can change the actual dependencies. [See what the map can infer](docs/project-map.md#other-c-and-c-folders).

## When does an old alert look new?

A QNX pulse is a small notification. In this [two-process test](tools/pulse-guard/target/README.md#how-the-sender-and-observer-coordinate), the receiver keeps a copy of the pulse for request 41. The sender reuses the same slot every other request. How long can the receiver tell the old alert from the current one?

[![The pulse reviewer shows requests 41 and 1065 with the same nine-bit value. The application accepts both alerts.](docs/pulse-review.png)](docs/pulse-codelab.md)

On the home page, choose **Test a pulse patch → Test past R553**. The nine-bit check works at request 553. At request 1065 the slot reaches generation 513. The low nine bits of 513 and 1 are identical. The application accepts the old alert in **all 200 recorded QNX trials**, 100 each on [one vCPU](tools/pulse-guard/evidence/x86_64-1/serial.log#L1049) and [two vCPUs](tools/pulse-guard/evidence/x86_64-2/serial.log#L1049).

Choose **Try reserved tickets**. The sender holds each ticket until the observer replies. The receiver rejects the old alert and keeps the current one in all 200 trials through request 1067. When both tickets for a slot are busy, the sender has to wait.

**Would ten bits last?** Try **Automotive → Catch a stale alert → First miss**. The first error moves to request 2089. This [extended Linux test](tools/pulse-guard/mutations/README.md) caught 11 of 11 planted defects using POSIX pipes. The QNX recordings cover the shorter range.

## Verify the results

Run these commands from the repository root with Node.js and Git. They check saved evidence offline.

```sh
node hub.mjs check
node scripts/repair-roundtrip.mjs
node tools/pulse-guard/check.mjs --target qnx
```

The repair check uses three temporary copies of Hub. It rejects a changed observation, accepts the first repair once and requires a separate QNX result for the sensor revision. The pulse check confirms the recorded nine-bit failure and the passing ticket rule.

To **compile fresh host tests**, add Bash and a C11 compiler named `cc`. Both commands use bundled source. A match includes reproducing the original failure.

```sh
node scripts/reproduce.mjs display
node scripts/reproduce.mjs phila
```

<details>
<summary>More experiments and raw results</summary>

| Experiment | What you can check |
| --- | --- |
| [Three downstream programs](twins/bench/field/protocol.md) | The same error appeared in three VActTechnologies callers. All 18 observations agreed across QNX, macOS and Linux. |
| [Timing probes](tools/probe-matrix/README.md#what-ran-on-qnx) | All 63 nonempty combinations of six probes ran on QNX. Inspect a [guest measurement](tools/probe-matrix/evidence/x86_64-2/serial.log#L624) and try limits of 192.435 and 192.436 µs in **Find tests for your code → Try mailbox.c**. |
| [Library upgrades](tools/port-review/RELEASES.md) | Eight JPEG checksums matched. Six XML runs each reported 500 passes, yet four wrote diagnostics to standard error. |
| [Your own test reports](tools/port-review/README.md#check-your-own-project) | Compare JUnit files by test name to find a regression hidden by an unchanged pass count. |

```sh
node scripts/field-qnx.mjs verify
node tools/probe-matrix/target/verify.mjs
node tools/port-review/retest/check.mjs
```

</details>

### Build and run on QNX 8

We compiled the C tests with **QNX SDP 8.0** using `qcc -Vgcc_ntox86_64` (GCC 12.2.0). The tests ran on **QNX OS 8.0.0 in x86-64 QEMU**. Hub runs on the development computer.

| Fresh run | Target | What to check |
| --- | --- | --- |
| [Build the display test](twins/bench/i2c/checkout/README.md#run-a-new-qnx-comparison) | 2 vCPUs, simulated I²C bus | Compare the LCD exit code with the harness read after the resource manager stops. |
| [Build the pulse test](tools/pulse-guard/target/README.md#make-a-new-recording) | 1 and 2 vCPUs, QEMU 8.2 | Inspect request 1065 in each console log. The nine-bit rule accepts both alerts. The ticket rule keeps only the current one. |

Both guides require an activated SDK. For the display test, first [prepare the two sample folders](twins/bench/i2c/checkout/README.md#try-a-review-in-two-directories). The [experiment notes](EXPERIMENTS.md) identify the inputs for each run. We ran the external examples ourselves. Physical hardware performance and independent adoption remain unverified.

## Contributing and licenses

[Add a project](CONTRIBUTING.md#list-a-project) · [Share a workflow](docs/share-a-workflow.md) · [Review a release](CONTRIBUTING.md#review-a-release) · [Developer guide](HUB-GUIDE.md) · [Build the offline app](tools/tour/README.md)

QNX Hub is available under the [MIT license](LICENSE). The [QNX Raspberry Pi samples](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/tree/4d3db29046f3a732508f976bcb94970326838aba) use Apache-2.0. The display comparison combines I²C changes from [Mohit242-bit’s PR #3](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/3) and [alejandro-publius’s PR #13](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/13) with local caller repairs. [Ebenworks Systems](tools/reproduce/phila/LICENSE) wrote both Phila revisions and the alarm fix.

[Sample credits](twins/bench/i2c/checkout/NOTICE.md) · [Sensor credits](climate/NOTICE.md) · [Source reuse](docs/reuse.md)

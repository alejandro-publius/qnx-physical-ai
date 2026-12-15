# QNX Hub

**See which QNX programs your edit affects and share a fix another engineer can test.**

QNX Hub combines a local marketplace for QNX 8 projects with a floating map that follows you through VS Code. In the display example, a shared library detects a failed connection. [Four of its seven callers still report success](#why-four-programs-still-reported-success). Follow the error to the line that hides it.

**[Get the two-minute demo and source](https://github.com/alejandro-publius/qnx-physical-ai/archive/refs/heads/main.zip)** · [Architecture](#architecture) · [VS Code setup](#run-the-marketplace) · [QNX evidence](#verify-the-results) · [QNX builds](#build-and-run-on-qnx-8) · [Codelab](docs/repair-codelab.md)

Extract the ZIP and open **QNX-Hub-Guided-Tour.html** in your browser. No board, SDK or account required.

[![The floating project map beside VS Code. At line 66 the LCD program discards the cleanup result. The I²C service has stopped, but the display and light sensor still exit successfully.](docs/floating-map.png)](docs/project-map.md)

*The map follows the editor live. Device behavior comes from a recorded QNX OS 8.0.0 run in x86-64 QEMU with a simulated I²C bus.*

## Two-minute tour

You’re adapting a display for a factory panel. Its device service stops, a replacement comes up and a test can read from it. **Did the display tell its supervisor that the old connection failed to close?**

The tour runs offline. Choose **Play** if it starts paused. Use **Pause** and **Next** to inspect a step. To download just [the tour file](QNX-Hub-Guided-Tour.html), choose **Download raw file** on GitHub and open the saved copy.

| Steps | What to watch | Check it yourself |
| --- | --- | --- |
| 1–5 | Switch from the LCD to the shared I²C library. One file affects seven programs. | [Follow the files in VS Code](docs/project-map.md#use-a-floating-window) |
| 6–9 | Trace the failure from the industry directory to the original sample and two proposed library fixes. | [Inspect the library changes](twins/bench/i2c/recovery/pair.patch) |
| 10–12 | The LCD exits successfully even when cleanup fails. One line changes the exit code. | [Read lines 66–67](twins/bench/i2c/sources/program2.c#L66-L67) |
| 13–15 | Six programs pass with each patch. One patch fixes the light sensor but loses the LCD repair. Keep both fixes and all seven pass. | [Compare the two patches](docs/repair-codelab.md#3-fix-one-line-then-look-for-a-regression) |
| 16–18 | A sensor edit passes on a Mac. Only six builds still match the QNX recording. | [Verify the new sensor run](docs/combined-evidence.md) |

## Why four programs still reported success

QNX lets a device service run in its own process. The [test harness](twins/bench/i2c/recovery/application.c#L25-L31) stops that process just before the client closes its connection. QNX reports `EBADF`, meaning the handle is invalid. With both library fixes, `smbus_cleanup` returns `-4`. The LCD program throws that result away.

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

The [QNX resource manager](twins/bench/i2c/selection/bus.c#L26-L65) handles device commands through `devctl`. The [original service returns `42` and its replacement returns `73`](twins/bench/i2c/recovery/stage.mjs#L22-L36). Once the library is fixed, the [test harness](twins/bench/i2c/recovery/application.c#L68-L84) reads `73` [before](twins/bench/i2c/recovery/apps.txt#L471-L472) and [after](twins/bench/i2c/recovery/apps.txt#L499-L500) the LCD edit. Checking the next read alone would miss the bug.

[Library patch](twins/bench/i2c/recovery/pair.patch) · [Three direct callers](twins/bench/i2c/clients.patch) · [Servo controller wrapper](twins/bench/i2c/wrapper.patch) · [Repeat the QNX test](#build-and-run-on-qnx-8)

### Try the repair yourself

At step 18, choose **Exit tour → Download repair kit**. This version includes the sensor edit and its QNX result. To start with just the caller fixes, follow the manual steps below.

<details>
<summary>Build the caller repair by hand</summary>

Exit the tour and click the **QNX Hub** logo to return home.

1. Choose **Open the floating project map → Stop service → I²C library → All 7 programs**. Read across the LCD row.
2. Select **LCD display → After**. The exit changes to `1`. Switch to **Normal close** and it returns to `0`. **Revert** restores the preview without touching your files.
3. Choose **Review and send the patch**. Both library fixes are already applied. Choose **Fix the display program → Fix the other 3 programs → Download repair kit**.

</details>

**Review the kit as a maintainer.** Open a second copy of the tour, exit and click the **QNX Hub** logo. Choose **Try a repair → Open repair kit** and select the ZIP. Expand **Read the complete patch** before choosing **Keep v1 in this tab**.

[Eight-minute repair codelab](docs/repair-codelab.md) · [Review your own patch](CONTRIBUTING.md#return-a-sample-repair)

## Architecture

VS Code supplies the active line. Source files identify the affected programs. Test records show what happened to each build.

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

The [browser](web/project-model.mjs) matches each program’s source hashes to recorded builds. A [local C build](lib/reproduce.mjs) can reproduce a failure. Only a matching QNX run can establish that a revision passed on QNX.

[System design](docs/architecture.md) · [How Hub chooses what to retest](docs/impact-trial.md) · [How a maintainer checks a repair](docs/architecture.md#two-exchange-formats)

## Run the marketplace

Use **Node.js 22.14+** on macOS or Linux. From the extracted source folder, start the local server for the live editor connection and C builds.

```sh
node hub.mjs serve
```

Open the address printed in the terminal. In the floating map, **Get source → Fetch and test from GitHub** checks the pinned files before compiling the display or monitor example. These builds need Git, Bash and a C11 compiler named `cc`.

The server stores accepted repairs in `sample-releases/`. The offline tour keeps them in the tab until reload. Neither sends patches upstream.

### Float the map over VS Code

Use desktop VS Code 1.95 or newer with a local folder.

1. Choose **Open the floating project map → Save copy**. Extract the sample and open its root folder in a trusted local VS Code window.
2. In Hub, choose **Connect VS Code → Download extension**. In VS Code, use **Extensions → … → Install from VSIX** and open `lcd-1602/c/src/lcd-1602.c`.
3. Run **QNX Hub: Follow Active File** from the command palette. Enter the pairing code from Hub and choose **Pop out project map** in Hub.
4. Edit the LCD file without saving. One program needs a retest. Undo the edit and change `common/rpi_i2c/rpi_i2c.c` instead. All seven depend on it.

[Keep the map on top](docs/project-map.md#use-a-floating-window) in Chrome or Edge with Document Picture-in-Picture. Other browsers can use a regular window.

The [companion](tools/companion/README.md) sends the line number, unsaved flag and SHA-256 fingerprints of the active file’s path and text to `127.0.0.1`. It sends no source text or debugger values. Click **QNX Hub** in the VS Code status bar to stop sharing.

## Explore another project

Browse [all eight industries](docs/industries.md) for projects, issues, pull requests and tutorials. Try `rail open issues` or `robotics PRs` in search.

| Start in Hub | What to inspect |
| --- | --- |
| [Automotive → Map the cockpit files](docs/project-map.md#inspect-an-automotive-cockpit) | Preview the author’s Momentics layout. Nine missing include paths resolve. Follow `common/cpu.h` to four programs. This compares source layouts only. |
| [Medical devices → Unplug a simulated probe](docs/project-map.md#try-another-teams-alarm-code) | Compare two versions of Ebenworks Systems’ Phila monitor. Watch the alarm clear or stay on when the probe disconnects. The host test uses synthetic readings. |
| [ROS 2 graph → Map this project](docs/project-map.md#give-a-teammate-the-same-view) | Select a shared memory call in `ros2graphd.cpp`. Save the map so a teammate with matching files can open the same line. |
| [Workspace → QNX packages](docs/project-map.md#check-package-availability-before-you-build) | Compare 2,417 package names across QNX 8.0.3 and 8.0.5 on Arm64 and x86-64. The index shows availability. Check the version installed on your target separately. |

For your own C or C++ project, use **Open folder** to inspect files locally, then **Open second folder** to compare revisions. Hub follows literal includes and recognizes calls such as `name_open` and `MsgReceivePulse`. Generated headers, macros and compiler flags can change the actual dependencies. [See what the map can infer](docs/project-map.md#other-c-and-c-folders).

## When does an old alert look new?

A change to the way our QNX test application identifies alerts passed every original test. When we kept the test running past request 553, the application accepted an old alert at request 1065 in all 200 trials.

<details>
<summary>Inspect the pulse, the two QNX console logs and the fix</summary>

A QNX pulse is a small notification. In this [two-process test](tools/pulse-guard/target/README.md#how-the-sender-and-observer-coordinate), the receiver keeps a copy of the pulse for request 41. The sender reuses that slot every other request. The [C implementation](trace/examples/fifo/src/bridge.c#L78-L91) uses `MsgSendPulse` and `MsgReceivePulse` for events, and `MsgSend` and `MsgReply` for acknowledgments.

[![The pulse reviewer shows requests 41 and 1065 with the same nine-bit value. The application accepts both alerts.](docs/pulse-review.png)](docs/pulse-codelab.md)

On the home page, choose **Test a pulse patch → Test past R553**. The nine-bit check works at request 553. At request 1065 the slot reaches generation 513. The low nine bits of 513 and 1 are identical. We ran 100 trials each on [one vCPU](tools/pulse-guard/evidence/x86_64-1/serial.log#L1049) and [two vCPUs](tools/pulse-guard/evidence/x86_64-2/serial.log#L1049).

Choose **Try reserved tickets**. The sender holds each ticket until the observer replies. The receiver rejects the old alert and keeps the current one in all 200 trials through request 1067. When both tickets for a slot are busy, the sender has to wait.

**Would ten bits last?** Try **Automotive → Catch a stale alert → First miss**. The first error moves to request 2089. This [extended Linux test](tools/pulse-guard/mutations/README.md) caught 11 of 11 planted defects using POSIX pipes. The QNX recordings cover the shorter range.

</details>

## Verify the results

From the repository root on macOS or Linux, use Node.js 22.14+ and Git. These commands check saved evidence offline without a QNX SDK.

```sh
node scripts/verify-combined.mjs
node scripts/repair-roundtrip.mjs
node tools/pulse-guard/check.mjs --target qnx
```

| Check | Expected result |
| --- | --- |
| [Display and sensor](docs/combined-evidence.md) | Seven programs pass both conditions. All 14 host and guest observations agree. Four LCD controls match. |
| [Repair exchange](scripts/repair-roundtrip.mjs) | Three temporary copies reject a changed observation, check the release order and require a QNX result for the sensor edit. |
| [Pulse delivery](tools/pulse-guard/target/README.md) | A nine-bit counter accepts an old alert at request 1065 in all 200 trials. The reserved-ticket rule rejects it every time. |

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

## Build and run on QNX 8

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

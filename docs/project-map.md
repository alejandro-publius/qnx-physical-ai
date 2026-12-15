# Follow a QNX project beside VS Code

You open a display program you didn’t write. What happens when the service behind it stops? Which other programs use the same library? The **project map** connects the files, the failure and the test you can give to the next engineer.

## Try the display

Open [the guided tour](../QNX-Hub-Guided-Tour.html) from an extracted copy of this repository. Choose **Exit tour**, click the **QNX Hub** logo to return home and choose **Open the floating project map**. With a local server running, you can [open the display directly](http://127.0.0.1:4173/#reproduce/display).

1. Choose **Normal close**. The LCD program and light sensor both exit 0. Choose **Stop service**. The original programs *still* exit 0. A supervisor reading that exit code sees success.
2. Select **I²C library → All 7 programs**. Look at the LCD row. **Before** shows exit 0. With both changes in **Library** the display still exits 0. Under **After** it exits 1. The light sensor, temperature sensor and servo controller have the same problem.
3. Select the **LCD display** row. Choose **After**. The library now returns −4. Line 66 checks the result and reports failure to the supervisor with exit 1.
4. Leave **After** selected and choose **Normal close** again. All seven programs still succeed. **Revert** returns to the version you opened. It never writes to your checkout.
5. Choose **Review and send the patch** to [separate the two library changes from the caller fixes](repair-codelab.md). A second engineer can import a repair, check what it covers and decide whether to keep a local version.

**Before** here is [QNX’s unmodified sample](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/tree/4d3db29046f3a732508f976bcb94970326838aba). **After** includes the I²C changes in [Mohit242-bit’s PR #3](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/3) and [alejandro-publius’s PR #13](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/13) plus checks in four programs. This is a local proposal. The repair workbench starts partway through, with the two library changes already selected. There, the library reports −4 and the test can read 73 from the replacement, but the LCD program still exits 0.

Each of the seven programs ran separately on QNX OS 8.0.0 in x86-64 QEMU. The guest runs a real QNX resource manager with a simulated I²C bus. The test harness performs the next read. There is no physical board result. See [the comparison and QNX rerun guide](../twins/bench/i2c/checkout/README.md) and [source credits](../twins/bench/i2c/checkout/NOTICE.md).

## Use a floating window

Start the local app from the source folder with Node.js 22.14 or newer on macOS or Linux. The offline tour can display the map without a server. The VS Code link and the compile buttons require the server.

~~~sh
node hub.mjs serve
~~~

1. Open the printed address. Choose **Open the floating project map → Save copy**. Extract the ZIP and open its root folder in a trusted local window of desktop VS Code 1.95 or newer. You can also use the complete upstream checkout at the revision above.
2. Choose **Connect VS Code → Download extension**. In VS Code, use **Extensions → … → Install from VSIX**. Choose the downloaded file. Open `lcd-1602/c/src/lcd-1602.c` in that folder.
3. In the command palette run **QNX Hub: Follow Active File**. Paste the temporary code from Hub. Choose **Pop out project map** in the map’s top bar. Chrome and Edge with Document Picture-in-Picture can keep it above the editor. Other browsers may open a regular window. You can also drag the panel inside Hub or use the arrow keys on its title bar. Escape docks it.
4. Switch from the LCD file at line 66 to `light-sensor-bh-1750/c/src/light-sensor-bh-1750.c` at line 93. Open `common/rpi_i2c/rpi_i2c.c` at line 291. The highlight follows the editor. Change a line without saving. All seven programs use this file, so the map flags all seven for a retest. Undo the edit in VS Code. Edit the LCD instead and only that program needs a retest. This check covers the active file. Reopen the folder in Hub to inspect all saved changes.
5. Turn off **Follow editor** to keep a component selected. Click the **QNX Hub** status bar item in VS Code to stop sharing. Use **Disconnect VS Code** in Hub to revoke the code.

The [extension](../tools/companion/README.md) sends SHA-256 fingerprints of the active relative path and text, a line number and the unsaved flag to the loopback server. A fingerprint can identify known text. It never sends file contents or debugger values. A debugger step is visible when VS Code moves the selection. The map follows a file, while the selected test supplies the recorded device state. A matching active file alone cannot establish what binary is on your board.

## Open someone else’s project

For a supported sample, **Get source → Fetch and test from GitHub** downloads only the pinned test inputs. Hub checks every byte before compiling the C test in a temporary directory. **Run both versions** uses the bundled sources. Host tests need a C compiler. The command line offers the same two paths and can also check a local source folder.

~~~sh
node scripts/reproduce.mjs display
node scripts/reproduce.mjs display --fetch
node scripts/reproduce.mjs phila --fetch
node scripts/reproduce.mjs phila --folder tools/reproduce/phila/before
~~~

A match means both versions reproduced the expected observations, including the earlier failure. View the raw rows under **Run details**. Save a host report and check it in an offline copy using **Reproduce locally → Check host report**. Imported observations have no verified origin. They cannot replace a guest result.

**Open folder** reads C and C++ files locally. For a known comparison Hub checks the exact set of inputs used for that test. Other files in the folder have no test coverage from that match. For a different project, choose up to 100 UTF-8 files, each up to 1 MiB and up to 4 MiB combined. **Open second folder** compares two snapshots. **Find tests** suggests probes for messaging, pulses, clocks, shared memory, pipes and locks. **Compare JUnit reports** works with your own recorded runs. Hub never runs a selected project’s build scripts.

**Save copy** exports the selected input files and their license. **Share test** includes both versions and the test driver. Extract it and read `START-HERE.md`. No editor state, pairing code or additional source from your folder is included. Hub does not post anything upstream.

## Give a teammate the same view

1. In the [ROS 2 listing](http://127.0.0.1:4173/#reference/ros-graph), choose **Map this project → Fetch and map from GitHub**. The server checks two source files against a fixed commit. The 25 GitHub listings offer pinned project ZIP links. For 18 of them, the map can also fetch specific [reviewed files](../tools/probe-matrix/sources.json) on request.
2. Choose an operation in `ros2graphd.cpp`. Hub shows the corresponding line. **Find tests** suggests checks for the clock, shared memory and messaging. Those probes exercise the operations. They cannot establish that a complete ROS 2 system works.
3. Choose **Save map → Download map JSON**. Inspect it before sharing. It includes relative filenames, content hashes and the selected location. The source, test outputs and pairing code stay on your computer. A filename or a hash can still identify a project.
4. In a new Hub window, open the display, then choose **Get source → Open shared map**. Choose the JSON. Hub offers to fetch matching public files when it recognizes every path and hash from a single pinned project. Alternatively, choose your own folder. Only an exact file set opens the marked line. Extra files, missing paths and changed contents appear separately.

For a private project, begin with **Open folder** on either map. Select a header, follow an **Included by** link and share that source location. Use **Open second folder** to see which files changed and which others include a changed header, directly or indirectly. The source map reads literal includes. It checks paths relative to the current file for quoted includes and then looks for a unique matching path suffix. Ambiguous names are skipped. Compiler flags, generated headers and conditional builds can produce a different dependency graph.

## Inspect an automotive cockpit

1. Choose **Automotive → Map the cockpit files**. On the local server, choose **Fetch and map from GitHub**. In the offline app, select the extracted [source ZIP](https://github.com/mrayan08/qnx-sdv-cockpit/archive/2849b809bddf5ba4fb9ca124847cf30c7cb10ea4.zip) with **Open folder**. Hub reads nine C and header files. The project belongs to [mrayan08](https://github.com/mrayan08/qnx-sdv-cockpit/tree/2849b809bddf5ba4fb9ca124847cf30c7cb10ea4). Hub stores [filenames and hashes](../web/cockpit.json).
2. **Before** shows the layout of the published files. Four programs refer to headers under `../common/`. Those files sit at the top level. The map shows nine unresolved paths. A possible match by filename is a lead to investigate.
3. **After** previews the [author’s Momentics instructions](https://github.com/mrayan08/qnx-sdv-cockpit/blob/2849b809bddf5ba4fb9ca124847cf30c7cb10ea4/README.md#folder-structure) in memory. All nine include references now resolve locally. Choose `common/cpu.h` and follow any of its four incoming links to the exact include line. In `brake/brake.c` select `MsgReceivePulse` to open line 236. **Revert** keeps that line selected in the original layout.
4. Save a map and open it in a second copy. The location is restored after all nine paths and fingerprints match. Use the actual checkout layout when pairing VS Code. Editing a shared header flags possible dependents from the saved source. Reopen the folder to analyze newly saved text.

The preview only reorganizes these nine files. It does not unpack nested archives, turn text attachments into code, supply missing files, run the build or confirm CPU affinity, latency or correct vehicle behavior. Changing a file disables the preset. Hub still inspects the source you selected.

### Other C and C++ folders

Hub reports literal names in `name_attach` and `name_open`, `resmgr_attach` and `open` for `/dev/` paths, `shm_open` and `mq_open`. Each name stays within its own namespace. Select a peer to inspect its call. A shared name alone cannot prove the two files participate in one running system. Constructed names, macro arguments and indirect calls may be absent. The inventory also shows recognized timer, scheduling, event and Screen calls. These observations do not grant test results.

For a separate two-process test of stale notifications, choose **Automotive → Catch a stale alert**. The [mutation exercise](../tools/pulse-guard/mutations/README.md) uses Hub’s own C program and records its target separately.

## Try another team’s alarm code

Choose [Bedside monitor](http://127.0.0.1:4173/#reproduce/phila) or **Medical devices → Unplug a simulated probe**. [Ebenworks Systems](https://github.com/ebenworks-systems/phila-bedside-monitor-qnx) wrote both versions of Phila and the fix. Hub contributes the [independent test](../tools/reproduce/probe.c), version comparison, visualization and reproducible kit.

| Simulated time | Input | [Before](https://github.com/ebenworks-systems/phila-bedside-monitor-qnx/tree/2eafc2f23e2f0e2192278339a65a0202062ab2f3) | [After](https://github.com/ebenworks-systems/phila-bedside-monitor-qnx/tree/23d859ba1bd502793a8fe5fcf3226c6d48907bd3) |
|---|---|---|---|
| 0 s | Oxygen at 97% | Alarm off | Alarm off |
| 1 s | Oxygen at 89% | Alarm on | Alarm on |
| 2 s | Probe disconnected | Sensor warning and alarm cleared | Sensor warning and alarm held |
| 5 s | Normal reading returns | Alarm off | Alarm off |

Choose **Probe goes silent** to compare 3,999 ms and 4,000 ms from the start. The last reading was at 1,000 ms. After three missed periods the same difference appears. Checking only the beginning and end would miss the bug.

This exercises six portable C inputs per revision with synthetic readings on a Linux host. It makes no claim about QNX timing, a physical monitor, medical accuracy or suitability for clinical use. [MIT license](../tools/reproduce/phila/LICENSE) · [Input hashes and results](../tools/reproduce/record.json)

## Check package availability before you build

**Workspace → QNX packages** searches the [QNX repository](https://repo.oss.qnx.com/) snapshot dated December 15, 2026. The eight core and extra indexes cover QNX 8.0.3 and 8.0.5 on x86-64 and Arm64. The 6,947 listings contain 2,417 distinct package names. Search `libpng`, switch CPU and compare revisions. **Save comparison** exports the four index URLs, checksums and space for your actual results.

Version, origin and license fields come from the index. A recipe link uses a clean Git revision from the package metadata and the expected [aports](https://github.com/qnx-ports/aports) path. Missing or modified revisions receive no pinned link. A listing says nothing about the library actually loaded on your target. Check the upstream license before redistributing a project. The SDK, target images and package binaries are not included.

~~~sh
node scripts/package-index.mjs --check --fetch
~~~

This compares the current public index archives with the snapshot, including their SHA-256 hashes. The repository changes over time. Review new versions before regenerating with `node scripts/package-index.mjs --write --fetch YYYY-MM-DD`. The offline build reads the checked-in metadata and makes no network request.

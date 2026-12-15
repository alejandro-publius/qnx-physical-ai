# SHT31 replay · from a discarded reading to a visible exit

The upstream Raspberry Pi temperature sample prints sensor data without checking its two checksums. Mohit242-bit's PR #4 corrects that. A supervisor can still see a successful exit after the test feeds the sample a continuous stream of unusable data and ends the loop normally. The original example is intended to run until interrupted. Here we test a stricter requirement for an unattended program.

Hub proposes a configurable limit of three failed measurement attempts in a row. A valid reading resets the count. A failed command, read or checksum counts once. At the limit the program stops measuring, calls cleanup once and returns 1. This is an attempt count. There is no elapsed-time guarantee or timeout for a blocked I²C call. A real supervisor must handle restarts and backoff separately.

## Private review

### Browser review

Open **Start-Here.html** locally in a browser with JavaScript and WebAssembly. This file works on its own. The selected input is inside the file, so treat it as private. Pick the first three faults. The second test replaces the third fault with a good reading. Readings four and five repeat the first two faults, then reading six is good. A correct repair stops on the third fault and continues through reading six in the recovery case.

Choose **Save comparison**. Return only **comparison.json** through a private channel. The file includes the original request, your fault choices, both sets of measurements, the serial recording digest and an optional assessment. It contains no device, account or location information. The page checks the selected cases in WebAssembly against the recorded QNX measurements and an independent reference. This does not start a guest.

The sender opens **QNX-Review-Desk.html** and uses **Open result**. In a regular Hub session, open the original **request.json** first. Compare the two outcomes and choose **Keep both tests**. In the extracted folder, run the commands below. The first two should pass. The third should detect the earlier sample's silent failure.

~~~sh
node review.mjs test comparison.json
node review.mjs test comparison.json bounded.c
node review.mjs test comparison.json pr4.c
~~~

The test applies the patch to a clean copy, compiles all three C samples and checks both outcomes byte for byte. A trusted compatible source file is optional. Exit 0 indicates a match, exit 1 indicates a different candidate result, and exit 2 indicates invalid evidence or a setup error. The reviewer’s opinion is advisory. The file does not establish identity or approval.

### Full C review

If the folder contains request.json, it includes the selected sensor readings and the observations to reproduce. Review the source and change.patch before running it. Use a fresh extraction on macOS or Linux with Git, Node 22.14+ and a C11 compiler named cc. No package install, credentials, network or hardware are required.

1. In the extracted folder, run `node review.mjs`. It first runs the original sample and the checksum-only revision. It then applies change.patch to a clean temporary copy of the original and compiles that result. The three clients each run the selected case and the full 29,753-case suite.
2. Check the printed readings, exit codes and cleanup counts. For the default three damaged readings, the original prints three, PR #4 discards three and exits 0 at the normal stop, and the repair discards three, cleans up once and exits 1. Other selections will produce different results. If a step fails, retain the error and report it privately.
3. Keep the kit private. The script writes return.json without sending it anywhere. If requested, return only that file and your observations privately. It includes the case, architecture, OS family and result digests. It omits your name and local paths.

The sender can open request.json in the sensor viewer, then return.json, or run `node review.mjs verify /path/to/return.json` in their original extracted folder. The checker rejects a different request, selected input, patch or measurement. Matching files cannot establish who ran the test. Keep separate notes on who tested it, the environment and what surprised them. A second run by the author is a rehearsal.

## Try it offline

Run in this folder with Node 22.14+ and a C11 compiler named cc. No downloads, board or QNX installation are needed. Only compile trusted code.

~~~sh
node check.mjs replay example.json
node check.mjs test result.json
node check.mjs verify result.json
node check.mjs candidate bounded.c
~~~

The short case is a three-reading replay exported in the same format as the offline viewer. The first program prints three damaged readings. The second discards all three, then returns 0 at the test's normal stop. The third discards them, stops on the third failure and returns 1. Import result.json or the supplied verified receipts under **Compare → Sensor data → Open result**. The browser reruns the C clients and compares source IDs, case bytes, outcome digests and counts. These files establish consistency. They cannot authenticate the machine or operator.

A recorded humidity or temperature word includes its checksum. The adapter supplies six bytes to smbus_read_block and records the two floating point values passed to printf, the exit, read and cleanup counts, and which attempts printed data. The capture is a payload source. Bus operations, service errors, delays and the end-of-window stop are simulated. The observer clears the same running flag used by the signal handler at the loop boundary after the last scheduled attempt. A client that is still retrying can return success on this simulated normal shutdown.

## Check your own revision

Pass a trusted compatible C file that retains the original entry point, running flag, operation order, loop delay and output format. It must compile with the included adapter. A different interface needs an adapter change. This is a regression check for this sample. The test never opens an I²C bus.

~~~sh
node check.mjs candidate pr4.c
node check.mjs candidate bounded.c
cmake -S . -B checks -DSHT3X_CANDIDATE="$PWD/bounded.c"
cmake --build checks
ctest --test-dir checks --output-on-failure
~~~

The first command intentionally returns 1 against the stricter Hub policy. A match exits 0. A build or input error exits 2. Candidate compares every byte of every result with an independent JavaScript reference. CMake also compares all three compiled clients against the reference and WebAssembly. The reference uses polynomial division for the CRC. Source changes to the built-in clients require a WebAssembly rebuild.

Choose one patch for the version you have. Use git apply --check on a clean local checkout before applying it.

| Patch | Starting tree | Scope |
| --- | --- | --- |
| complete.patch | QNX sample 4d3db29 | PR #4 and Hub's policy |
| after-pr4.patch | PR #4 at c62cba1 | Hub additions only |
| all-seven.patch | QNX samples 4d3db29 | Library recovery and error propagation, four caller changes and the new sensor policy |
| crc.patch | QNX sample 4d3db29 | Reference change from PR #4 alone |

The original library returns success even after a failed close. The cleanup-failure control injects an error at the caller boundary. The combined patch includes library error propagation. The separate seven-sample checkout test measures a failed close and follow-up access. The recorded sensor run covers the three pinned clients using simulated I²C. A separate QNX 8 guest ran the combined patch. All seven clients passed. The 14 application observations matched the host and all four LCD control rows matched the reference. In the full source checkout, run `node scripts/verify-combined.mjs` to check the recording.

## Send back a complete measurement file

Run either command with a new output filename. The scan contains the candidate source hash and the complete output bytes for all 29,753 inputs. It omits source code, home directories and executable files. Keep test data private.

~~~sh
node check.mjs candidate pr4.c pr4.json.gz
node check.mjs candidate bounded.c repair.json.gz
~~~

The first candidate exits 1 because the comparison applies Hub's additional policy. PR #4 implements the CRC check correctly. Its behavior differs on 12,800 persistent-error sequences, two initialization failures and one cleanup failure. The repair exits 0. Both commands write a compressed report even when the candidate differs. Keep the .gz suffix.

In **Sensor data**, use **Open result** on a scan. Hub compares each measured row against the independent reference. It shows the imported row separately from three local WebAssembly runs. Step through mismatches or jump to any difference by number. **Save case** exports the exact input and the three built-in reference observations. Selecting a new preset or editing a byte detaches the scan. An imported result is a report from another machine, so recompile the trusted file before attributing the measurements to that source.

~~~sh
node check.mjs recheck pr4.c pr4.json.gz
node check.mjs recheck bounded.c repair.json.gz
node check.mjs replay example.json pr4.c
node check.mjs replay example.json bounded.c
~~~

Recheck returns success when the compiled candidate reproduces every saved output, including a repeatable failure. Replay with a candidate tests the saved input against the Hub policy. The third example exits 1. The fourth exits 0. Use a compatible trusted file of your own in place of either C file. A new threshold needs a corresponding reference change. The supplied oracle expects the default of three.

## Inputs, controls and limits

| Cases per client | Inputs |
| ---: | --- |
| 12 | Clean six-byte payloads from the pinned capture |
| 576 | Each single bit flipped in each of the 12 payloads |
| 13,536 | Every pair of distinct bits flipped in each payload |
| 15,625 | Every sequence of six attempts across five choices per attempt |
| 3 | Failure of either initialization command or a failed cleanup |
| 1 | Complete reading repeated later with its checksums intact |

The sequence choices are clean, changed temperature bit, changed humidity bit, failed measurement write and failed read. A temperature or humidity fault flips the low bit of the corresponding high byte. Each sequence starts with the first six recorded payloads. 12,800 sequences include at least one streak of three errors. The remaining 2,825 have none. Each host executable is built from source. The two supplied host versions ran on the same Apple Silicon Mac, with x86-64 translation. The WebAssembly modules run without imports. Neither the exercise nor its checksums prove sensor freshness, real-time latency or physical accuracy. All clients print the deliberately stale but valid frame.

For a fresh extraction download the exact sigrok file linked in NOTICE.md separately, then run python3 -I extract.py PATH_TO_SR and compare the JSON with frames.json. The extractor rejects any other file hash before decoding it. The sensor sheet and upstream credit are in [NOTICE.md](NOTICE.md).

## On a configured QNX 8 target

Create a new staging folder and build under an initialized QNX SDP 8 environment. Choose x86_64 or aarch64le. The target binaries use the adapter and require no physical devices. The adapter records binary input and output on standard streams.

~~~sh
node check.mjs stage stage-test
cd stage-test
sh build-qnx.sh x86_64
~~~

Copy only the generated target-x86_64 directory to the matching test system. Run sh run-target.sh results from inside it. Bring the results directory back to the host, then use the following command from the kit root with the correct results path.

~~~sh
node check.mjs collect x86_64 results qnx-result.json
~~~

The included verified/qnx.json is the output of a separate QNX 8.0.0 x86_64 guest boot in QEMU with two virtual CPUs. The clients were built with qcc -Vgcc_ntox86_64, GCC 12.2.0. The guest ran the C sample with simulated I²C input. Every 56-byte response went back to the host over serial. All 89,259 responses matched the reference and WebAssembly. The original and PR #4 missed all 12,800 persistent faults under the supervised policy. The repaired client detected every one with no early stops in the 2,825 other sequences. The three-reading example is a browser reduction of a six-reading guest case. The suite has no separate three-reading input.

From the extracted kit, run `node check.mjs verify verified/qnx.json` to check the recorded digests against fresh C builds. From the full source repository, run `node climate/guest.mjs recording` to verify the normalized serial block, build manifest and every measured outcome. This is a replay. Use a fresh boot to test the guest again.

The collector checks target metadata and each raw outcome against the host reference and WebAssembly. It does not attest where those files were created. Keep SDK and guest images private.

## Rebuild the browser clients

Use a Clang build with wasm32 support and wasm-ld on PATH. Set WASM_CC to that clang executable. Run node check.mjs rebuild to compare compiler identity and module bytes. Run node check.mjs build only in a working copy to replace modules after an intentional change. The browser never compiles imported C or runs code supplied in a receipt.

# Catch a one-bit bug in a QNX sensor client

A reviewer sends you a one-line change to a temperature and humidity client. Your four tests pass. Would you accept the change?

Compare the C client with recorded QNX 8 results, find the bit that lets a damaged reading through and give the next reviewer a fifth test that catches it.

**Start here.** Extract the source ZIP and open a terminal in the folder containing `hub.mjs`. Use macOS or Linux on arm64 or x86_64 with Node.js 22.14+, a C11 compiler named `cc`, Make and unzip. Keep the same terminal open for all five steps. The commands use a temporary folder and simulated I²C. You only need the QNX SDK for the optional target run.

## 1. Check the QNX recording against local C builds

~~~sh
lab=$(mktemp -d)
printf 'Lab folder %s\n' "$lab"
node climate/guest.mjs recording
node climate/check.mjs verify climate/verified/qnx.json
~~~

Look for `29753 verified` for each of the three clients. The [recording verifier](../climate/guest.mjs) checks the build list and serial capture from QNX OS 8.0.0 x86_64 in QEMU, built with `qcc -Vgcc_ntox86_64` and GCC 12.2.0. The second command compiles the clients on your host and checks their outputs against WebAssembly and the recorded results.

| Client | Corrupt readings accepted | Persistent errors missed |
| --- | ---: | ---: |
| `original` | 14,112 | 12,800 |
| `pr4` | 0 | 12,800 |
| `bounded` | 0 | 0 |

The original accepted all 576 single-bit and 13,536 double-bit corruptions. In 12,480 cases a numeric value changed. The rest affected only checksums. [Mohit242-bit’s PR #4](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/4) supplies the checksum fix. Hub keeps that fix and proposes a three-failure limit for supervised programs. This is a local policy. All three clients still accept a valid but stale reading.

The checksum catches damaged readings. A supervisor also needs to know when the device keeps failing. Hub’s `bounded` client exits 1 after three consecutive failures and resets the count on recovery.

Export the four C tests with expected values from the recorded `bounded` client.

~~~sh
node scripts/export-guards.mjs "$lab/four.zip"
unzip -q "$lab/four.zip" -d "$lab/four"
make -C "$lab/four" check
~~~

Expect **4 cases cover 13 measured changes** and **4 of 4 cases matched the QNX reference**.

## 2. Break the humidity check

Each measurement has six bytes. Temperature occupies bytes 0 and 1, its checksum byte 2, humidity bytes 3 and 4 and its checksum byte 5. The following edit compares only the lower seven bits of byte 5. It changes a local copy.

~~~sh
node --input-type=module - "$lab" <<'JS'
import {readFileSync,writeFileSync} from 'node:fs';
import {change} from './climate/edits.mjs';
const source=readFileSync('climate/bounded.c','utf8');
const revision=change(source,['humidity checksum',
  'sht3x_crc8(&rawData[3], 2) != rawData[5]',
  '((sht3x_crc8(&rawData[3], 2) ^ rawData[5]) & 0x7f) != 0']);
writeFileSync(process.argv[2]+'/candidate.c',revision,{flag:'wx'});
JS
make -C "$lab/four" check SAMPLE="$lab/candidate.c"
~~~

**Expect 4 of 4 again.** The temperature checksum test still passes. The four tests detect the 13 known mistakes, but none checks the high bit of the humidity checksum.

## 3. Run the full comparison

**Expect the scan to exit 1.** This means the candidate differs from the reference. Exit 0 would mean no differences and exit 2 signals a tool or input error. The block checks for 1 before recompiling the candidate.

~~~sh
scan_rc=0
node climate/check.mjs candidate "$lab/candidate.c" "$lab/scan.json.gz" || scan_rc=$?
printf 'Scan exit %s (expected 1)\n' "$scan_rc"
test "$scan_rc" -eq 1 &&
  node climate/check.mjs recheck "$lab/candidate.c" "$lab/scan.json.gz"
~~~

Look for **12 mismatches** and `frame 1 bit 47` as the first difference. Recheck should reproduce all 29,753 outcomes and report `Policy mismatches · 12`. It exits 0 when it reproduces the saved scan, even though the candidate fails.

**Request changes.** Each of the 12 captured payloads slipped through once when bit 47 flipped. Reject the seven-bit comparison and add the first failure to the test kit.

**Inspect the bit in a browser (optional).** Open `QNX-Hub-Review.html` from the source folder. In the view menu, choose **Generate tests → Open scan**. Select `scan.json.gz` in the lab folder printed in step 1. Choose **Compare** beside **frame 1 bit 47**. The last byte changed from `E9` to `69`. The low seven bits still match, so the edited client prints a reading that the reference rejects.

## 4. Give the reviewer a regression test

Export a new kit. The scan selects the extra case. The expected bytes still come from the QNX recording.

~~~sh
node scripts/export-guards.mjs "$lab/five.zip" "$lab/scan.json.gz"
unzip -q "$lab/five.zip" -d "$lab/five"
~~~

Expect **5 cases cover 14 measured changes**. Now run the candidate again. **Make should fail.** The test program exits 1 on a mismatch. Make may return a different nonzero code, so check the failure and the count together.

~~~sh
make_rc=0
make -C "$lab/five" check SAMPLE="$lab/candidate.c" >"$lab/run.log" 2>&1 || make_rc=$?
printf 'Make exit %s (expected nonzero)\n' "$make_rc"
test "$make_rc" -ne 0 &&
  grep -F 'FAIL frame 1 bit 47' "$lab/run.log" &&
  grep -F '4 of 5 cases matched' "$lab/run.log"
~~~

Check for `published readings [4] expected 0, got 1` on the failure line and **4 of 5 cases matched** on the next line. If either is missing, run `cat "$lab/run.log"` and check for a build error. The file `$lab/five/selection.json` lists the inputs and the revisions each test detects.

## 5. Restore the full comparison

~~~sh
make -C "$lab/five" check SAMPLE="$PWD/climate/bounded.c"
node climate/check.mjs candidate climate/bounded.c
~~~

Expect **5 of 5 cases matched** and `"mismatches": 0` across 29,753 cases. Both commands should exit 0. Keep `$lab/five.zip` for the next reviewer. They can extract it and run `make check` to test the included repair or use `make check SAMPLE=/absolute/path/to/client.c` with a trusted compatible revision. Keep the full scan as a release check.

The ZIP contains the reference and the five tests. The edited `candidate.c` and the scan stay in your lab folder. To reproduce the humidity failure, repeat step 2 or pass a trusted copy of that candidate to Make. The separate `challenge.c` included in the kit changes the temperature check at bit 23.

## Check the data independently

Run `python3 tools/guest-proof/sensor.py` to read both archived QNX boots with Python’s standard library. It regenerates the cases and checks the recorded bytes without running Hub’s Node.js code.

The [public SHT31 capture and source credits](../climate/NOTICE.md) explain where the 12 complete payloads came from. The capture used address `0x45`. Only the six-byte responses are reused at the simulated address `0x44`. For anyone adapting the sample to a board, command `0x2C06` enables clock stretching, despite the comment in the archived example. See [Sensirion’s command table](https://sensirion.com/media/documents/213E6A3B/63A5A569/Datasheet_SHT3x_DIS.pdf#page=9). This replay does not model bus timing.

## Optional target run

For a fresh QNX run, use the same terminal with QNX SDP 8.0 configured. Stage and cross-compile the three reference clients.

~~~sh
node climate/check.mjs stage "$lab/stage"
(cd "$lab/stage" && sh build-qnx.sh x86_64)
~~~

Copy `$lab/stage/target-x86_64` to a disposable QNX 8.0 x86_64 system. Preserve executable permissions. On the target, enter that folder and run `sh run-target.sh results`. Copy the resulting `results` directory back to `$lab/results` on the host. From the source folder on the host, run the following commands.

~~~sh
node climate/check.mjs collect x86_64 "$lab/results" "$lab/guest.json"
node climate/check.mjs verify "$lab/guest.json"
~~~

Check for `qnx x86_64`, 29,753 scenarios per client and the counts from step 1. The target runs the three reference clients. The injected edit ran only on your host.

## Why four tests were necessary

Consider premature shutdown, failure to report cleanup, leaking resources on failed initialization and ignoring the top temperature checksum bit. Across this corpus no single input catches two of these four edits. Any suite covering them needs at least four inputs. Hub finds four that also catch the remaining nine edits. [The test](../tests/guards.test.mjs) checks both the lower bound and the actual coverage from compiled programs. Run `node scripts/measure-guards.mjs` to repeat the host experiment.

The [source acknowledgments](../climate/NOTICE.md) credit the QNX sample, Mohit242-bit’s CRC proposal and the capture. All injected errors were created locally. A checksum cannot detect an intact stale sample. This exercise measures output and control flow, with no physical timing or hardware reliability claim.

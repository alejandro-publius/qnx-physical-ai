# Would this fix survive the next failed write?

A sample with one deliberately unchecked transfer passes all eight cases in the first QNX guest run. The host scan exposes a fault in the fourth transfer of every six-byte instruction. Retesting at write 4 catches three failures in eight cases. A one-line repair passes all eight on the same schedule. The client, fault and alternate fix are controlled examples derived from the QNX LCD sample.

**Modified sample.** Hub contributors changed line 66 of the 2025 BlackBerry LCD example in `examples/cleanup.c` to return 1 when `smbus_cleanup(BUS)` fails. Compare `lcd/sources/lcd-1602.c` in the project root. The modified file is preserved byte for byte with its [Apache 2.0 license](../lcd/sources/Apache-2.0.txt) so you can verify the recorded run. Its SHA-256 is `c5b1f598b847da4624231ce986a3cc6a22f80891c507979d39677e7c918925ec`.

## Keep a patch from breaking a previously passing case

Use Node.js 22.14+, Git and a C11 compiler named cc on macOS or Linux. From the root of the LCD kit, run these commands in order. Only compile trusted code. The test launches native programs with your access rights.

~~~sh
node contribute/gate.mjs contribute/examples/miss.c contribute/examples/shift.c found
node contribute/gate.mjs --strict contribute/examples/shift.c contribute/examples/guard.c repaired
~~~

The first command is **expected to exit 1**. The candidate checks the low bits again but silently ignores an error sending the high bits. Two runs can each pass 12,992 / 15,590 while disagreeing on 5,196 verdicts. Reject write 1 and the candidate continues with 7,793 later writes. Reject write 4 and the previous revision continues with 7,790. The second command should exit 0. These variants deliberately introduce one missed check. They are local controls derived from the pinned LCD sample.

Pass two reviewed C files, single-file LCD patches or full host scans in .json or .json.gz form. The optional final path must be a new directory. It contains before.json, after.json, review.md and junit.xml. In the offline reviewer, choose **Compare → Open two scans**. Select before.json first, then after.json. The browser checks hashes, input order, case counts and consistent OS and CPU architecture. Verify compiler settings, environment and source independently. Source hashes identify content and do not authenticate the operator.

The default gate rejects newly failing inputs. Existing failures remain visible in the review. The optional **--strict** flag and the browser's strict JUnit export count every failing candidate input. Exit 2 indicates invalid or incompatible evidence, a build problem or an output error. Both scans must use the same harness. An all-green result covers this transfer contract and these two cleanup outcomes only. The gate makes no timing or hardware claims.

~~~sh
node contribute/gate.mjs found/before.json found/after.json
cmake -S contribute -B checks -DLCD_BASELINE="$PWD/contribute/examples/shift.c" -DLCD_CLIENT="$PWD/contribute/examples/guard.c"
ctest --test-dir checks --output-on-failure
~~~

The first command reproduces the failure from the two saved reports. CTest adds lcd_no_new_failures when LCD_BASELINE is set. To isolate that gate, use the filter -R lcd_no_new_failures. A new failure in a no-write control counts as a regression even though it has no write position.

## Reproduce it locally

Use Node.js 22.14+, Git and a C11 compiler named cc on macOS or Linux. Run from the directory containing contribute. Only compile C code you trust.

```sh
node contribute/check.mjs verify
node contribute/check.mjs scan contribute/examples/miss.c miss.json
node contribute/check.mjs scan contribute/examples/guard.c guard.json
node contribute/check.mjs compare contribute/records/caught.json contribute/records/repair.json
```

The miss scan should exit 1. Its 1,299 failing write positions each fail with and without a simultaneous cleanup failure. The repaired program passes all 15,590 host cases, including two no-write-fault controls. The compare command checks two stored QNX recordings. In **Test a fix** open a scan alone or alongside the corresponding QNX result. To compare guest revisions, open two results with the same schedule and CPU count. Reverse their order to see regressions.

## Try your own LCD revision

Use a trusted file matching the sample API, address, text, main function and expected sequence, or a single Git patch for lcd-1602/c/src/lcd-1602.c against [the tested QNX revision](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/tree/4d3db29046f3a732508f976bcb94970326838aba). The library stays fixed. The fixture suppresses LCD delays and probes the sample interface. An incompatible API, arbitrary string or changed command sequence can fail the check.

```sh
node contribute/check.mjs test my-client.c 4
node contribute/check.mjs scan my-client.c scan.json
node contribute/check.mjs review scan.json my-client.c
cmake -S contribute -B build -DLCD_CLIENT="$PWD/my-client.c" -DLCD_ALL=ON
ctest --test-dir build --output-on-failure
```

To exercise your first failure in QNX, use a prepared Mac with MAC_QNX pointing to the Mac-QNX installation or a disposable Linux SDK machine with /vm empty, QEMU and QNX SDP 8 under $HOME/qnx800.

```sh
node contribute/check.mjs qnx my-client.c before scan.json
node contribute/check.mjs repeat fixed.c after before/result.json
node contribute/check.mjs compare before/result.json after/result.json
```

A failing case returns 1 and still writes its record. Exit 2 means the check did not complete. Keep the staging directories private. Share only a reviewed JSON result. A repeat uses a fresh boot ID with the same schedule. The 40 guest rows cover four controls and one candidate across eight cases. The guest is QNX OS 8.0.0 x86_64 QEMU with a virtual I²C service, qcc -Vgcc_ntox86_64 and GCC 12.2.0. Saved observations establish consistency with their inputs. They do not authenticate an operator or establish physical timing.

The original sample is Apache 2.0 licensed. See lcd/sources/Apache-2.0.txt. The fixed library includes I²C recovery by Mohit242-bit in [PR #3](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/3) and cleanup status reporting by alejandro-publius in [PR #13](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/13). Hub adds the client changes, virtual-device checks and local comparison.

# What does the display actually show?

Two [QNX Raspberry Pi examples](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/tree/4d3db29046f3a732508f976bcb94970326838aba) count upward. If a single segment disappears, a well-formed value can turn into a different valid digit. We check the visible result by reading simulated pin outputs independently of the counter program.

In the Hub, select **Replay → Virtual displays → View recordings**. Select each counter and compare the clean output with the fault. The [recording](../web/sample-report.json) comes from a Mac host. The [CI workflow](../.github/workflows/hub-ci.yml) checks new output against that file on Ubuntu.

| Unchanged C source | Clean values | Injected fault | Next value |
| --- | ---: | --- | --- |
| [One digit](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/blob/4d3db29046f3a732508f976bcb94970326838aba/7-segment-display/c/src/7-segment-display.c) | 10 of 10 match | 8 appears as 0 | 9 |
| [Four digits](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/blob/4d3db29046f3a732508f976bcb94970326838aba/4-digit-7-segment-display/c/src/4-digit-7-segment-display.c) | 10,000 of 10,000 match | 0008 appears as 0000 | 0009 |

These are host experiments. The fault is deliberately introduced in [our pin model](../lab/rpi_gpio.h). We found no defect in these upstream programs. There is no physical display, QNX kernel, device driver, electrical simulation or timing measurement. Running third-party source is different from an independent developer adopting Hub.

## Repeat from a clean checkout

Use Node.js 22.14+, Git and a C11 compiler named `cc` on macOS or Linux. From the Hub checkout, run the following commands. Review the files before compiling them. No installation of the samples or device access is required.

```sh
set -eu
lab=$(mktemp -d)
git clone --no-checkout https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples.git "$lab/samples"
git -C "$lab/samples" checkout --detach 4d3db29046f3a732508f976bcb94970326838aba
node scripts/sample-study.mjs "$lab/samples" > "$lab/study.json"
diff -u docs/evidence/sample-study.json "$lab/study.json"
node lab/displays.mjs "$lab/samples" > "$lab/displays.json"
diff -u web/sample-report.json "$lab/displays.json"
```

The [runner](../lab/displays.mjs) checks both source hashes before compiling. Only the two verified files and our GPIO replacement header are used. It substitutes a sampling point for each sleep. The four-digit example selects each position in turn and repeats a number ten times. The recorder checks the selector order. The decoder checks every repetition against the first, checks the decimal point, and compares the visible number to an independent ascending count.

The fault turns off the middle bar on the units digit for the ninth count interval. The model uses the scan index to choose that interval without consulting the emitted pattern. The runner requires a clean control, exactly one visible mismatch in each injected run and the expected recovery. An unknown pattern or truncated stream fails verification.

## Source scan

We used the sample revision identified by [GhostBoard](https://github.com/Mohit242-bit/ghostboard) as a common input. GhostBoard reports programs running in QNX. This scan counts individual C files, including helper libraries. The two measures answer different questions.

[Each of 44 files](evidence/sample-study.json) was analyzed independently. The input is pinned by a digest of the sorted relative paths and Git blob IDs. Run the same study with the [earlier matcher](https://github.com/alejandro-publius/qnx-physical-ai/blob/690795bdd0829076ace4de0aaf114bc32bccfd35/web/match.mjs) to reproduce the first row.

| Matcher | Files with probes | Files with review hints | Either | Neither |
| --- | ---: | ---: | ---: | ---: |
| 690795b | 15 | 15 | 20 | 24 |
| With four Raspberry Pi headers | 15 | 32 | 35 | 9 |

A file can have both. The new hints identify interfaces to review. They do not infer that a device is installed or that a probe can test it. We used this sample to design the hints, so the increase measures this collection only. The virtual pin experiment covers the two specific programs above.

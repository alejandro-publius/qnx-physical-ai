# QNX Hub · Keep the smallest tested patch

1. In an extracted kit, open a terminal here and run `node selection/check.mjs`. Use Node 22.14+, Git and a C11 compiler named cc on macOS or Linux. The kit builds the included C samples locally. No network connection or SDK is needed.
2. Open the resulting `review.json` in QNX Hub under **Find a fix → Open report**. The kit tests all seven applications and uses the requested selection for its exit status. Share the JSON to return the result. It contains a platform label, hashes and measurements. It does not establish who ran the test.
3. Inspect `change.patch` against the [original sample revision](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/tree/4d3db29046f3a732508f976bcb94970326838aba). From a separate checkout use `git apply --check /path/to/change.patch` to check that it still applies. The runner never edits a checkout.
4. Use a fresh output folder for each run. Run `node /path/to/kit/selection/check.mjs --check /path/to/trusted/samples` to run against another revision. This compiles and runs that checkout's C code. Use only trusted sources. Alternatively pass `--verify review.json` to inspect a returned report without compiling the checkout.

Exit 0 means all selected programs exposed both forced close failures and kept the controls clean. Exit 1 reports an observed regression. Exit 2 means setup failed, an input changed unexpectedly, or the output file already exists. An unrecognized source digest is a new host result with no QNX recording. If a selection is absent, the source runner defaults to all seven programs.

## Report and reconnect

In the default mode, the selected patch includes [PR #3 by Mohit242-bit](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/3) for mutex and handle cleanup, in addition to [PR #13](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/13) and any selected caller fixes. The host command checks reporting and looks up a matching native record for the follow-up read. A passing host run cannot establish a new QNX recovery result. For the default mode, an unknown source returns exit 2 when the host checks pass, and an observed reporting failure returns exit 1.

Use \`node recovery/verify.mjs\` for the recorded restart comparison. [The restart guide](../recovery/README.md) describes how to run the 88-case schedule in a new QNX guest and return the console log. Use **Open guest log** in the viewer to compare all rows. To inspect the included results, choose recovery/focused.txt or recovery/apps.txt. A matching log establishes consistency with the expected contents. It cannot authenticate the tester.

## How to check the result

From the root of the extracted kit, run `node selection/verify.mjs`. It reconstructs all 32 source revisions in temporary folders, checks their fingerprints against the recorded input list and compares the 448 QNX application runs with 896 host rows. Use `node selection/sweep.mjs fresh.json` and then `node selection/verify.mjs fresh.json` to repeat the entire host comparison. This takes longer than the selected test. The host uses the C cleanup helpers with simulated I/O and a separate real file descriptor mode. The older 168-row study described in README.md is a separate comparison.

`request.json` records the selected programs and proposed patch. The lowest bit of the selection corresponds to the first program in the display. In reporting-only mode, five independent edit groups are available. The first is [PR #13](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/13) for the library. The next three are the LCD, light sensor and temperature sensor caller checks. The final group changes the PCA9685 wrapper, header and client together. Each bit in the edit mask selects one group in that order. Hub picks the fewest groups meeting the policy for every selected program. This minimum is limited to these candidates. It is not a proof that the patch is smallest in lines or that other defects are absent.

`SHA256SUMS` covers the static kit files. The runner checks both the per-selection patch and its expected source digest. These checks detect discrepancies, without authenticating a reporter. The 11-file digest excludes unrelated repository content. No acceptance of an upstream change is assumed.

## Repeat the native run

With a separate QNX SDP 8 installation, use `node selection/stage.mjs /path/to/new-directory`. The output contains a fresh boot identifier, a manifest and a src folder. On a QNX SDP build host, source your qnxsdp-env.sh, enter src and run `sh build.sh`. This builds 22 unique sample binaries and the resource manager for x86_64. To cross-build ARM64 in a separate copy, replace gcc_ntox86_64 with gcc_ntoaarch64le in build.sh. The ARM64 manifest describes builds only.

Run in an isolated, disposable x86_64 QNX 8 guest. The supplied image.sh builds a QEMU image with mkqnximage from an otherwise empty /vm with /vm/src as the staged input. Run it in the prepared Linux build environment. It expects the SDK under $HOME/qnx800 and verifies the generated startup layout before repacking. Use the parameters in the I²C guide in README.md. A manual alternative is to install the compiled bin/hub-case* programs in /system/bin of a disposable guest, then run `sh observe.sh` in that guest. The resource manager binds only /dev/hub-i2c-test. Use one observer at a time. The test starts and stops its own service.

The runner uses the full I²C library, its mutexes, native devctl and actual close calls. It redirects the device path to a single test service. The service returns fixed bytes, handles sends and receives, and reports the count back to the client. Each failed case closes the private descriptor immediately before cleanup. Timing waits are shortened. Results do not establish physical bus behavior, recovery after a driver restart or scheduler performance. The service is a fixture, not a deployable I²C driver.

Original sample copyright notices are retained in sources. See Apache-2.0.txt and the source pins. QNX Hub tooling is MIT licensed. The guest, SDK and executables are excluded.

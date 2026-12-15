# Review a QNX patch in 90 seconds

[QNX Hub](../README.md) · [Check your own patch](patch-ci.md)

An I²C service stopped just before the LCD program closed its connection. A test could read from the replacement service. **Would a supervisor know that cleanup failed?**

Extract the repository and open [QNX-Hub-Review.html](../QNX-Hub-Review.html) from disk in a current browser. It works offline without a board, SDK, server or account. You’ll compare recorded QNX OS 8.0.0 x86_64 runs under QEMU with simulated I²C. Switching patches leaves the source files untouched.

## Find the hidden failure

1. Start in **Patch review** with **Pull request #13** selected. Only 3 of 7 programs report the error. A busy lock prevents the next read in all seven.
2. Choose **View both library fixes**, then **LCD 1602** under **Checks**. Compare **Library cleanup** with **Program exit**. The library reports an error. Four programs, including the LCD, still exit successfully.
3. Choose **View 4 caller fixes**. Look for **7 / 7** in the **Both** column. Open **View logs** for the LCD and check the clean control.

| LCD 1602 | Both library fixes | With the caller fixed |
| --- | ---: | ---: |
| Cleanup after service loss | `-4` | `-4` |
| Program exit after service loss | `0` | **`1`** |
| Follow-up read by the test | `73` | `73` |
| Program exit after a clean close | `0` | `0` |

The [original LCD caller](../twins/bench/i2c/sources/program2.c#L66) discarded the return value. This one-line change lets a supervisor detect the failure.

~~~diff
-    smbus_cleanup(BUS);
+    if (smbus_cleanup(BUS)) return 1;
~~~

[PR #13](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/13) returns the cleanup status. The I²C change from [Mohit242-bit’s PR #3](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/3) unlocks the library and clears the stale descriptor. Hub tests these changes together locally.

**Why 73?** The first QNX resource manager returned `42`. Its replacement returned `73`. After the sample returned, a worker checked the lock. With the lock free and the stale descriptor gone, the [test harness](../twins/bench/i2c/recovery/application.c) read from the new service in the same process. The sample itself never retried.

## Decide whether the next patch passes

1. Choose **View sensor patch**. Under **Archive only**, 6 of 7 builds match. The [new patch](../climate/all-seven.patch) adds [checksum validation from PR #4](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/4) to SHT3x and reports three consecutive measurement failures.
2. Choose **View Mac results**. All seven programs passed on the host. The SHT3x build still needs a QNX run.
3. Choose **View QNX results**. The source ID stays `ceb1b903ac66`. Look for **Rerun** on SHT3x and **7/7 passed · 4 controls matched**. A separate guest run covered this revision. The original archive still matches six builds.

Expand **QNX guest run · 14 observations and 4 controls**, then **View logs**. Each program ran with a clean close and a failed close. The four LCD controls distinguish the original caller from the repair.

## Recheck the test kit

With **QNX guest** selected, choose **Download test kit**. Another developer can verify the ZIP with Node.js 22.14+ and Git on macOS or Linux. No compiler or QNX SDK is needed.

Extract a trusted `QNX-Patch-Kit.zip` into an empty folder. In the folder containing `handoff.json`, run the following command.

~~~sh
node scripts/review-patch.mjs --recheck
~~~

Expect **PASS**. The command checks `proposal.patch` and `returned.json` against the source and test identifiers. It recalculates the decision independently of `review.md`. It cannot identify the operator or establish physical bus behavior.

For a comparison, switch to **Mac test** and choose **Export → Download test kit**. Extract that kit into a different empty folder and repeat the command. Expect **BLOCK** because the revised sensor still needs a QNX result.

## Verify from the repository instead

Run these commands separately in the folder containing `hub.mjs`. The first two should return **BLOCK** (exit 1).

~~~sh
node scripts/review-patch.mjs twins/bench/i2c/recovery/pair.patch --strict --brief
~~~

Look for **3/7 report the error** and **7/7 recover**. The LCD, BH1750, SHT3x and PCA9685 rows show exit `0` alongside a read of `73`.

~~~sh
node scripts/review-patch.mjs climate/all-seven.patch --result climate/verified/seven-host.json --strict --brief
~~~

Look for **Missing QNX coverage** on the SHT3x sensor. Now change only the result file.

~~~sh
node scripts/review-patch.mjs climate/all-seven.patch --result climate/verified/seven-qnx.json --strict --brief
node scripts/verify-combined.mjs
~~~

Expect **PASS** (exit 0). The verifier reconstructs the patched source and checks 36 staged files, 14 matching observations and 4 LCD controls. If the patch review exits 2, check the working directory and use files from the same revision.

## Check callers in another project

Under **Checks**, select **View 3 downstream callers**. With **Library fixes** selected, all three exited `0` after a failed close. Select **Library and caller fixes**. All three exited `1` on failure. The test read `73` in both versions. Open **View logs** to compare the nine clean controls.

Run `node scripts/field-bench.mjs verify` from the repository or the extracted kit to verify the 18 observations. The [macOS test](../twins/bench/field/protocol.md#what-the-fixture-exercises) covers these callers in isolation. A QNX build of the other project needs its own run.

## Next steps

- [Run your own checkout](../twins/bench/i2c/checkout/README.md#run-a-new-qnx-comparison) with QNX SDP 8.0 and `qcc -Vgcc_ntox86_64` for QNX 8.0.0 x86_64 in QEMU. The test uses a simulated I²C bus.
- Check the separate [sensor fault experiment](../climate/verified/repeat/README.md) with `node scripts/verify-repeat.mjs` from the repository root. Three clients each saw 29,753 inputs. All 89,259 outcomes matched across two QNX boots.
- [Review your own diff in CI](patch-ci.md) or [find the same library in a different project](copy-codelab.md).

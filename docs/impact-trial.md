# Which I²C programs need a rebuild?

Across six cumulative changes to seven QNX samples, the reviewer selected **18 of 42 candidate builds**. The other **24 (57%)** had exactly the same inputs as the preceding revision. All **48** observations proposed for reuse matched fresh host runs, including failures. Each shared library change still required all seven builds.

Run this from the full Hub checkout with Node.js 22.14+, Git and a C11 compiler named `cc` on macOS or Linux.

```sh
node scripts/impact-trial.mjs
```

The audit deliberately runs **all 49 host builds**. Seven establish the starting point and 42 check the six plans. Each build runs once with a clean close and once with a failed close. The command checks all 98 observations against the [QNX guest recording](../twins/bench/i2c/recovery/apps.txt). Exit 0 means the comparison reproduced, even though early revisions have failing programs. Exit 2 means the trial could not be verified.

Use `--recorded` to compare the [focused QNX recording](../twins/bench/i2c/recovery/focused.txt) with the full recording without compiling. Add `--json` to either command for source hashes, build numbers, selections and raw observations.

## Compare with an incremental build

[GNU Make chose the same 18 builds](../tools/benchmark/README.md#run-the-make-comparison). Run `node tools/benchmark/make-baseline.mjs` with GNU Make and GCC or Clang to check the dependency files, rebuild choices and outputs. The follow-up sensor edit leaves all host observations unchanged and still requires new target evidence. That is the separate decision Hub makes after the build.

## Check the timing separately

The [local benchmark](../tools/benchmark/README.md) times full and selective builds on a Mac. Use `python3 tools/benchmark/check.py` to verify its saved observations and medians. The build audit above intentionally runs every client and does not measure time saved.

## Why keep a fix that changes nothing?

Fix the display program first. It now checks the return value, yet it still reports success after a failed close. The library always returned zero. Fixing the library next makes the earlier change matter.

These four QNX recordings keep recovery enabled. In every case the clean exit is 0 and the harness reads 73 from the replacement service. Compare the last two columns after service loss.

| Source set | Display checks the result | Library returns | Program exits |
|---|---|---:|---:|
| [32 · Restore access](../twins/bench/i2c/recovery/apps.txt#L457-L458) | No | 0 | 0 |
| [34 · Also check the result](../twins/bench/i2c/recovery/apps.txt#L485-L486) | Yes | 0 | 0 |
| [33 · Return the error instead](../twins/bench/i2c/recovery/apps.txt#L471-L472) | No | −4 | 0 |
| [35 · Keep both changes](../twins/bench/i2c/recovery/apps.txt#L499-L500) | Yes | −4 | 1 |

The [repair codelab](repair-codelab.md#where-to-go-next) lets you try either order. The [reuse audit](../tools/guest-proof/reuse-audit.mjs) checks whether starting from a different revision could cause Hub to reuse the wrong test.

~~~sh
node tools/guest-proof/reuse-audit.mjs
~~~

For each ordered pair of distinct source sets, Hub sees only the seven starting builds from the [repeat boot](../twins/bench/i2c/recovery/focused.txt). It selects reusable results from the source files. The audit then checks its choices against the client build IDs and raw observations from the [full sweep](../twins/bench/i2c/recovery/apps.txt).

All 4,672 reuse decisions matched. Hub requested another build for the other 23,552 comparisons, including 1,024 where different inputs produced the same two observations. A check of only the main caller file would have kept 15,360 results from the wrong build. Shared source changes account for those mistakes.

These are 64 × 63 comparisons of seven clients using 44 distinct recorded QNX client builds. The same observations appear in many comparisons. The counts describe this fixed test setup. They cannot predict typical build savings or establish a result on a different target.

Add `--host` for a fresh local check. It compiles the seven programs in each of the 64 source sets and compares both close conditions with the QNX recordings. The 448 host builds include repeated inputs. The host simulates I²C. No guest or physical board runs in this command. Add `--json` for the counts, source log hashes and host compiler.

## Read the review plan

The trial starts at [4d3db29](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/tree/4d3db29046f3a732508f976bcb94970326838aba). Each step keeps all earlier edits. The set numbers link each revision to its rows in the [guest experiment](../twins/bench/i2c/recovery/README.md).

| Set | Edit added | Rebuild | Reuse | Programs passing both cases |
| ---: | --- | ---: | ---: | ---: |
| 0 | Original, excluded from totals | 7 | 0 | 0/7 |
| 1 | [Return the cleanup error](../twins/bench/i2c/selection/library.patch) | 7 | 0 | 0/7 |
| 33 | [Release the mutex and clear the descriptor](../twins/bench/i2c/recovery/retry.patch) | 7 | 0 | 3/7 |
| 35 | [Check the LCD exit path](../twins/bench/i2c/clients.patch) | 1 | 6 | 4/7 |
| 39 | Check the BH1750 exit path | 1 | 6 | 5/7 |
| 47 | Check the SHT3x exit path | 1 | 6 | 6/7 |
| 63 | [Propagate the PCA9685 wrapper result](../twins/bench/i2c/wrapper.patch) | 1 | 6 | 7/7 |

For example, after the LCD fix, rebuild the BH1750 when its caller changes. The LCD and five other programs keep their results. Two of those six still fail. Reusing evidence preserves each failure until a change addresses it.

## How the comparison works

The [trial](../scripts/impact-trial.mjs) gives the [patch reviewer](../twins/bench/i2c/checkout/impact.mjs) only the preceding revision’s seven builds. This keeps future fixes out of the selection. With the test setup fixed, reuse requires the same program ID and SHA-256 hashes of the caller, shared library and public header. The PCA9685 controller also depends on both wrapper files.

The audit checks each proposed reuse against the preceding run and the candidate’s fresh measurements. It compares the entire observation, including transfer count, cleanup status, exit, descriptor, mutex and follow-up read. A matching pass count alone could hide a change.

**Negative control.** Checking only the caller file would reuse 76 observations. Fourteen would be stale. Each of the two library edits changes all seven failure observations while leaving every caller untouched. The second edit would go uncredited for three new passes on the 10K potentiometer, GG board and LED control. The control compares consecutive full runs so one mistake cannot propagate into later counts.

## Scope

These are six controlled edits in a chosen order. The 57% describes build eligibility for this sequence. The audit measures neither elapsed time nor typical CI savings. The [host adapter](../twins/bench/i2c/checkout/host.c) simulates transfers, uses real descriptors and tests a real mutex from another thread. The existing QNX OS 8.0.0 x86_64 recordings used QEMU and a virtual I²C service. No new QNX guest or physical hardware runs here.

For a new contribution, use the [patch review commands](patch-ci.md). Keep the normal target checks when inputs, toolchain or environment change. A passing host run cannot replace missing QNX evidence.

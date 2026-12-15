# Which builds change, and which QNX results still apply?

**GNU Make and Hub picked exactly the same 18 of 42 builds.** All 84 clean and failed-close observations from the Make binaries matched fresh full builds and the QNX recordings. The [timing study](#timing-against-full-rebuilds) compares Hub with a full rebuild. It gives no speed comparison with Make.

## Run the Make comparison

From a trusted QNX-Hub checkout on macOS or Linux, use Node.js 22.14+, Git, GNU Make as `make` and GCC or Clang as `cc`. No network, QNX SDK or guest is required.

```sh
node tools/benchmark/make-baseline.mjs
node --test tools/benchmark/make-baseline.test.mjs
```

The first command rebuilds and tests the samples in temporary directories. Exit 0 means the comparison reproduced, including the expected failures and blocked review. Exit 2 means verification failed. Add `--json` for the dependencies, client IDs, source hashes and raw rows. The second command checks the [saved Make run](make-baseline.json) and exercises failure cases without compiling. The saved run used GNU Make 3.81 and Apple Clang 16 on an arm64 Mac.

| Set | Edit | Make rebuilt | Hub selected | Programs passing both checks |
| ---: | --- | --- | --- | ---: |
| 1 | Return the cleanup error | All seven | All seven | 0/7 |
| 33 | Release the lock and clear the descriptor | All seven | All seven | 3/7 |
| 35 | Check the LCD exit | LCD 1602 | LCD 1602 | 4/7 |
| 39 | Check the light sensor exit | BH1750 | BH1750 | 5/7 |
| 47 | Check the humidity sensor exit | SHT3x | SHT3x | 6/7 |
| 63 | Propagate the wrapper result | PCA9685 | PCA9685 | 7/7 |

The [driver](make-baseline.mjs) gives [Make](baseline.mk) all seven targets at every step. The compiler discovers dependencies with `-MMD`, including the shared helper and the PCA9685 wrapper and header. Each successful recipe prints its client ID. The driver rewrites only files whose contents changed. It spaces file modification times in the past so even Make versions with whole-second resolution can distinguish successive writes. It checks that a second invocation rebuilds nothing.

Both paths use the [same host adapter](../../twins/bench/i2c/checkout/host.c) with simulated I²C. It extracts the library's open, close and cleanup code into `helpers.inc`. Both shared edits change this file. The [full trial](../../scripts/impact-trial.mjs) builds each program at baseline and after every edit, for 49 builds in total. Hub selects clients using only the preceding revision's evidence.

Make builds seven initial programs, excluded from the totals, then updates its own binaries. The driver runs **all seven** Make binaries after every edit, including unchanged ones. It compares each raw row with the full trial, including transfer count, cleanup, exit, cached descriptor, mutex and follow-up read. The trial also checks the [QNX sweep](../../twins/bench/i2c/recovery/apps.txt) and [focused recording](../../twins/bench/i2c/recovery/focused.txt).

**Negative control.** Before each shared rebuild the driver runs `make -o helpers.inc`, deliberately hiding the one changed dependency. No client rebuilds. All seven clean observations still match, but all seven failed-close observations are stale each time. Normal Make then rebuilds every client. The control accounts for 14 stale rows outside the 84-row comparison.

## When all host checks pass

The [combined sensor patch](../../climate/all-seven.patch) adds a separate change after set 63. Only SHT3x changes. Make rebuilds it once and the next invocation finds everything current. All seven host programs pass, with the same 14 close observations as before. The existing archive covers six exact inputs. The changed sensor still needs QNX evidence.

The driver runs the [strict reviewer](../../scripts/review-patch.mjs) twice against that same source. The fresh host result leaves the review **blocked**. The [matching seven-program QNX recording](../../climate/verified/seven-qnx.json) lets it **pass**. A [test](make-baseline.test.mjs) also confirms that the reviewer rejects the previous host record despite identical close observations.

This extra edit and the two reviews are outside the counts above. Make tracks build prerequisites. Hub checks which recorded target observations apply to this source and test suite. These checks cover cleanup and recovery with a virtual I²C service on QNX 8.0.0 x86_64 in QEMU. The [sensor replay](../../climate/README.md) tests damaged readings separately.

## Timing against full rebuilds

Across six edits, the selective runner used **56.18% less elapsed time** at the median of eight paired host runs. The savings came from changes to individual callers. Both shared-library edits required every program to rebuild.

| Edits in the recorded sequence | Full builds | Selected builds | Full median | Selective median | Median change within pairs |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1–2 · Shared I²C library | 14 | 14 | 3.418 s | 3.515 s | 3.98% longer |
| 3–6 · LCD, BH1750, SHT3x and PCA9685 callers | 28 | 4 | 6.988 s | 1.023 s | 85.18% less time |
| All six edits | 42 | 18 | 10.428 s | 4.530 s | 56.18% less time |

The selective path was quicker in two of eight shared-library comparisons and all eight caller comparisons. Each pair agreed on **84 observations** across seven programs, six edits and two close conditions.

### Reproduce from the QNX-Hub root

Check the [saved timings](report.json) with Python 3. The [checker](check.py) verifies the recipe, fixture identity, source sequence, selected clients and output digests against the [complete host trial](trial.json), then recalculates the table. Use `--json` for unrounded group statistics.

```sh
python3 tools/benchmark/check.py
```

For your own timings, use a trusted checkout on macOS or Linux with Node.js 22.14+, Git and a C11 compiler named `cc`. The following commands write a separate report beside the source tree. Choose an unused filename. Allow several minutes. No network or QNX SDK is needed.

```sh
node tools/benchmark/measure.mjs > ../fresh-timing.json
python3 tools/benchmark/check.py ../fresh-timing.json
```

Keep the bundled measurements unchanged. Your local report includes CPU, OS release and tool versions. The checker tests consistency, including the raw observation digests. It cannot authenticate elapsed times.

### Repeat run

A [second run](repeat.json) on the same Mac used the same six edits, with a separate warm-up and eight more pairs. All 84 observations matched in every pair. The full median was 11.800 seconds and the selective median was 5.446 seconds. Within pairs, the median reduction was 56.53%. The first two shared changes took 7.82% longer and the remaining caller changes took 86.05% less time. Treat the two runs as repeated measurements of one workload.

~~~sh
python3 tools/benchmark/check.py tools/benchmark/repeat.json
~~~

### What the runner measures

The [recipe](measure.mjs) alternates which path runs first and excludes one warm-up pair. Each pair starts with a fresh, untimed baseline. Full runs rebuild all seven programs at each edit. Selective runs time the input matching too. They use only the preceding revision’s evidence, briefly restrict the synchronous host runner to the selected programs, and carry forward unchanged host observations. The runner restores its program list after every call.

Each program faces a clean close and a forced failure with simulated I²C. The recipe checks both paths against each other and the archived QNX observations outside the timers. Source preparation and setup are also excluded. For each edit group, the checker sums stage times within each pair and takes the median of `1 − selective / full`. The whole sequence uses its own outer timer. The two time columns have independent medians.

The table describes one Apple M1, Apple Clang 16.0.0, Node.js 26.0.0 and one edit order. Compiler, load and caches affect the results. These are local build and test times. They establish no guest or board timing. The [order audit](../orders/README.md) covers all 720 orders using recorded observations and counts builds only.

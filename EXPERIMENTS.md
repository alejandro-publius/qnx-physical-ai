# QNX Hub experiments and reference

[Start with the marketplace](README.md) · [Review an unmarked change](QNX-Hub-Challenge.html) · [Run the sensor codelab](docs/sensor-codelab.md)

<details>
<summary>Patch review, changed test names and build reuse</summary>

## Find the regression hidden in a jump from 4/7 to 6/7

A service stops. All seven programs can read again. Can the supervisor still tell which cleanup calls failed?

**[Review the patch](QNX-Hub-Challenge.html#35-61)** in a desktop browser after extracting the source. The review opens on sets 35 and 61. Pick any program that lost a pass and choose **Check my review**. You can inspect the original QNX output before deciding. No SDK, account or board required.

**Try the handoff.** Download the review kit before switching pairs. It includes the set 63 repair. In another copy you trust, review the same pair and choose **Verify a returned kit**. The unopened ZIP must match. The repair must also pass the checks. [Reproduce both decisions](tools/review-challenge/README.md).

**[Compare your own reports](tools/port-review/README.md)** or open the [offline tour](QNX-Hub-Guided-Tour.html), choose **Exit tour** and select **compare test results**. Add a third JUnit report to see whether the fix kept the earlier passes from both runs.

[Explore the marketplace](README.md#run-the-marketplace) · [Run the sensor codelab](docs/sensor-codelab.md) · [Contribute](CONTRIBUTING.md)

## Does this happen outside the sample?

In three published QNX runs of **180 libarchive utility tests**, the pass counts rose from **4 to 30 to 103**. Two passing tests failed in the middle run. The logs mention a temporary directory error. Both tests passed again in the third run. The other 44 failures and 33 skips still need attention.

[Inspect the six source lines](tools/port-review/README.md#three-runs-of-libarchive) · [Check two library upgrades](tools/port-review/RELEASES.md) · [Run the check in CI](tools/port-review/README.md#check-a-repair-in-ci)

Hub reads the published reports. These examples show what the checker finds in someone else's data. The project authors did not need to run Hub.

## Why did the LCD report success?

**All seven follow-up reads worked. Four programs still hid a failed close.** When the I²C service stopped, the library returned `-4`. The LCD program ignored it and exited `0`. A supervisor watching the exit code would see success.

[PR #13 by alejandro-publius](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/13) returns the cleanup error. The I²C changes in [PR #3 by Mohit242-bit](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/3) release the lock and clear the old descriptor. Hub combines them locally and checks the callers.

Open [QNX-Hub-Review.html](QNX-Hub-Review.html) **from disk** in a current browser. It replays recordings from QNX OS 8.0.0 x86_64 guests under QEMU with simulated I²C. No board, SDK or server required.

1. From **Pull request #13**, choose **View both library fixes**. Select **LCD 1602**. The program exits `0` even though cleanup failed. The test reads `73` from the replacement service.
2. Choose **View 4 caller fixes**. The LCD now exits `1` on failure. The test still reads `73`. **7/7** programs report the error and allow another read. Open **View logs** to check that a clean close still exits `0`.
3. Choose **View sensor patch** → **View Mac results**. All seven pass on the Mac, but the changed sensor lacks QNX evidence. Choose **View QNX results** to see the matching guest run, then **Download test kit** to pass it on.

[Recheck the kit offline](docs/quickstart.md#recheck-the-test-kit) · [Check your own patch](docs/patch-ci.md)

![QNX 8 guest with simulated I²C. Two library edits restore all seven reads. Three programs report the error. After four caller fixes all seven report it.](docs/review-result.svg)

## When the total goes up

With the same two library fixes, I compared all 120 pairs of 16 caller variants. In **28 of the 93 pairs with different totals**, the higher score lost at least one previous pass. All 27 tied pairs exchanged which programs passed. These are comparisons of controlled edits to seven samples. They do not estimate a failure rate in other projects.

| Recorded set | Programs passing | LCD after a failed close | Follow-up read by harness |
| --- | ---: | --- | ---: |
| 35 | 4/7 | Exits 1 and reports the failure | 73 |
| 59 | 6/7 | Exits 1 and reports the failure | 73 |
| 61 | 6/7 | Exits 0 and hides the failure | 73 |
| 63 | 7/7 | Exits 1 and reports the failure | 73 |

The [original lines](twins/bench/i2c/recovery/apps.txt#L500) for these four LCD failures are 500, 836, 864 and 892. Each clean control appears immediately above its failure line.

~~~sh
node tools/guest-proof/decision-audit.mjs
node tools/guest-proof/upstream.mjs
node scripts/verify-handoff.mjs --rising
~~~

The first command enumerates the decisions. The second separates the contributions from each pull request using three trials per library revision. The third rebuilds the offline kit, rejects a changed ZIP and a reversed pair, and reviews the repair in an empty folder. These are automated checks using recorded QNX data. No new guest starts.

## Verify the recording

From the extracted root on macOS or Linux, use Node.js 22.14+ and Git. The following checks run offline without a package install.

~~~sh
node tools/guest-proof/check.mjs
node tools/review-challenge/replay.mjs 35 61
~~~

The [first command](tools/guest-proof/README.md) reads four QNX console captures and checks 1,050 observations. A seven-program Mac pass still leaves the changed sensor without a matching QNX build. Strict review blocks it. Add the matching QNX recording and the patch passes. Change the failure limit or edit a recorded exit and the old result fails verification.

The [second command](tools/review-challenge/README.md) prints the original log lines behind your review. Replace `35 61` with `--audit` to check all 120 pairs of caller variants against three smaller QNX reruns. Testing only the next read would have accepted 32 of 64 edit sets. In 31 of those 32, at least one program hid a failure.

The [QNX recording](climate/verified/seven-qnx.json) comes from QNX OS 8.0.0 x86_64 under QEMU, built with QNX SDP 8.0 and `qcc -Vgcc_ntox86_64` (GCC 12.2.0). The [sample harness](twins/bench/i2c/recovery/application.c) sends real `devctl` requests to a [virtual resource manager](twins/bench/i2c/selection/bus.c). I²C data and delays are simulated. These checks verify recorded files and behavior under that configuration. They cannot establish physical timing or identify the operator.

[Audit the patch and logs](docs/combined-evidence.md) · [Build and run a new QNX guest test](twins/bench/i2c/checkout/README.md#run-a-new-qnx-comparison) · [Inspect the original 896 observations](twins/bench/i2c/recovery/README.md)

## Why check again after Make?

A build can be current while the recorded result belongs to older source. [GNU Make and Hub](tools/benchmark/README.md) selected the same 18 of 42 builds across six edits. In a separate sensor edit, Make rebuilt one program and had nothing left to do. All 14 host observations still matched. The previous QNX result no longer covered the changed sensor.

Run `node tools/benchmark/make-baseline.mjs` with GNU Make and GCC or Clang as `cc` to reproduce the comparison. The [timing study](tools/benchmark/README.md#timing-against-full-rebuilds) measures selective builds against rebuilding every program on one Mac. [Build inputs](docs/impact-trial.md) · [Replay every edit order](tools/orders/README.md)

A [different QNX driver](tools/field-transfer/README.md) changed which writes it accepted. Hub’s LCD request uses one register byte and one data byte. Two of six sampled Waterloo Robotics revisions would reject it. Four later MPU6050 setup calls use that same layout. Run `node tools/field-transfer/replay.mjs verify` to check the saved comparison. This tests source conditions only. The external driver did not run in Hub.

</details>

<details>
<summary>Driver restart · compare the two proposals and four caller repairs</summary>

**[PR #13 by alejandro-publius](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/13) changes one return value.** Three programs start reporting a failed close to their supervisor. None can read again. The I²C portion of [PR #3 by Mohit242-bit](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/3) restores the next read in all seven, but leaves the error hidden. Hub shows why both changes matter and identifies four callers that still need repairs.

![Recorded QNX 8 guest results. With both library changes all seven clients can read again, but only three report a failed close. Four caller repairs bring both checks to seven of seven.](docs/patch-impact.svg)

**Try your own patch.** Open the patch menu and choose **Open Git patch** for a unified diff against `4d3db29`. The reviewer hashes all tracked dependencies for each sample and reuses only matching results. A different LCD edit invalidates one result. A change to the shared library can invalidate all seven. The browser never runs uploaded code. See [the command-line and CI guide](docs/patch-ci.md).

**Look beyond the seven.** Two other programs use the library indirectly through MotorKit. Even after the PWM fix both still exited successfully on a failed close. A [checked cleanup call](twins/bench/motorkit/CHANGE.md) made both exit 1 on failure and 0 on clean runs. This separate [host experiment](twins/bench/motorkit/README.md) simulates I²C. The transfer traces stayed identical across five revisions.

~~~sh
node scripts/review-patch.mjs twins/bench/i2c/selection/library.patch
(cd twins/bench/i2c/recovery && node verify.mjs)
node twins/bench/motorkit/check.mjs --verify twins/bench/motorkit/host.json
~~~

Use Node.js 22.14 or later and Git. The MotorKit check also needs a POSIX C11 compiler. The [service restart experiment](twins/bench/i2c/recovery/README.md) used QNX OS 8.0.0 x86_64 under QEMU with the SDP 8.0 `qcc -Vgcc_ntox86_64` compiler and a virtual resource manager. Its 896 observations cover 64 local combinations on seven programs. A separate boot repeated the 88 distinct binary and condition pairs.

## Both proposals applied locally · 3 of 7 report the failure

The application should exit 1 on this fault. Every clean control should exit 0. The sample library should also permit another read after the driver exits. The test harness makes that read and expects 73 from the replacement service.

| Official sample at 4d3db29 | Exit with #3 | Exit with both | Smallest passing mask | Missing check |
| --- | ---: | ---: | ---: | --- |
| LCD 1602 | 0 | [0](twins/bench/i2c/recovery/apps.txt#L472) | 35 | [LCD caller, line 66](twins/bench/i2c/sources/program2.c#L66) |
| BH1750 light sensor | 0 | [0](twins/bench/i2c/recovery/apps.txt#L474) | 37 | [Light sensor caller, line 93](twins/bench/i2c/sources/program4.c#L93) |
| SHT3x sensor | 0 | [0](twins/bench/i2c/recovery/apps.txt#L476) | 41 | [Sensor caller, line 142](twins/bench/i2c/sources/program7.c#L142) |
| PCA9685 controller | 0 | [0](twins/bench/i2c/recovery/apps.txt#L478) | 49 | [Wrapper, line 119](twins/bench/i2c/sources/pca9685.c#L119) and its caller |
| 10K potentiometer | 0 | [1](twins/bench/i2c/recovery/apps.txt#L466) | 33 | Already checked |
| GG board | 0 | [1](twins/bench/i2c/recovery/apps.txt#L468) | 33 | Already checked |
| LED control | 0 | [1](twins/bench/i2c/recovery/apps.txt#L470) | 33 | Already checked |

[PR #3 by Mohit242-bit](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/3) clears the descriptor and releases the lock. [PR #13 by alejandro-publius](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/13) exposes the cleanup status. Hub combines the I²C changes locally. Masks add 32 for #3, 1 for #13 and 2, 4, 8 or 16 for each of the four caller changes above. Each minimum is unique among the 64 tested sets. No upstream merge is assumed.

![The seven applications and the three changes needed for LCD recovery](docs/samples.png)

### Reproduce the result

1. Open the view menu and choose **Seven samples**. Choose **Original**, **PR #3** and **Both PRs**. Select **LCD 1602** and remove any edit on the right. The evidence below the table comes from the guest log. Select **Restore edits** to get the passing version.
2. To test without an SDK, scroll to **Verify a saved run** and choose either guest. The [two-vCPU recording](twins/bench/i2c/recovery/evidence/two.json) and [four-vCPU recording under load](twins/bench/i2c/recovery/evidence/four.json) each match 88/88 observations including all 16 LCD rows. All 46 executable hashes match. This compares functional outcomes under two conditions. It makes no timing guarantee.
3. To try a new build, use **Download test kit**. Follow [the codelab](docs/find-a-fix.md) with a clean upstream checkout, Git, Node 22.14+, QNX SDP 8 and QEMU. The guest is QNX OS 8.0.0 x86_64, built with qcc -Vgcc_ntox86_64 and GCC 12.2.0. The Linux SDK builder ran in the private Mac-QNX setup. The standalone Linux launcher is provided for reproduction and has not been exercised end to end here.

The QNX resource manager at /dev/hub-i2c-test is a software device. Actual QNX processes handle devctl calls, exits, cleanup, the mutex check and the follow-up read. A fixed schedule compares 44 distinct application builds in two scenarios. Hub also checks the 896-row sweep for agreement among repeated builds. Reusing this reduction for a different toolchain, workload or target requires a new full sweep. Physical Raspberry Pi hardware and ARM64 runtime behavior remain unverified.

### Check both records from source

~~~sh
node twins/bench/i2c/recovery/challenge.mjs receipt twins/bench/i2c/recovery/evidence/two.json
node twins/bench/i2c/recovery/challenge.mjs receipt twins/bench/i2c/recovery/evidence/four.json
npm test
npm run check
~~~

A saved record contains the requested revision, client, target, compiler and workload, a build manifest, and the relevant serial lines. The reviewer compares executable hashes with a pinned build and validates the observer, source manifest and output rows. It records the two image hashes as supplied. A token prevents accidental reuse in a review session. The files do not authenticate their author or prove third-party adoption.

## The connection underneath it

The queue experiment relies on a working connection after a service restart. The **Find a fix** view isolates this prerequisite in seven Raspberry Pi sample programs. The **Wrapper** view follows an error from the library through a wrapper. The **Pulse trace** view demonstrates a separate timing case.

Select **Find a fix** to run the following exercise.

1. Under **Report and reconnect**, uncheck **Unlock and clear handle**. All seven apps still report the failure. Every follow-up read is skipped because a second thread finds the lock busy.
2. Choose **Restore changes**. Each process now reads 73 from a replacement QNX service. The original service supplied 42. The test performs the read after each sample returns and before its process exits. The patch does not automatically retry operations.
3. Choose **PCF8591** and add **PCA9685 controller**. Remove the wrapper change. Now the controller can read again, but it incorrectly exits zero on a failed close. A supervisor sees success.
4. Restore the minimum and choose **Download test kit**. Extract the kit and run `node selection/check.mjs`. Import `review.json` with **Open report**. The host measures app reporting. Follow-up reads come from QNX records for matching source only.
5. For the native comparison, click **Show all seven**, then **Open guest log**. Choose [focused.txt](twins/bench/i2c/recovery/focused.txt). Try a [fresh guest boot](twins/bench/i2c/recovery/README.md) to compare an independent measurement. The browser never executes imported code.

## What the two pull requests do

The original [Raspberry Pi samples](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/tree/4d3db29046f3a732508f976bcb94970326838aba) lose a cleanup error and can leave the bus mutex held. We can expose either problem while the other remains.

| Tested source | Apps reporting service loss | Successful test reads after service loss |
| --- | ---: | ---: |
| Original | 0/7 | 0/7 |
| [PR #3 by Mohit242-bit](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/3) alone | 0/7 | 7/7 |
| [Our PR #13](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/13) alone | 3/7 | 0/7 |
| Both PRs applied locally | 3/7 | 7/7 |
| Both plus four caller and wrapper changes | **7/7** | **7/7** |

All seven clean controls pass at each step. A zero in the last column means the guard skipped the read with the lock busy. The original public source and the two pull requests are pinned. The combined changes are local experiments. Neither upstream acceptance nor independent adoption is assumed.

The library and app outcomes come from distinct tests. [48 library checks](twins/bench/i2c/recovery/guest.txt) isolate the four revisions under four conditions with three repeats. [896 QNX app runs](twins/bench/i2c/recovery/apps.txt) cover all 64 combinations of six edit groups, seven samples and two service conditions. The selector finds the smallest number of groups meeting both requirements for each of 127 nonempty app selections. Each recommended group has a measured counterexample when removed.

## Can we reduce repeat work?

Within this fixed target, compiler and fixture, the 64 revisions share **44 distinct client binaries**. The [planner](twins/bench/i2c/recovery/focused.mjs) uses build inputs alone to pick one clean run and one service exit per binary. A second QNX boot ran those **88 cases**. All 45 binary hashes, including the service, matched across builds. The 88 rows predicted all 896 outcomes including exit code, error, lock, handle and retry result. That removes **808 repeated executions (90.2%)** in this matrix. It does not measure elapsed time or justify skipping timing tests.

The test uses QNX OS 8.0.0 x86_64 in QEMU and QNX SDP 8 with qcc. A virtual resource manager receives real devctl messages and acknowledges request counts. In the failure case it exits before cleanup. The client waits for that process, observes the actual failed close and checks the lock from a separate thread. The sample return becomes the process exit. The data and delays are modeled. The tests make no claims about physical bus behavior.

</details>

<details>
<summary>Sensor readings · isolate a checksum error and keep a regression test</summary>

## Keep the smallest test that catches a new bug

**Try the one-bit bug.** Open the downloaded [offline reviewer](QNX-Hub-Review.html#guards) and choose **Generate tests** from the view menu. Click **Test a new edit**, then **Add the missing test**. A three-test suite catches 12 deliberately faulty revisions but lets a checksum mistake through. A fourth case catches it. Download the C tests and run `make check`, then `make check SAMPLE=challenge.c` to see the failing bit.

**[Codelab · Catch a one-bit bug in a QNX sensor client](docs/sensor-codelab.md)** teaches the next step. Introduce an error in the other checksum, watch the four tests pass, then use the full scan to generate a fifth test. The examples use a QNX OS 8.0.0 x86_64 QEMU recording, simulated I²C and host builds of the edits. The minimum applies to the measured changes only.

~~~sh
node climate/guest.mjs recording
node scripts/export-guards.mjs tests.zip
unzip -q tests.zip -d sensor-tests
make -C sensor-tests check
~~~

Run in a fresh checkout with Node.js 22.14+, a C11 compiler, Make and unzip. For the complete local catalog, run `node hub.mjs serve` and open the address it prints. See the [build and target instructions](climate/README.md#on-a-configured-qnx-8-target) for a new SDP 8.0 run.

[Run the SHT31 case](QNX-Hub-Review.html#sensor) · [Check a C revision](climate/README.md) · [Investigate a missed write](QNX-Hub-Review.html#regression) · [Compare seven samples](QNX-Hub-Review.html#checkouts) · [Run the LCD checks](contribute/README.md) · [Test a checkout](twins/bench/i2c/checkout/README.md) · [Build the catalog](HUB-GUIDE.md)

## When a sensor keeps returning bad data

The sample prints a reading with a corrupted bit. [PR #4 by Mohit242-bit](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/4) rejects it. What should a supervisor see when no good data gets through? **Sensor data** runs the original, PR #4 and a proposal for supervised applications. The proposal exits with an error after three consecutive failures, while a good reading resets the counter.

On the home page, select **Replay sensor failure** under **Raspberry Pi hardware samples**. In the standalone reviewer, select **Sensor replay** from the view menu. Choose **Reduce to 3 readings**. Toggle **Restore reading 3** to see the repaired program switch from exit 1 to exit 0. Choose **Corrupt reading 3** to recover the failure, then **Download review kit**. A maintainer can run `node review.mjs` in the extracted kit to apply the patch to a fresh copy and compile it. Open the returned file with **Open result** to check the selection, patch and full suite. [Review instructions](climate/README.md#private-review) describe the evidence and its limits.

### Get a second developer’s test without a toolchain

Run `node scripts/private-review.mjs ../private-review` from this checkout. Use a new folder for each review. Include a saved case as the last argument to start with another input. No files leave your computer.

1. **Reviewer** opens **Start-Here.html** in a browser, picks three faults and saves **comparison.json**. This one page works offline. Only the third reading changes between tests. Both start with two bad readings and have two more faults scheduled after the third reading. A client that fails to reset its counter will stop too early in the recovery case.
2. **Maintainer** opens **QNX-Review-Desk.html**, chooses **Open result**, then selects the returned JSON. Switch between **Reading 3 fails** and **Reading 3 passes**. The comparison checks the request ID, inputs, patch, recording and all six program observations. Any assessment is self-reported.
3. **Keep both tests** downloads a C kit with this exact pair. Extract it and run `node review.mjs test comparison.json`. Add a trusted sample path to check a different revision. The included `pr4.c` illustrates the stricter policy catching silent failure.

The 64 pairs use 80 distinct six-reading inputs already measured on QNX. They are a subset of the suite below. A local rehearsal shows reproducibility. Independent use still requires an actual reviewer.

### Verified on QNX 8

Run `node scripts/verify-repeat.mjs` to compare [both QNX boots](climate/verified/repeat/README.md). All 89,259 sensor results agree byte for byte. This experiment tests measurement faults separately from service restarts.

On December 14, 2026, a QNX 8.0.0 x86_64 guest in QEMU ran 29,753 cases for each of three compiled clients. A host check decoded all 89,259 responses from serial and compared every byte with WebAssembly and the reference model. Each measurement uses simulated I²C input. The three-reading example is a local reduction of a recorded six-reading failure.

| QNX guest result | Original | PR #4 | Hub |
| --- | ---: | ---: | ---: |
| Damaged readings printed out of 14,112 | 14,112 | 0 | 0 |
| Persistent failures reported out of 12,800 | 0 | 0 | 12,800 |
| Early stops in 2,825 other sequences | 0 | 0 | 0 |
| Intact stale reading accepted | 1 | 1 | 1 |

Run `node climate/guest.mjs recording` to verify the [serial block](climate/verified/qnx-serial.txt.gz), [build manifest](climate/verified/qnx-build.sha256) and [result](climate/verified/qnx.json). Run `node climate/check.mjs verify climate/verified/qnx.json` for a fresh host cross-check. The recording covers the sample’s exit policy. Hardware timing and sensor freshness remain outside its scope.

### Running the full sensor suite in QNX 8

With the configured Mac-QNX environment and MAC_QNX set to its directory, run `node climate/guest.mjs qnx ../new-sensor-run`. On Linux, use a disposable SDK machine with an empty writable /vm and the prerequisites in [the guest instructions](lcd/README.md). Each run requires a new output directory. QEMU has networking disabled. The guest executes three x86-64 C clients against simulated I²C inputs. Only the inputs and programs are embedded. The host decodes all 56 bytes per outcome, checks the guest configuration, build manifest, source and boot ID, then compares every output to the reference and WebAssembly. Keep the directory private and run `node climate/guest.mjs verify ../new-sensor-run` to recheck it. The verified result.json can be opened in the sensor viewer. The serial logs are reproducible evidence and cannot authenticate a machine or operator. For a host-only rehearsal, use `node climate/guest.mjs rehearse ../new-host-run`.

### Additional host checks

~~~sh
node climate/check.mjs replay climate/example.json
node scripts/check-sensor-stack.mjs host ../sensor-results
node --test tests/sensor.test.mjs
~~~

The stack command creates a fresh sample tree, applies the combined local patch, checks the SHT3x C file against the policy, verifies its full scan, runs all seven service tests and writes JUnit results. Use **stage** instead of **host** to also prepare two separate target jobs. With an existing local [guest runner](twins/bench/i2c/checkout/README.md), **qnx** executes the seven-client service job. The [sensor job](climate/README.md) is built and collected separately. Both require configured QNX tools. The kit includes no guest or SDK.

Choose **View the recorded cleanup test** to open the earlier SHT3x QNX run at the relevant source and console lines. The library passes the error up in both recordings. The additional caller check is what changes the exit code in that experiment. This is separate from the three-reading policy.

To repeat the graphical checks with Playwright and both browser engines installed, run `node scripts/journey-browser.cjs`. For a clean local handoff rehearsal with jsdom, run `node scripts/sensor-handoff-dom.cjs`. For local interaction tests with jsdom available, run **node scripts/sensor-dom.cjs** and **node --experimental-vm-modules scripts/marketplace-dom.cjs**. The latter directly calls the server’s read handlers in memory. It tests marketplace search, target filters and export without opening a port.

Use `node scripts/review-nav-dom.cjs` to test keyboard access, switching panels and returning to an evidence record. Run `node --experimental-vm-modules scripts/project-dom.cjs` to exercise version selection, saved workflows, host previews, target bundles and change review using temporary run history. These interaction checks use jsdom. The host previews need a C compiler and Bash.

</details>

<details>
<summary>LCD Playground · find a missed write or a regression hidden by a tie</summary>

## What broke while the pass count stayed the same?

[Try the comparison first](QNX-Hub-Challenge.html) · [Open Compare offline](QNX-Hub-Review.html#compare) · [Check the native evidence](twins/bench/i2c/recovery/README.md) · [Test your own LCD patch](contribute/README.md)

Both candidate builds pass **four of seven** programs after a service restart. The second gains error reporting on the BH1750 and silently loses it on the LCD. Select the LCD row, expand **View measurements**, then choose **Compare fix**. Adding only the LCD caller edit preserves both fixes. Five programs now pass. The two remaining callers have separate edits.

This comparison uses 896 recorded QNX OS 8.0.0 x86_64 QEMU observations. The edits combine the pinned library proposals with controlled caller variants. With both library changes fixed, 16 caller combinations produce 120 unordered pairs. All 27 ties in that set cover different samples. The comparison checks both reporting and recovery separately even if a sample fails overall.

The **LCD writes** view runs two deliberately flawed C programs locally. Each passes 12,992 of 15,590 simulated cases. A per-input comparison detects **2,598 new failures** and **2,598 fixes**. Use the host CLI to check trusted patches, export JUnit and reopen the scans without sharing source code.

## Run the Playground

[Run the LCD sample offline](QNX-Hub-Review.html#play) · [Inspect the C adapter](playground/device.c) · [Rebuild and return a result](playground/README.md)

A failure on write 44 leaves a client that only checks cleanup sending 7,750 more writes. Another version returns an error but still sends them. The repair stops at write 44 and cleans up once. Select any of 7,794 transfers to run the comparison, or choose **Missed check** and start the full scan to expose a missed check in one of the six transfers. The latter is a controlled regression.

The eight C programs run in the browser through WebAssembly with simulated I²C transfers. The page shows recorded QNX guest observations separately. **Save replay** creates a self-contained copy that reruns the selected case. **Download test kit** includes the upstream patch and a reproducible host test. Rebuild both clients and select **Open case or report** to check the source hashes and all eight trials.

## Test a fix

1. A deliberately unchecked transfer passes eight QNX guest cases in the initial LCD example. Run the host scan across all 7,794 writes. It catches **1,299 failing positions**. Inspect write 4 and compare the two saved QNX runs. After the repair, later writes fall from 7,790 to zero and the app reports failure. All eight retest cases pass.
2. Open **Seven samples**. The two proposed library changes leave four of seven clients reporting success on a failed close. Client fixes move the result from **3/7 to 7/7**. Inspect a row to see its changed inputs and both observations. Choose **Save review** for a Markdown comparison.
3. Download either kit, run it against trusted code, and return the JSON files through **Open reports**. A source change removes the corresponding match to archived QNX inputs, even when the new host run passes. Verify any returned record against your source before using it.

The LCD example is a controlled regression. The seven-sample case uses the upstream applications at the pinned revision below. Host transfers are simulated. The archived QNX guest used a virtual service. The [separate seven-program guest run](docs/combined-evidence.md) covers the revised SHT3x client alongside the other six programs. No physical timing or third-party use is inferred.

## When the write itself fails

[Try the LCD replay](QNX-Hub-Review.html#writes) · [Run the write exercise](lcd/README.md) · [Inspect the returned case](lcd/examples/write194.json)

Catching cleanup is only the first step. At write 44 the virtual I²C service rejects an enable pulse. The application can signal failure and still send another **7,750 writes**. Open the local reviewer, choose the LCD replay and compare the same error across three implementations.

| LCD implementation | Exit | Total write attempts | Later writes | Cleanup attempts |
| --- | ---: | ---: | ---: | ---: |
| Check cleanup only | 0 | 7,794 | 7,750 | 1 |
| Remember the error until the end | 1 | 7,794 | 7,750 | 1 |
| Stop and propagate the error | 1 | 44 | **0** | 1 |

Open the raw [two-CPU guest rows](lcd/evidence/qnx2.txt#L33-L35) and [four-CPU guest rows](lcd/evidence/qnx4.txt#L72-L74). The QNX service counted the attempts independently. Together these two boots cover 168 trials with 28 distinct single-write injection positions and control scenarios. The application-level double covers **all 7,794 positions** plus four controls per client. All 23,394 application rows match byte for byte between a host run and a separate QNX x86_64 guest. The ARM64 test programs were built only.

Try position 194, outside that service set. Export the patch and test. The kit can compile your own trusted LCD source on the host or run a 12-row QNX case with the three supplied clients. The source folder includes a [saved return](lcd/examples/write194.json) from that new case. Use Open result on a fresh page to check it without a toolchain.

~~~sh
node lcd/evidence.mjs
node lcd/run.mjs --sweep
node lcd/run.mjs --at 194 --out lcd-result.json
~~~

![The returned LCD test at write 194](docs/lcd-result.png)

</details>

<details>
<summary>Queues · recover a job across process exits and lost replies</summary>

## What happens when a queue process exits?


**Did my order survive?** A queue process stops twice. The same packing order produces zero tickets, two tickets or one. The difference is where the receiver saves the ID.

[Open the offline reviewer](QNX-Hub-Review.html) · [Run the recovery exercise](continuity/README.md) · [Build the catalog](HUB-GUIDE.md) · [Contribute](CONTRIBUTING.md)

![QNX job queue recovery, with the number of failed trials for each design](docs/recovery.png)

QNX Hub is a Git-backed catalog where a developer can share a reproducible failure, test a change and return a case another developer can open without an SDK. The recovery experiment is built for developers maintaining QNX services. The client, worker processes and on-disk observations run inside QNX 8. The job record stands for queued work at a virtual packing station.

### Try the queue experiment

1. Open **QNX-Hub-Review.html** in a browser and choose **Recovery**. Download the file first if your source host shows HTML text. The opening view runs offline.
2. Select **No fault** and see all three versions pass. Select **Both failures → Replay exits**. A partial record is discarded. The next worker exits after it saves the work. Only one design keeps exactly one job through both failures.
3. Choose **Duplicate**. Under **View process logs**, compare the worker PIDs and counts. Click **Save replay** to take this exact selection to another computer.
4. Select **View test steps**, then **Download test kit**. A teammate can return recovery.json or a single-file offline replay. An edited header gets its own identifier. Only the native recordings establish the QNX results.

## The controlled experiment

| Receiver design | Missing | Duplicate | Correct job and all controls |
|---|---:|---:|---:|
| Save the ID before the work | 42 | 0 | 43 / 85 |
| Save the ID after the work | 0 | 35 | 50 / 85 |
| Recover the ID from the work record | 0 | 0 | **85 / 85** |

Each column in the image is a different scheduled sequence, with up to three controlled exits followed by a reply. Both [boot 1](continuity/native.txt) and [boot 2](continuity/reverse.txt) ran all 255 trials on QNX OS 8.0.0 x86_64 QEMU. In the second boot we reversed the trial order, changed order 42 to 137 and reduced virtual CPUs from two to one. The executable SHA-256 is the same. These are controlled outcomes, not probabilities.

Read [trial.c](continuity/trial.c) from `exchange` to see ChannelCreate, ConnectAttach, MsgSend, MsgReceive and MsgReply. Every attempt starts a new process. The single-writer temporary file survives process exit. A short final record is trimmed. A malformed full record fails the check. A prior order, conflicting payload and distinct later order catch shortcuts that might look like a fix. The scope excludes concurrent writers, power loss, physical fulfillment and timing guarantees.

## Reproduce locally

Use macOS or Linux, Node.js 22.14+, Git and a C11 compiler named cc. Start in the source root. These commands use a fresh directory for each result.

~~~sh
node continuity/verify.mjs
mkdir baseline regression
(cd baseline && node ../continuity/check.mjs)
(cd regression && node ../continuity/check.mjs --candidate ../continuity/late.h)
~~~

The last command intentionally exits 1 and saves JSON and JUnit reports. Load `regression/recovery.json` under **Open report or log** in the reviewer. The earliest duplicate is QC. Reproduce that case in a fresh directory with `--case QC`. Exit 0 means the candidate passed. Exit 2 indicates a setup or data error. Only compile trusted code. Host worker communication uses pipes.

For a fresh guest run, use QNX SDP 8, `qcc -Vgcc_ntox86_64` and QEMU. [Follow the target instructions](continuity/README.md#5-repeat-on-qnx-8). The [test suite](tests/continuity.test.mjs) also extracts the same kit that the browser downloads. Run `node scripts/recovery-browser.cjs` with Playwright, Chromium and WebKit for the offline handoff checks.

## Where the problem started

The **Job queue** view asks what happens if a QNX I²C service stops while a different process still remembers accepted orders. The **Recovery** view above asks what happens if the queue process itself stops. The former uses the QNX Raspberry Pi sample library. The latter uses a direct QNX message and a file of work records. They are separate experiments.

[Three-minute interactive lesson](QNX-Retry-Lab.html) · [Original queue exercise](twins/bench/i2c/queue/README.md) · [I²C patch finder](docs/find-a-fix.md)

### Try the original Job queue experiment

1. **Retry the write.** In both trials the I²C write returned −3. The service exited before accepting the order in one trial and after accepting it in the other. A blind retry creates one ticket on the left and two on the right.
2. **Check the order ID.** The client reuses the original key. The queue checks its in-memory history before accepting a job. Both clients receive a reply and both queues contain one job.
3. **Erase history.** The extra ticket comes back. Next, compare AAA with BBB in the grid. Three lost replies can hide either a completed job or a missing one. The client must surface uncertainty.
4. **Return a result.** Choose **Download test kit**. Extract it and run `node check.mjs` with Node 22.14+, Git and a C11 compiler on macOS or Linux. Select **Open report or log** in another browser and choose `review.json`. To check a trusted local edit, follow **Test your own C change**.

## I²C service results

| Policy | Sequences with duplicates out of 15 | One confirmed job when a reply is available within 3 attempts | No reply to the client |
| --- | ---: | ---: | ---: |
| Stop on error | 0 | 1/7 | 14/15 |
| Retry every failed write | 8 | 3/7 | 8/15 |
| Check IDs but use a new one each time | 8 | 3/7 | 8/15 |
| Keep the ID and remember accepted jobs | **0** | **7/7** | **8/15** |
| Keep the ID and clear history at service exit | 8 | 3/7 | 8/15 |

These are counts on a bounded set of test paths. They measure neither field incidence nor throughput. On one path the service always stops before acceptance. Even the guarded policy cannot enqueue that order.

**Target.** QNX OS 8.0.0 x86_64 under QEMU, built with QNX SDP 8 and qcc. The [client](twins/bench/i2c/queue/client.c) uses the sample library to send a real I²C devctl. The [resource manager](twins/bench/i2c/queue/service.c) exits on either side of a MsgSend to a separate queue process. The queue increments a counter for each accepted job. Tickets illustrate that counter. The setup uses no physical printer. The queue itself stays alive and serializes admission. It has no persistent storage.

**Reproduction.** [Boot 1](twins/bench/i2c/queue/native.txt) exercised five policies across fifteen sequences. [Boot 2](twins/bench/i2c/queue/repeat.txt) changed the order number, reversed the sequence order and used one virtual CPU instead of two. All 75 outcomes agreed after normalizing job IDs. The portable exercise separately rebuilt the before and after policies and enumerated 240 IDs × 15 sequences per version.

~~~sh
node twins/bench/i2c/queue/verify.mjs
node twins/bench/i2c/queue/check.mjs
node twins/bench/i2c/queue/gate.mjs
~~~

Run the last two commands from a fresh working directory using absolute paths if you already have reports. They preserve earlier output. A failing policy returns exit 1 with the first counterexample. An invalid input returns 2. Only run local C code you trust. A matching file checks consistency, not authorship. See the [codelab](twins/bench/i2c/queue/README.md) for clean guest runs and failure controls.

</details>

<details>
<summary>Earlier cleanup studies · reproduce the wrapper and reporting checks</summary>

## Reporting-only comparison

The **Report errors** option isolates the exit path with the earlier preclosed-handle experiment. For the three PCF8591 programs, PR #13 alone is sufficient to report the error. The controller requires the checked PCA9685 wrapper too. This comparison uses five edit groups and has its own source manifest.

- **x86_64 execution.** The [client](twins/bench/i2c/selection/client.c) compiles the full public I²C implementation into the sample test. The sample sends real devctl requests through QNX to a separate [resource manager](twins/bench/i2c/selection/bus.c). It receives a transfer count from the service before cleanup. An already closed test descriptor produces a real EBADF. The fault and control run in separate processes.
- **448 guest runs.** The [recording](twins/bench/i2c/selection/guest.txt) covers 32 combinations × seven programs × two close cases in QNX 8.0.0 on QEMU. The client and server agreed on 500,544 requests. The LCD loop alone accounts for 498,816. These counts describe workload, not independent bugs or performance. Device data and delay behavior are simulated. No physical bus is opened.
- **Host comparison.** Two host modes reproduced the same cleanup and application outcomes, with 896 observations on macOS arm64. This comparison uses extracted helpers and simulated transfers, locks and delays. Only the native guest exercises the resource manager.
- **ARM64 builds.** QNX SDP 8 cross-compiled the 22 distinct application binaries and one resource manager for aarch64le. [Build hashes](twins/bench/i2c/selection/arm.sha256) are available. No ARM64 guest run is claimed.

The [five-minute patch exercise](docs/find-a-fix.md) includes a regression exercise. See [native reproduction](twins/bench/i2c/selection/selection.md), [guest input manifest](twins/bench/i2c/selection/inputs.sha256) and [x86_64 build hashes](twins/bench/i2c/selection/build.sha256). Recordings support inspection and internal consistency checks. They cannot authenticate their author.

## Run locally

Use Node 22.14+, Git, Bash, unzip and a C11 compiler named cc on macOS or Linux. No package install is needed. The browser can open recorded evidence without an SDK. QNX SDP 8 is needed for fresh guest runs.

~~~sh
node twins/bench/i2c/recovery/verify.mjs
node twins/bench/i2c/selection/verify.mjs
node twins/bench/i2c/selection/check.mjs
node trace/tests/qnx.mjs
npm start
~~~

Open the [catalog](http://127.0.0.1:4173/) or [patch finder](http://127.0.0.1:4173/select.html). The check command writes `review.json` into the current directory and refuses to overwrite an earlier report. With no kit selection it checks reporting in all seven programs. To rerun the entire host sweep, use `node twins/bench/i2c/selection/sweep.mjs fresh.json` and then `node twins/bench/i2c/selection/verify.mjs fresh.json`.

## Separate six-revision replay in Wrapper

This older study includes [PR #3](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/3), a recovery proposal by Mohit242-bit, and uses a simulated bus. It explains how we isolated the wrapper error. Its 168 recorded rows are separate from the 448 runs above. Follow [the wrapper exercise](docs/keep-the-test.md) to test a later regression.

| QNX 8.0.0 guest revision | Programs reporting a forced OS close error | Clean exits |
| --- | ---: | ---: |
| Original sources | 0/7 | 7/7 |
| PR #3 recovery change | 0/7 | 7/7 |
| Recovery and library return fix | 3/7 | 7/7 |
| Recovery and application edits only | 0/7 | 7/7 |
| Recovery, library and direct callers | 6/7 | 7/7 |
| All of the above plus checked wrapper | **7/7** | **7/7** |

Each of the six revisions ran seven programs in two modes, each with and without the fault. **All 168 guest observations matched the host.** One mode simulated the close. The other used a private OS descriptor for /dev/null. Both simulated the I²C bus, locks and timing. The review policy requires a nonzero process exit on failed cleanup. A maintainer can decide whether that policy fits their program.

The [three patch files](twins/bench/i2c/README.md) were also checked directly on the 11 selected files from upstream `4d3db29` without the PR #3 recovery changes. The [host reports](docs/checkouts) show 0, 12 and 14 reported errors out of 14 across both modes. All 14 clean controls passed at each stage. The library change is in PR #13. Caller and wrapper changes remain local.

</details>

<details>
<summary>Pulse trace · investigate a warning on the wrong request</summary>

## A second case in Pulse trace

A receiver may hold a low-priority notification while a new request reuses the same small identifier. The [C probe](trace/capture/transport.c) sends and receives pulses through QNX channels. Hub aligns kernel communication events with application decisions. A developer can see which pulse arrived, which request was active and why the application raised the wrong warning.

Two QNX 8.0.0 x86_64 QEMU guests, one with one virtual CPU and one with two, each ran **640,512 scripted cases per policy**. Keeping tags reserved through the check reduced false alerts from **2,584 to 0** and kept **449,432 required alerts** per guest. Two additional boots captured focused traces. The count describes the bounded workload. It says nothing about field failure rates or hardware timing.

To produce new recordings, use QNX SDP 8.0 and `qcc -Vgcc_ntox86_64` for an x86_64 QEMU guest. Follow the [I²C build and run guide](twins/bench/i2c/README.md#qnx-8-guest-path) and [pulse guide](trace/README.md#run-the-c-sweep-on-a-configured-qnx-guest). SDKs, licenses and system images are external.

</details>

## Share a test

Hub is a Git-backed catalog. A developer can find a workflow, fork it and return a versioned change with a test report. Run `node scripts/handoff.mjs` for a local rehearsal in three checkouts. For a real sample checkout, the [handoff exercise](docs/keep-the-test.md) shows how to test a revision and hand back the result. Sharing is manual.

Run `npm test` for the suite, `npm run check` to check the registry and `node scripts/build-review.mjs` to rebuild the offline page. The optional [browser checks](scripts/review-browser.cjs) require Playwright with Chromium or WebKit.

QNX Hub is an independent developer tool. [MIT](LICENSE) covers Hub code. The [original sample notices](twins/bench/i2c/README.md#sources-and-notices) and [Apache 2.0 terms](twins/bench/i2c/Apache-2.0.txt) remain with the public samples. Other included material retains its own notices.

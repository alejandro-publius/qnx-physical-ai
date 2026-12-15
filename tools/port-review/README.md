# Compare test results

A passing total can improve while a working program breaks. Hub keeps the test names, both outcomes and the checks that still need attention together.

## Try the recorded example

From the source root start `node hub.mjs serve` with Node.js 22.14 or newer and open the address it prints. Or open [the guided tour](../../QNX-Hub-Guided-Tour.html) from disk and choose **Exit tour** on the first screen. Select **compare test results** on the home page, then **QNX sample**.

1. Compare sets **35 → 61**. The pass count rises from four to six. Three programs start reporting an I²C error. LCD 1602 stops reporting it.
2. Choose **Review the patch and logs**. Inspect the lines for LCD 1602, then select the program that regressed. The clean control exits zero. After the service stops, the program should exit one. Both follow-up reads return 73.
3. Open set **63**. All seven programs now report the failure. The [review kit](../review-challenge/README.md) includes a repair and its evidence. Verify the unopened ZIP against the intended pair in your trusted copy.

The three XML files are conversions of archived QNX 8.0.0 x86_64 guest data from QEMU with simulated I²C. The harness tries the follow-up read after the sample returns. This exercise does not boot a guest, measure physical hardware or identify the sender.

## Check your own project

Choose **Your files** and select two JUnit XML reports for the same test suite. The files stay in the page. If you use CTest, you can record each run in your own configured build directory with the following command.

```sh
ctest --output-junit results.xml
```

Keep both files. To try the importer with a known pair, choose [set 35](../guest-proof/junit/set-35.xml) and [set 61](../guest-proof/junit/set-61.xml). The second report should show one lost pass and three gains. Add [set 63](../guest-proof/junit/set-63.xml) under **Rerun**. The LCD now reports the error and all three gains remain. Try set 35 in the third field. The LCD passes again, but three other passes disappear.

Hub pairs exact case names, including the class when distinct. Missing tests stay separate from observed failures. A skipped result cannot preserve a pass. The importer accepts a subset of unnamespaced JUnit XML with explicit test cases, consistent totals when supplied, unique identities and no DTD. It rejects unsupported vendor extensions. Each file can contain up to 5,000 cases and 2 MiB of UTF-8. A class and name together can use up to 240 UTF-16 units.

Test names and outcomes may contain private information. Review them before sharing the JSON. The comparison leaves out console logs, test output, filenames and stack traces. XML alone cannot establish hardware identity or authorize a release.

## Check a repair in CI

In **Your files**, expand **Run this check in CI** and select **Download CI kit**. It contains the checker, license, instructions and three example reports. The download never includes reports you open. From the full source root on macOS or Linux, use Node.js 22.14 or later and Python 3. No package installation is required.

```sh
dir=tools/guest-proof/junit
node tools/port-review/gate.mjs "$dir/set-35.xml" "$dir/set-61.xml"
```

Expect exit 1. The higher count hides a lost pass for LCD 1602. Check the repair against **both** earlier sets.

```sh
dir=tools/guest-proof/junit
node tools/port-review/gate.mjs "$dir/set-35.xml" "$dir/set-61.xml" --rerun "$dir/set-63.xml"
```

Expect exit 0. Every earlier pass was confirmed. Add `--json` for machine-readable output. Exit 2 means Hub cannot decide, including duplicate names, inconsistent totals or a baseline with no passes. Use the same target and stable names throughout. A class plus a test and a plain test with the same visible label can represent different tests. Hub rejects an ambiguous match.

**Keep the suite’s own exit code.** A newly added test can fail even if every earlier pass survives. The [CI kit instructions](GATE.md#add-the-check-to-ci) show how to keep both outcomes. The kit puts the three XML files at its root.

## Three runs of libarchive

Choose **Public projects** and **PortPilot · libarchive across three runs**. All 180 utility test names appear in the same order under QNX OS 8.0.0 x86_64. The first log also contains 957 core tests excluded from this comparison. The later runs focus on the utilities.

| Utility test | First | Second | Third |
| --- | --- | --- | --- |
| bsdcpio_test_owner_parse | [Pass](https://github.com/HyunsikParker/portpilot/blob/9cd300a15c7e2624b55af4748982378f6f360bc9/results/serial_x86_64_final1.log#L6311) | [Fail](https://github.com/HyunsikParker/portpilot/blob/9cd300a15c7e2624b55af4748982378f6f360bc9/results/serial_x86_64_final2.log#L1232-L1239) | [Pass](https://github.com/HyunsikParker/portpilot/blob/9cd300a15c7e2624b55af4748982378f6f360bc9/results/serial_x86_64_final3.log#L1623) |
| bsdunzip_test_not_exist | [Pass](https://github.com/HyunsikParker/portpilot/blob/9cd300a15c7e2624b55af4748982378f6f360bc9/results/serial_x86_64_final1.log#L6393) | [Fail](https://github.com/HyunsikParker/portpilot/blob/9cd300a15c7e2624b55af4748982378f6f360bc9/results/serial_x86_64_final2.log#L1288-L1295) | [Pass](https://github.com/HyunsikParker/portpilot/blob/9cd300a15c7e2624b55af4748982378f6f360bc9/results/serial_x86_64_final3.log#L1646) |
| All utility tests | 4 passed, 135 failed, 41 skipped | 30 passed, 141 failed, 9 skipped | 103 passed, 44 failed, 33 skipped |

The middle run added 28 passes and lost two. Both failure logs mention errors creating temporary directories. The developer [added cleanup and a free-space check](https://github.com/HyunsikParker/portpilot/commit/298f0202f9b157680a1859db3c312bc7de910d1f) for the persistent guest. The third run kept all 32 tests that had passed in either earlier run. The reports alone cannot isolate a cause. Record free space and repeat with identical binaries and fixtures in a fresh guest.

For an upgrade, select **libjpeg-turbo** or **libxml2**. Hub compares the original JUnit files with their CTest logs. Under the comparison, two new Hub boots show what happened when we ran the earlier JPEG image and the XML thread group on QNX. [Inspect the source changes](RELEASES.md) or [repeat the builds and check your own results](retest/README.md).

The first command below checks the offline data. The second reads eleven pinned public files on GitHub without executing any code from them. It checks each SHA-256, reconstructs results and line numbers, then compares the entire derived module. An offline source audit can replace `--fetch` with the root directory containing the paths in [history-pins.json](history-pins.json).

```sh
node tools/port-review/history.mjs --check
node tools/port-review/history.mjs --fetch
```

## Compare results from public projects

Choose **qnx-porter and PortPilot · 9 libraries** under **Public projects** to see the programs for which exactly one project recorded a pass. The source table and run selection come from [qnx-porter](https://github.com/thegoodengineers/qnx-porter/tree/8e3ba5784faf392b9f3e978c79a5d07512dad7fb) and [PortPilot](https://github.com/HyunsikParker/portpilot/tree/9cd300a15c7e2624b55af4748982378f6f360bc9). They independently published observations. Neither project has tested or endorsed Hub to our knowledge.

Filter to **json-c**. The two logs share 28 names for the same release tag. [One reports a pass](https://github.com/thegoodengineers/qnx-porter/blob/8e3ba5784faf392b9f3e978c79a5d07512dad7fb/ports/json-c/logs/tests.log#L29) and [one a failure](https://github.com/HyunsikParker/portpilot/blob/9cd300a15c7e2624b55af4748982378f6f360bc9/results/serial_x86_64_final2.log#L54-L59) for `test_json_patch`. One [test change](https://github.com/thegoodengineers/qnx-porter/blob/8e3ba5784faf392b9f3e978c79a5d07512dad7fb/ports/json-c/qnx.patch) guards three diagnostic print arguments. The other [recipe](https://github.com/HyunsikParker/portpilot/blob/9cd300a15c7e2624b55af4748982378f6f360bc9/ports/json-c/recipe.json) lists no patch. The observations alone cannot explain the difference.

Select **Download retest plan**. The plan contains just the conflicting programs in the current filter. Keep the input files, SDK, image and build options fixed and change one factor at a time. Capture the underlying program exit and the output comparison separately. A match to the prepared plan establishes what was requested. It does not establish that anyone has rerun it.

```sh
node tools/port-review/plan.mjs --library json-c > recheck.json
node tools/port-review/plan.mjs --check recheck.json
```

## Reproduce the comparison

Across nine matching tags the archived logs share 422 named programs. Of these, 389 passed in both, 22 passed in neither and 11 passed in one. One more wolfSSL program appears only in PortPilot. Tests and settings can differ even for the same name. These counts do not rank the projects or establish compatible builds.

The snapshot contains derived observations and file digests. See [how to check the 25 original files](IMPORT.md) locally or fetch the pinned revisions. Source links open GitHub. The comparison works offline after you open the packaged page.

Run the following checks from the source root. Regenerate the XML before rebuilding the browser data if a trusted recording changes.

```sh
node tools/guest-proof/decision-audit.mjs
node tools/guest-proof/export-junit.mjs --check
node tools/port-review/build.mjs --check
node --test tools/port-review/*.test.mjs
```

The browser tests also use [the portable build dependencies](../tour/README.md). With those dependencies available on `NODE_PATH`, run `node --test tools/port-review/*.test.cjs`. To include changed browser modules in an offline build, follow the [tour rebuild steps](../tour/README.md).

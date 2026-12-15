# Review an I²C change before a QNX rerun

Which programs will notice a changed cleanup result? Hub checks the exact source inputs for seven QNX Raspberry Pi samples against 44 recorded builds from QNX OS 8.0.0 x86_64 in QEMU. Each build has a clean close and a service failure. The 896 program observations include repeats across 64 combinations of edits.

This is an offline lookup. It needs Node.js 22.14+ and Git. It reads the candidate as data and never compiles or executes it. Git is used to check a bundled reference patch in a temporary directory. The review does not write to either source tree.

## Recheck a downloaded review

Extract the test kit into a new directory. For a trusted kit that contains `handoff.json`, run the following command from that directory.

~~~sh
node scripts/review-patch.mjs --recheck
~~~

The command rebuilds the comparison from the pinned sources, checks the harness and candidate digests and verifies any attached `returned.json`. It recalculates the decision under the strict policy. The text in `review.md` has no effect on the result.

Hub can reconstruct the bundled examples. For a private revision, it leaves out your source and headers. Supply the same local checkout or patch as an extra argument, for example `node scripts/review-patch.mjs --recheck ./my-change.diff`. A different source, absent result, or changed test record makes the check exit 2. A valid test can still exit 1 if QNX evidence is missing or a program failed. Exit 0 requires all seven programs to pass.

A kit with an attached result contains observations, platform metadata and file hashes. Clear the result before downloading to omit those observations. Check the origin of any kit before running its scripts. File consistency alone cannot establish who made a recording.

Use `--brief` with a normal patch review for the compact table used in the demo. The failed-close row shows the library status, process exit, and read from the replacement service. Hub counts a program as passing only if its clean control also passes.

## Start with the one-line fix

From the downloaded seven-sample kit, run these commands in the extracted root.

~~~sh
node scripts/review-patch.mjs selection/library.patch
node scripts/review-patch.mjs recovery/pair.patch --base selection/library.patch
~~~

For a full QNX Hub checkout, the equivalent commands are below.

~~~sh
node scripts/review-patch.mjs twins/bench/i2c/selection/library.patch
node scripts/review-patch.mjs twins/bench/i2c/recovery/pair.patch --base twins/bench/i2c/selection/library.patch
~~~

| Revision | Report the failed close | Recover on the new service | Pass both and the control |
| --- | ---: | ---: | ---: |
| Original sample set | 0/7 | 0/7 | 0/7 |
| [PR #13](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/13) | 3/7 | 0/7 | 0/7 |
| PR #13 plus the I²C part of [PR #3](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/pull/3) | 3/7 | 7/7 | 3/7 |

The 10K potentiometer, GG board and LED control samples already check the library’s return code. The one-line edit lets all three PCF8591 clients report the failure. Recovery requires the next thread to find a released mutex, a cleared descriptor and value 73 on the replacement service. The second proposal restores that behavior. Four caller paths still need changes. These are recorded local combinations of proposals. A match does not establish upstream acceptance.

## Check a proposed change

Supply two sample checkout directories at the root containing `common/rpi_i2c`. The baseline defaults to [4d3db29](https://github.com/qnx/Raspberry-Pi-Hardware-Component-Samples/tree/4d3db29046f3a732508f976bcb94970326838aba). Both report files must be new.

~~~sh
node scripts/review-patch.mjs /path/to/candidate --base /path/to/before \
  --markdown review.md --json review.json
~~~

Either input can also be a unified text patch up to 256 KiB. **Each diff applies independently to the same pinned original.** For instance, in a sample checkout with the desired proposal at HEAD, extract just the library change as follows.

~~~sh
git diff --no-ext-diff --no-textconv 4d3db29046f3a732508f976bcb94970326838aba HEAD -- common/rpi_i2c/rpi_i2c.c > library-only.diff
~~~

Review that file with `node scripts/review-patch.mjs /path/to/library-only.diff`. PR #3 also touches SPI. A diff containing files outside the eleven monitored I²C inputs is rejected. The file filter above intentionally excludes any other changes. Use checkout inputs to review all eleven paths together. Other files, compiler flags, deployment settings and physical timing remain outside this check.

| Exit | Meaning |
| --- | --- |
| 0 | No check was lost and both sides have enough QNX evidence. Existing defects can remain. Add `--strict` to require seven passing programs. |
| 1 | A check regressed, evidence is missing, a supplied rerun failed, or strict mode has outstanding failures. The reports are still written. |
| 2 | Invalid input, unavailable report destination, conflicting evidence or verification error. |

Check individual rows even when the totals tie. A loss on the LCD blocks a change that gains a passing light sensor. If an input changes by one byte, every dependent program without an exact match needs a new target run. The CLI preserves evidence for other programs. The JSON includes source and binary digests plus both raw observations for each matched build. A source match supports the recorded test configuration only.

## Attach a rerun to the exact candidate

Try this exercise in either the downloaded kit or a full Hub checkout. It needs a C11 compiler named `cc`. The first command compiles seven bundled sample clients with a small change to the LCD caller. The second only inspects the result.

~~~sh
node scripts/return-example.mjs practice
review_exit=0
node scripts/review-patch.mjs practice/change.patch --result practice/result.json \
  --markdown practice/review.md --json practice/review.json || review_exit=$?
test "$review_exit" -eq 1
~~~

The host passes **7 of 7**. Only **6 of 7** programs still match recorded QNX inputs. Even a passing host result leaves the new LCD build unverified on QNX, so the review exits 1. The Markdown separates the rerun from the archive. In JSON, compare `result.passed` with `after.known`. The result also records the reported platform, guest flag, candidate source digest, SHA-256 of the verified record data and failing program names.

For your own change, run the checkout test separately on a trusted copy of the proposed tree. In the kit use `node checkout/check.mjs test /path/to/candidate host.json`. In the full repository, use `node twins/bench/i2c/checkout/check.mjs test /path/to/candidate host.json`. From the same directory run `node scripts/review-patch.mjs /path/to/candidate --result host.json`. For a configured QNX target, supply the checkout runner’s `result.json` instead. Keep the review and the runner on the same kit version.

The review checks the record checksum, harness, all eleven source inputs, controls and measured outcomes. A matching seven-of-seven QNX run can cover missing candidate builds. The archive counts stay unchanged. A host result can never turn a blocked review into a pass. Any failing rerun blocks the review. A mismatched or contradictory record is rejected before writing the reports.

Use a result from a runner you trust. The checks establish consistency and cannot authenticate who operated the machine. Keep the result file within 32 KiB. Avoid granting a gate exception based on a receipt supplied by an untrusted contributor.

## Use an accepted revision as the next baseline

After accepting a change outside the archive, keep the trusted QNX result with that revision. On the next review, use `--base` for the accepted checkout or patch and `--base-result` for its QNX result. Hub checks all eleven baseline files against the record. A host record or a different revision is rejected with exit 2. A valid baseline run with a failed check blocks with exit 1.

Try comparing two identical copies of the sensor repair from the full Hub checkout. Both copies have six archived matches. Supply the same guest record explicitly for each side because the sources are identical.

~~~sh
node scripts/review-patch.mjs climate/all-seven.patch \
  --base climate/all-seven.patch --base-result climate/verified/seven-qnx.json \
  --result climate/verified/seven-qnx.json --strict --brief
~~~

Expect **PASS**. Remove only `--result climate/verified/seven-qnx.json` and expect **BLOCK**. Baseline evidence never transfers automatically to the candidate. For a changed candidate, use its own matching QNX result if any program is outside the archive. Reintroducing a failure in the sensor still blocks under the default policy, even when the archived pass counts tie.

## Optional GitHub Actions workflow

For a fork of the sample repository with the reviewed kit already under `tools/qnx-hub` on its base branch, save the following as `.github/workflows/qnx-impact.yml`. The example uses the reviewer from the base commit and the proposed merge as data. It writes a job summary without posting a PR comment. Run the reviewer locally first if changes must stay private.

~~~yaml
name: QNX sample impact
on: pull_request
permissions:
  contents: read
jobs:
  compare:
    runs-on: ubuntu-24.04
    timeout-minutes: 5
    steps:
      - name: Get the baseline and its reviewer
        uses: actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803
        with:
          ref: ${{ github.event.pull_request.base.sha }}
          path: base
          persist-credentials: false
      - name: Read the proposed merge
        uses: actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803
        with:
          path: candidate
          persist-credentials: false
      - uses: actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38
        with:
          node-version: '24'
          package-manager-cache: false
      - name: Compare the seven programs
        shell: bash
        run: |
          review_exit=0
          report="$RUNNER_TEMP/qnx-impact.md"
          node base/tools/qnx-hub/scripts/review-patch.mjs candidate --base base \
            --markdown "$report" || review_exit=$?
          if test -f "$report"
          then
            cat "$report" >> "$GITHUB_STEP_SUMMARY"
          fi
          exit "$review_exit"
~~~

This workflow uses the archive alone. If the base branch contains a trusted QNX record for the accepted revision, add `--base-result base/tools/qnx-hub/accepted.json` to the review command, adjusting the path to that record. Keep baseline evidence on the trusted base branch. Supply candidate evidence only from a trusted runner.

Use this alongside the normal build and target checks. The recipe depends on the [pull request merge reference](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#pull_request) and [job summaries](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-commands#adding-a-job-summary).

# Check a test run

Open **Check a test run** at `#results` in the local Hub or the standalone page. The included run opens immediately. The standard example records real host C programs. A page built for a particular campaign opens that campaign instead. The inspector never starts a compiler, connects to a target, uploads selected files or saves imports to browser storage.

## Check another run

1. Collect a directory with [target-check](target-check.md). Keep the command’s summary outside that directory. Record its `manifestSha256` through a trusted channel.
2. To check a specific target or copy, open **Require a target or digest for the next import**. Choose the target and paste the independently recorded SHA-256. Either field can be left blank.
3. Choose **Open folder** or **Select files**. For a batch, select `manifest.json` and all its reports at once. Keep names, formatting and line endings intact. A successful import clears the requirements for the next run.
4. Choose a check to see its recorded probe values or the display after each event. Expand **Report and source digests** for the report hash and workflow or replay identities.

The inspector checks the files your browser provides. It cannot see omitted files, empty directories or filesystem link metadata. It accepts a single flat selection of up to 12 files, 64 KiB per file and 256 KiB total. Files must be UTF-8. If your browser hides the folder picker, use the batch option. For a full directory audit including filesystem checks, run the [CLI verifier](target-check.md#verify-a-copy-or-compare-targets).

## Read the verdict

The inspector reconstructs the checks in the required order. It checks each available report against the selected target, preflight, recipe version, step order, sample count, example p99 limits and source digests pinned in this Hub build. It recomputes each verdict and compares the entire manifest. Use the same Hub revision that produced the run.

| Result | Meaning |
| --- | --- |
| Pass | All planned checks met the campaign expectations. |
| Fail | Reports are complete. At least one probe, timing limit or replay failed. |
| Incomplete | Setup failed or a check stopped. Completed reports remain inspectable, including any failures. |
| Import rejected | The selection, required target, digest or recorded evidence did not pass validation. The previous run stays visible. |

The scoreboard and platform both use a deliberate legacy defect. Event 5 delivers an old value of 9. The legacy display must briefly show 9 while the fixed display holds 12. Both must show 13 at event 6. The inspector checks all eight events, including both reports’ expected values and first mismatch.

## Compare observations

After import, choose **Inspect** for the current run and **Compare with** for the reference. Changes read from reference to current. The comparison covers probe correctness and recorded display values for shared checks. It lists reports available on only one side separately. An incomplete or missing report cannot establish agreement. Timing differences and budget verdicts are excluded from comparison. Inspect each run individually to review nanosecond measurements and example limits.

The page keeps the included run and the two latest imports while the view remains open. Choose **Clear imports** to discard those imports.

**Limits of the evidence.** A matching SHA-256 ties the selected bytes to the digest you supplied. Without an independent digest, the inspector can establish internal consistency only. A host run provides no evidence of QNX execution. A QNX label is a runner claim, and even a matching digest cannot authenticate the runner, hardware or measurements.

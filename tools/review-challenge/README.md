# Review a change to the QNX I²C samples

Open [QNX-Hub-Challenge.html](../../QNX-Hub-Challenge.html) directly in a browser. **Set 35 → Set 61** goes from 4/7 to 6/7. Did every program that passed before still pass? This offline replay uses recorded QNX results and needs no server, SDK or account.

1. Compare each program’s exits after the I²C service stopped. Exit 1 tells the supervisor that cleanup failed. Exit 0 hides the failure. Open **Guest log** to inspect the original lines.
2. Select every program that stopped reporting the failure. Leave all unchecked if none did. Choose **Check my review**.
3. Inspect the result and the smallest repair. Choose **Download review kit** to share the original comparison with its proposed repair. Choose **Review set 63** to compare the repaired version against set 61.

The review asks whether a previous pass was lost. Strict review requires all seven programs to report the failure and allow a follow-up read. A patch can preserve every prior pass and still be blocked.

The same review is available at `/challenge.html` on the local Hub server and `?tool=challenge` in either portable Hub build. In these versions, choose **QNX Hub** to return home.

## Check a downloaded review

The ZIP contains the selected pair, a Git patch against the original sample revision, the raw QNX log, a Markdown report and the seven-program review tools. The file stays on your device. It omits your answer and identity.

**Keep the pair with the ZIP.** Both [35 → 61](../../QNX-Hub-Challenge.html#35-61) and [61 → 63](../../QNX-Hub-Challenge.html#61-63) include the set 63 patch. Each ZIP covers a different comparison. The page updates its address when you change pairs. Reopening that address starts a fresh review. Unrecognized pairs open the default 35 → 61 review.

### Verify in a browser

1. Open your own trusted copy of [QNX-Hub-Challenge.html](../../QNX-Hub-Challenge.html) from the same release. Choose the intended **Compare sets** pair in order. For the default example, use **Set 35 → Set 61**.
2. Choose **Check my review**, then expand **Verify a returned kit**. Check the displayed pair and base revision `4d3db29` before choosing the unopened ZIP.
3. The page rebuilds the expected kit and compares every byte offline. It ignores the filename and never extracts or runs the selected file. A match confirms the contents for this pair and release. It cannot identify the sender. If verification fails, leave the ZIP closed and check the pair, release and file with the sender.

### Try the alternate comparison with equal scores

Open [Set 35 → Set 37](../../QNX-Hub-Challenge.html#35-37). Both score 4/7. Set 37 gains BH1750 and loses the LCD. Its review kit restores the LCD in set 39, which passes 5/7. **An exact ZIP match can still carry a blocked patch.** Follow the two log links to see SHT3x and PCA9685 exit 0 on lines 560 and 562.

Choose **Review set 39** and check your review. Set 39 loses no earlier passes, but two failures remain. Choose **Review set 63**. The final comparison shows both programs exiting 1 on lines 896 and 898. All seven now pass. Download that kit to share the complete repair. Changing pairs clears the previous verification.

### Verify from source

From the trusted Hub source root on macOS or Linux with Node.js 22.14+ and Git, substitute the two numbers you intended to review and the path to the unopened file.

~~~sh
node tools/review-challenge/replay.mjs 35 61 --verify-kit /path/to/QNX-Review-35-61.zip
~~~

The command performs the same whole-file comparison. A different pair, a different release or an edit can produce a mismatch and exit 2.

Extract the verified ZIP. In that new folder run

~~~sh
node recheck.mjs
node scripts/review-patch.mjs preserve.patch --brief --strict
~~~

For the default **35 → 61** kit, recheck succeeds and the strict check passes for the set 63 repair. For the alternate **35 → 37** kit, recheck succeeds and the strict check **blocks** set 39 with exit 1. To close those two remaining gaps, run the following in the extracted 35 → 37 folder. Use a fresh output directory named `complete`.

~~~sh
node recovery/pairs.mjs 39 63 complete
node scripts/review-patch.mjs complete/preserve.patch --base preserve.patch --brief --strict
~~~

The final check passes all seven programs. Both patches target the same base revision. This sequence does not modify the upstream checkout or run a new guest. For other review pairs, use the instructions in `START-HERE.md` inside the ZIP.

## Replay from source

From the QNX Hub root with Node.js 22.14 or later, run

```sh
node tools/review-challenge/replay.mjs 35 61
node tools/review-challenge/replay.mjs 35 37
node tools/review-challenge/replay.mjs 37 39
node tools/review-challenge/replay.mjs --audit
```

Any two different odd set numbers from 33 through 63 work in either order. Append `--json` for machine-readable results. A successful replay exits 0 even if the proposed change loses a pass. An invalid request or evidence mismatch exits 2.

### Check one decision by hand

In [apps.txt](../../twins/bench/i2c/recovery/apps.txt), read the last number on each line below. The preceding line is the matching clean control and ends in 0.

| Program | Set 35 | Set 61 | Set 63 |
| --- | --- | --- | --- |
| LCD 1602 | line 500 · exit 1 | line 864 · exit 0 | line 892 · exit 1 |
| BH1750 light sensor | line 502 · exit 0 | line 866 · exit 1 | line 894 · exit 1 |
| SHT3x sensor | line 504 · exit 0 | line 868 · exit 1 | line 896 · exit 1 |
| PCA9685 controller | line 506 · exit 0 | line 870 · exit 1 | line 898 · exit 1 |

The virtual I²C service exited before close. The library returns −4 in all twelve observations. An exit of 1 tells the supervisor that close failed. The [test harness](../../twins/bench/i2c/recovery/application.c) separately checks the mutex, descriptor and a new read from the replacement service. All twelve observations show byte 73. The harness performs that read after the sample returns.

Set 61 loses the LCD and gains three passes. Adding the LCD caller edit (2) yields set 63. It keeps all three gains and restores the LCD. The other three programs pass throughout.

For a review and patch against the pinned sample sources, the [existing comparison tool](../../twins/bench/i2c/recovery/README.md) also verifies source reconstruction with Git. From the Hub root, choose an unused output folder and run

```sh
node twins/bench/i2c/recovery/pairs.mjs 35 61 review-35-61
```

This command writes `review.md` and `preserve.patch`. Its exit code is 1 when a regression is found.

## How to check the result independently

- [evidence.mjs](evidence.mjs) verifies the pinned recordings and matching hashes of 44 client executables and the virtual service. The four distinct boot IDs come from [apps.txt](../../twins/bench/i2c/recovery/apps.txt), [focused.txt](../../twins/bench/i2c/recovery/focused.txt), [two.json](../../twins/bench/i2c/recovery/evidence/two.json) and [four.json](../../twins/bench/i2c/recovery/evidence/four.json).
- [engine.mjs](engine.mjs) parses 448 paired clean and service-exit observations and compares every reused binary and scenario with all three compact runs. It uses the same [comparison](../../twins/bench/i2c/recovery/compare.mjs) as the patch tool. The page embeds this logic and the recorded app rows.
- [audit.mjs](audit.mjs) independently reconstructs the full 896 rows from each compact run of 88 observations. A client depends on the two library groups and at most one caller group. The audit selects the matching compact row by those source groups, sample ID and scenario. It checks every field against the full run, then identifies passes from the raw records. It checks all 120 unordered pairs in both directions. For each candidate it intersects every recorded extension preserving all passes from both sides. When that intersection also works, every other valid extension must include it. This proves the unique smallest repair for these comparisons.
- All 27 equal totals have different passing programs. Across all 64 combinations, 32 recover every follow-up read. Checking only those reads would accept 31 sets that still hide at least one close error.

The numbers describe six edit groups and seven programs on a recorded QNX 8.0.0 x86_64 QEMU guest with simulated I²C. Compact runs reuse outcomes across identical builds. Digest consistency cannot establish authorship, performance, physical-board behavior or reviewer accuracy.

## Rebuild and test

```sh
node tools/review-challenge/build.mjs
node tools/review-challenge/build.mjs --check
node --test tools/review-challenge/test.mjs
```

Use Node.js 22.14+ and Git. To run the local route test without opening a port, set `QNX_HUB_TEST_HTTP=memory`. With unzip installed and jsdom 24 on `NODE_PATH`, run the separate interaction test with `node --test tools/review-challenge/ui.test.cjs`. Rebuild the standalone challenge before [packaging the portable Hub](../tour/README.md#rebuild-from-the-source-root).


## Reproduce the handoff in a clean folder

Run the rehearsal from the trusted source root with Node.js 22.14 or newer and Git.

~~~sh
node scripts/verify-handoff.mjs
~~~

The script creates temporary files, builds a known review ZIP and checks the intended comparison before opening the kit it just made. It rejects an altered copy and a reversed pair. The clean recipient folder then checks sets 37, 39 and 63. The first two remain blocked. The last passes. Add `--json` for the machine-readable results. The script uses neither an external developer nor new guest execution.

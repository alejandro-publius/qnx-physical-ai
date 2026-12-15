# Turn a wrong reply into a regression test

From the QNX Hub directory, run `node hub.mjs serve` with Node.js 22.14 or later on macOS or Linux. The checks use Bash, Git, and a C11 compiler named `cc`.

## Find the wrong reply

1. Open [Release replay](http://127.0.0.1:4173/release.html). Select **Jump to fault**. At message 5 the original sign shows platform 9 instead of 12. Both signs finish at 14. Compare the recordings from two QNX 8 x86_64 QEMU boots, then select **Reduce to 3 messages**. The shorter replay runs on the host.
2. Open [Receiver tests](http://127.0.0.1:4173/receiver.html). Select **Old sequence accepted**, then **Ends correctly**. This injected fault passes every original case and fails 341 additional cases. A final-value check misses 123 of them.
3. Select **Download C kit** and run the [standalone regression](../runtime/receiver/README.md) against your adapter. Select **Check result** to compare the replies in your browser.
4. In [Public source review](http://127.0.0.1:4173/#address), inspect `065`. The proposed QNX PCA9685 parser reads `065` as octal, which gives 53 in decimal. QNX Hub expects 65. The upstream maintainer decides which format to support. A test double handled device initialization.

## Try a workflow review

Use a separate workflow to practice sharing a change with a maintainer.

1. In [Marketplace](http://127.0.0.1:4173/#registry), open the latest release of **POSIX baseline** and select **Fork**.
2. Change **Samples per probe**, then select **Propose changes**. Enter a contributor name and a change summary.
3. Select **Run on host**. Review the results, then select **Download proposal** to save the JSON file.
4. In the maintainer’s checkout, select [Changes](http://127.0.0.1:4173/#changes). On the **Proposed changes** page, select **Open proposal** and choose the file. For a proposal already listed, select **Review changes**.
5. Check the proposed version and results. **Accept changes locally** reruns the host checks. If they pass, QNX Hub saves the release and review in this checkout. It doesn’t push to a remote repository.

## Reproduce the results

```sh
node runtime/replay/check.mjs --sweep
node runtime/receiver/check.mjs
node runtime/receiver/platform.mjs
node scripts/receiver-demo.mjs new-review-folder
node runtime/address/study.mjs
node scripts/handoff.mjs
node hub.mjs check
npm test
```

The host replay checks every nonempty subsequence of eight recorded messages. The original station fails 96 of 255 cases. In 84 of those failures the final sign still shows the correct platform. The expanded suite adds 1,884 cases, including repeats and reordered inputs. Across 2,139 cases the original station fails 1,199 and the corrected program passes all. The platform check runs both modes in 4,278 fresh host processes.

A five-message test optimized for six deliberate C faults missed the original station bug. Including it in the search produced two cases of the same total length that catch all seven faults. Minimality applies only to this test suite and fault set.

`scripts/handoff.mjs` uses three local Git checkouts to simulate a contributor, a maintainer, and a downstream developer. The contributor proposes a workflow, the maintainer reruns it, and the downstream developer installs it and verifies its digest.

The catalog check verifies 18 saved guest reports and generates 26 workflow bundles. For a new run on QNX, follow the [runner guide](runner.md).

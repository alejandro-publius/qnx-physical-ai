# From a wrong reply to a regression test

From the unpacked Hub directory, run `node hub.mjs serve` with Node 22.14+ on macOS or Linux. Use a C11 compiler named `cc`, Bash and Git for the checks below.

1. Open [Release replay](http://127.0.0.1:4173/release.html). Select **Jump to fault**. At message five the old sign shows 9 when a rider should see 12. Both versions finish on 14. Compare the two archived QNX 8 x86_64 QEMU boots, then reduce the fault to three messages.
2. Open [Receiver tests](http://127.0.0.1:4173/receiver.html). Select **Old sequence accepted**, then **Ends correctly**. This injected fault passes every original case and fails 341 additional cases. A final-value check misses 123 of them.
3. Choose **Download C kit**. Run the [standalone regression](../runtime/receiver/README.md) against your own adapter. Import its replies using **Check my result**. Files are compared in your browser.
4. In [Public source review](http://127.0.0.1:4173/#address), inspect `065`. A proposal for the QNX PCA9685 sample uses octal for leading zeros. Hub treats padded inputs as decimal. The upstream maintainer decides which contract to use. A test double intercepted device initialization.
5. In [the marketplace](http://127.0.0.1:4173/#registry), fork **POSIX baseline**, edit the sample count and choose **Propose change**. A maintainer can inspect the exported JSON through [Change review](http://127.0.0.1:4173/#changes).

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

The original host replay checks every nonempty subsequence of eight recorded messages. The station fails 96 of 255 cases. It recovers in 84. The expanded suite adds 1,884 cases, including repeats and reordered inputs. Across 2,139 cases the original station fails 1,199 and the corrected program passes all. The platform check runs both modes in 4,278 fresh host processes.

A five-message test optimized for six deliberate C faults missed the original station bug. Including it in the search produced two cases of the same total length that catch all seven faults. Minimality applies only to this test suite and fault set.

The handoff runs three local Git checkouts. A contributor proposes a workflow, a maintainer reruns it, then a downstream checkout installs it and verifies its digest. This rehearses the roles without claiming outside users. The catalog check verifies 18 saved guest reports and generates 26 workflow bundles. For fresh native measurements follow the [QNX runner guide](runner.md).

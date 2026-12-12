# Four edits that hide a stale warehouse count

The [pinned warehouse snapshot](../web/fork-study.json) has a four-event test called `shift-restart`. Both fixed C displays matched their expected values on **all 400 edits** in this study. Four edits also made the legacy displays appear correct. A reviewer looking only at the fixed receivers would miss all four losses.

| Event | Session | Sequence | Count received | Legacy display | Fixed display |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 1 | 1 | 8 | 8 | 8 |
| 2 | 2 | 1 | 5 | 5 | 5 |
| 3 | 1 | 2 | 9 | **9** | **5** |
| 4 | 2 | 2 | 6 | 6 | 6 |

The third update arrives from an old session. The fixed receiver keeps the current count of 5. The legacy receiver accepts the stale 9. Change that 9 to another 5 and the legacy error becomes invisible, even though the stale update and every sequence number are still present.

## What changed

We deleted each event once. Separately, we replaced each event's count with each of the other 99 valid values from 0 through 99. Every edit started from the original input. We kept the order of the remaining events and left sessions and sequence numbers untouched.

| Single edit | Inputs | Both fixed displays matched | Both legacy displays lost the mismatch | Predicted blocks |
| --- | ---: | ---: | ---: | ---: |
| Delete one event | 4 | 4 | 2 | 4 |
| Replace one count | 396 | 396 | 2 | 2 |
| **Total** | **400** | **400** | **4** | **6** |

Deleting event 2 or event 3 hides the failure. The two equal-length edits that hide it are changing event 2 from 5 to 9 and changing event 3 from 9 to 5. Either way, the stale and current counts agree.

The [review rules](../lib/proposal-run.mjs) also protect event coverage. Deleting event 1 or event 4 retains the visible bug but shortens the test. That accounts for the other two predicted blocks. To contribute a useful shorter case, keep the original and add the smaller test with its own ID.

## Reproduce the result

Run from the Hub checkout with Node 22.14 or later. The first command calculates model predictions offline. The second needs Bash and a C11 compiler named `cc` on macOS or Linux.

```sh
node scripts/replay-sensitivity.mjs
node scripts/replay-sensitivity.mjs --host
```

The [study script](../scripts/replay-sensitivity.mjs) verifies the `base` pack in `web/fork-study.json` against its [pinned digest](../web/fork-examples.mjs). It ignores saved verdicts and later catalog edits. It uses the [Replay model](../replay/reduce.mjs) and [ordering oracle](../replay/model.mjs) to predict the display value at every event. For these edits, a failed fixed check, fewer events or a lost legacy mismatch is sufficient to predict a block. The `blocked` column counts the union of those conditions. It does not count separate invocations of the proposal CLI.

In host mode, the script compiles the [scoreboard](../replay/scoreboard.c) and [station sign](../replay/platform.c) once each for the sweep. It starts a fresh process for each edit, display and mode. All **1,600 output streams** matched the model byte for byte over the [host transport](../replay/transport.h). A disagreement stops the study without a success report.

The script also submits the event 3 replacement of 9 with 5 to the actual proposal reviewer. These eight additional host executions cover both snapshots, both displays and both modes. The original and edited packs each passed their fixed checks. The comparison blocked the proposal because each legacy display lost its mismatch. The JSON separates these runs in `host.gateRuns` and reports the reasons in `host.gateBlockers`.

These counts apply only to this synthetic replay and these single edits. They measure visible display behavior over host POSIX pipes. They provide no QNX target, physical hardware or scheduling evidence.

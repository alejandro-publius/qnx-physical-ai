# Which revision first showed the wrong score?

The scoreboard reads **12** after reconnecting. At event 5, a delayed update from the previous connection arrives with **9**. A faulty receiver accepts the old value. The final score still reaches 14, so a test of the final value alone misses the regression.

In [Compare revisions](http://127.0.0.1:4173/#compare), select **Load demo**. Open the first red revision and compare the expected and observed values at event 5. Follow **Recovery** and **Recurrence** to see why the full sequence matters.

## Reproduce the six recordings

Use Node.js 22.14+, Git 2.30+, Bash and a C11 compiler named `cc` on macOS or Linux. Run these commands from the Hub checkout.

```sh
lab=$(mktemp -d)
repo="$lab/scoreboard"
node scripts/revision-fixture.mjs "$repo" > "$lab/fixture.json"
cmp "$lab/fixture.json" web/demo-study.json
first=$(git -C "$repo" rev-list --max-parents=0 HEAD)
node hub.mjs study "$repo" "$first" HEAD observations.json > "$lab/study.json"
cmp "$lab/study.json" "$lab/fixture.json"
node hub.mjs diagnose "$lab/study.json" || test "$?" -eq 1
```

The [fixture](../scripts/revision-fixture.mjs) requires a **new directory** under an existing parent. It runs the [C scoreboard](../replay/scoreboard.c) six times on the host using [one input sequence](../replay/late-score.json). Each commit records a fresh observation, even when adjacent captures agree. The history is synthetic, with fixed dates, identity and deliberate changes to the receiver mode. The observed values come from real host runs over POSIX pipes. No QNX timing or target execution is claimed.

| Revision | Receiver | Observed at event 5 | Interpretation |
| --- | --- | ---: | --- |
| 1–2 | Fixed | 12 | Passing baseline |
| 3–4 | Legacy | 9 | First regression, then a repeat |
| 5 | Fixed | 12 | Recovery |
| 6 | Legacy | 9 | Recurrence |

Both `cmp` commands should be silent. The [included study](../web/demo-study.json) contains three passes, three failures and no gaps. The diagnostic command deliberately exits 1 here. A complete passing study exits 0. Any observed mismatch exits 1. Invalid input or an incomplete study with no observed mismatch exits 2.

## Compare your application

1. Run one fixed replay case against the application you maintain. Capture each displayed value immediately after its event. For an eight-event case, your `values.json` must contain eight integers between 0 and 99 in event order. For example, the faulty scoreboard emits `[7,8,10,12,9,13,13,14]`.
2. Use `node hub.mjs snapshot replay/late-score.json values.json > observations.json` from the Hub checkout, substituting your own case and values paths. Review the resulting `{scenario, actual}` record and commit it at a consistent relative path in your application repository with each tested change. Keep full reports and build metadata separately to establish provenance.
3. Pick a known passing revision and a later revision. Run `node hub.mjs study <local-repo> <first-id> <last-id> observations.json > study.json` with the real paths and IDs. The two endpoints must contain valid snapshots of the same case, including its ID and all event values. The last revision can pass or fail.
4. Choose **Import study** in Compare revisions or run `node hub.mjs diagnose study.json`. Review file paths, commit subjects and observed values before sharing the study.

## What the comparison establishes

The [reader](../lib/revision-study.mjs) uses local Git objects and never checks out revisions, executes project builds, or sends a repository path to the web server. Provide the root of a local working tree. Use full lowercase commit IDs, `HEAD`, or exact `refs/heads/…` or `refs/tags/…` names pointing directly to commits. Use a literal relative JSON path. The reader rejects symlink snapshots and limits records to 16 KiB.

The range covers 2–64 commits inclusive along the last revision's first-parent history. A merge is one sample on that line. Missing, malformed or changed-case intermediate records become **Unknown**. An invalid endpoint stops the comparison. The [analyzer](../replay/study.mjs) independently calculates all verdicts from the values. It does not assume every later revision fails once a regression appears.

An exact first failure locates the first **recorded** mismatch in that range. Missing earlier evidence leaves uncertainty. Git may carry an unchanged file forward across multiple commits, so identical snapshots alone cannot prove the application ran at each revision. Confirm the suspected change by repeating both builds with the same inputs, target and observation method.

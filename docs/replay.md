# Catch the same stale update in two C programs

A score feed reconnects. The home score reaches 12, then an old connection delivers a 9. Can a station sign also switch back to the wrong platform? This exercise tests both displays with a single [eight-event file](../replay/late-score.json). All messages are synthetic.

## Observe the failure

Use macOS or Linux with Node 22.14+, Bash and a C11 compiler named `cc`. Start `node hub.mjs serve` and open [Replay](http://127.0.0.1:4173/#replay). If another checkout is running on that port, choose a free port with `node hub.mjs serve 4180`.

1. **Play** the timeline. The first view is a browser model. Event 3 starts a new session. Sequence numbers can restart within a new session.
2. **Run both versions** compiles and executes the scoreboard program twice over local POSIX pipes. Look for **Local C**. At event 5 the original displays 9, while the patched version holds 12. Both must display 13 at event 6. An implementation that drops every update would fail this check.
3. Select **Station sign**. Run both versions again. Confirm the same case digest and the same failure, this time in a separate C implementation. The programs use different state representations. Their shared transport carries one message and one reply at a time.
4. Select **Try clean stream** and run again. Both versions should pass. Under **Runs**, open a saved comparison to return to its inputs and outputs. The latest 30 valid pairs are shown.
5. **Fork case** lets you change any event. Change the fifth row to `1, 3, 6` in the original case. The old session now tries to show 6. Preview the fork, run it, and save the case JSON. Only the event data travels with the case.
6. Use **Match transport.h** to see which OS checks the source suggests. A probe of message passing answers a different question from an application replay. Both can be useful when a test fails.

## Use the test in another repository

**Export workflow** downloads a ZIP with two hidden directories. Inspect the YAML and scripts in a clean directory. The same export is available from the CLI.

```sh
lab=$(mktemp -d)
node hub.mjs fork replay/late-score.json scoreboard "$lab/replay.zip"
unzip -q "$lab/replay.zip" -d "$lab/receiver"
cd "$lab/receiver"
node .qnx-replay/cli.mjs run .qnx-replay/case.json scoreboard fixed > fixed.json
node .qnx-replay/cli.mjs verify fixed.json
node .qnx-replay/cli.mjs run .qnx-replay/case.json platform legacy > legacy.json || test "$?" -eq 1
```

The default pull request workflow exercises the bundled fixed example on Ubuntu. **To evaluate an existing application**, feed it the case in order and record the value it actually presents after each event. Supply a JSON array of integers, one per event. Review the guide at `.qnx-replay/README.md` and set `REPLAY_INPUT` to `observations` in the workflow. Generate fresh observations in the job for each revision. A checked-in file only verifies that recording.

From the exported directory, try a known failing recording.

```sh
printf '%s\n' '[7,8,10,12,9,13,13,14]' > observations.json
node .qnx-replay/cli.mjs check .qnx-replay/case.json observations.json
```

Exit 1 identifies event 5. Changing 9 to 12 gives exit 0. Removing a value gives exit 2 for invalid input. You can also paste this array in **Check observed values**. The browser comparison stays in the tab.

## What the case checks

Each update has a session (the `generation` field), a `sequence` within it, and a display `value`. Keep the value at the greatest generation seen so far and, within that generation, the greatest sequence. Ignore duplicates, late updates and stale generations. Inputs have 1–64 events, sessions and sequences from 1 to 999, and values from 0 to 99. See the [oracle](../replay/model.mjs), [scoreboard](../replay/scoreboard.c), [station sign](../replay/platform.c) and [transport](../replay/transport.h).

The original program deliberately treats *any* session change as a fresh connection. The bug is planted in our examples. Checking visible numeric output cannot detect an internal state error which never changes an observed value. The test controls message order. It does not reproduce OS scheduling or measure physical screen timing.

## Repeat the evidence

From the original Hub checkout, run these commands.

```sh
node replay/validate.mjs
node scripts/consumer-check.mjs
node scripts/demo.mjs > "$HOME/qnx-replay-demo.html"
```

The [host study](evidence/replay-host.json) used seed 9020616. Each of 50 control cases has a matched case with one extra delayed update. Starting a fresh process per policy and display produced 400 host executions. Each row counts cases with at least one wrong visible value.

| C program | Original control | Original delayed | Patched control | Patched delayed |
| --- | ---: | ---: | ---: | ---: |
| Scoreboard | 0/50 | 50/50 | 0/50 | 0/50 |
| Station sign | 0/50 | 50/50 | 0/50 | 0/50 |

The [transfer check](../scripts/consumer-check.mjs) creates a separate temporary Git project, exports the case, and runs an authored JavaScript ticket counter. The checker correctly distinguishes a good result, a regression and a truncated recording. It requires Git and unzip. Independent adoption by another maintainer is still untested.

The last command generates a standalone HTML demo with fresh host recordings. Its original case uses captured C results and its edited cases run in the browser model.

## On QNX 8

Follow the [runner setup](runner.md) and check for `dd` on the guest. Change `x86_64` to `aarch64le` for ARM64. The web interface only launches host builds. The CLI explicitly opts into native execution via `qcc` and the configured SSH target. It uses a private channel and `MsgSend`, `MsgReceive` and `MsgReply`, with bounded waits.

```sh
set -eu
target=x86_64
lab=$(mktemp -d)
node replay/cli.mjs run replay/late-score.json scoreboard legacy "$target" > "$lab/old.json" || test "$?" -eq 1
node replay/cli.mjs run replay/late-score.json scoreboard fixed "$target" > "$lab/new.json"
node replay/cli.mjs verify "$lab/old.json" || test "$?" -eq 1
node replay/cli.mjs verify "$lab/new.json"
node -e 'console.log(JSON.stringify({legacy:require(process.argv[1]),fixed:require(process.argv[2])}))' "$lab/old.json" "$lab/new.json" > "$lab/pair.json"
echo "$lab/pair.json"
```

Use **Import paired report** to inspect the resulting file. Both sides must agree on the case, target and consumer. Report verification rechecks source digests and derives verdicts from the supplied values. It cannot authenticate the runner or the origin of those values. Only host execution and simulated native dispatch have been tested here.

# From a POSIX baseline to a QNX pulse budget

The [mailbox example](../examples/mailbox.c) receives sensor updates and answers requests for the latest value. Which operation waits for a reply? Can a correct response still fail the build?

Start in a practice checkout with Bash, Node.js 22.14 or newer and a C11 compiler named `cc`. Steps 1–3 work on Linux or macOS. Step 5 adds one immutable version to the local registry.

## 1. Read a host baseline

```bash
lab=$(mktemp -d)
node hub.mjs doctor
node hub.mjs run posix-baseline@1.0.0 > "$lab/host.json"
node hub.mjs verify "$lab/host.json"
node -e 'console.table(require(process.argv[1]).results)' "$lab/host.json"
```

Look for `target` set to `host`, four rows and no timing limits. Find the pipe's `p99_ns` and `max_ns`. A zero duration can reflect clock resolution.

**If the five slowest pipe transfers exceed a limit, can p99 still pass?**

<details>
<summary>Check your answer</summary>

Yes. The [probe](../runtime/probes.c) sorts 500 durations from fastest to slowest and takes the 495th as p99. Equality passes. A sixth breach pushes p99 over. A passing p99 gives no worst-case guarantee.

</details>

## 2. Make a correct transfer fail its budget

Try a one-nanosecond limit. The commands below accept exit code 1 for a measured failure. Stop on code 2 and check stderr for a setup or verification error.

```bash
cat > "$lab/strict.json" <<'JSON'
{
  "id": "pipe-drill", "name": "Pipe drill", "version": "1.0.0",
  "author": "Lab", "description": "Practice handling a missed limit.",
  "category": "IPC", "steps": ["pipe"], "samples": 500,
  "budgetNs": { "pipe": 1 }
}
JSON
node hub.mjs run "$lab/strict.json" > "$lab/miss.json" || test "$?" -eq 1
node hub.mjs verify "$lab/miss.json" "$lab/strict.json" || test "$?" -eq 1
cat "$lab/miss.json"
```

If `p99_ns` exceeds 1 and the token arrived intact, `status` stays `pass` while `withinBudget` and `passed` are false. Verification reports `consistent` as true because the verdict agrees with the measurements and recipe.

## 3. Choose probes from source

```bash
node hub.mjs match examples/mailbox.c
node hub.mjs show mailbox-pair@1.0.0
```

Follow the reported lines to `mailbox_update` and `mailbox_fetch`. The matcher suggests `mailbox-pair` because its two [fixed probes](../runtime/probes.c) cover both API families. The example itself never runs.

| Mailbox operation | What the corresponding probe times |
| --- | --- |
| Fetch with [MsgSend](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/m/msgsend.html) | `ipc` waits while a second thread receives a token and replies with its bits inverted. |
| Update with [MsgSendPulse](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/m/msgsendpulse.html) | `pulse` sends a notification and receives it on the same thread. It checks the code and value. Pulses require no reply. |

Both timings include arming [TimerTimeout](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/t/timertimeout.html). Pulse timing ends at local receipt. Processing by a consumer would take additional time.

## 4. Measure on QNX OS 8

Follow [the runner setup guide](runner.md) for Linux, QNX SDP 8 and a booted [QEMU guest](https://www.qnx.com/developers/docs/qnxeverywhere/com.qnx.doc.target_images/topic/qsti_qemu/about.html) or board. In the runner shell, open the same Hub revision, repeat `lab=$(mktemp -d)` and substitute your SDK path and SSH alias below.

```bash
source "$HOME/qnx800/qnxsdp-env.sh"
export QNXHUB_SSH=qnx-lab
node hub.mjs doctor
ssh -T -o BatchMode=yes -o StrictHostKeyChecking=yes "$QNXHUB_SSH" \
  'uname -s && uname -r && uname -p'
```

Confirm `QNX` and an `8.x` release. Match `target` to the [processor architecture](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/u/uname-target.html), either `x86_64` or `aarch64le`.

```bash
target=x86_64
version=1.0.0
```

### Install and measure

Save the digest from the trusted checkout separately from the installed files.

```bash
dir="$lab/mailbox-$version"
node hub.mjs install "mailbox-pair@$version" "$target" "$dir" > "$dir.install.json"
digest=$(node -p 'require(process.argv[1]).digest' "$dir.install.json")
```

Review `$dir/.qnxhub/run.mjs` and `$dir/.github/workflows/qnx-hub.yml` before running them. The first command checks the bundle offline. The second uses [qcc](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/q/qcc.html) and SSH to run on the target.

```bash
(cd "$dir" && node .qnxhub/run.mjs --verify "$digest")
(cd "$dir" && node .qnxhub/run.mjs "$digest") > "$dir.json" || test "$?" -eq 1
node hub.mjs verify "$dir.json" || test "$?" -eq 1
cat "$dir.json"
```

Confirm `system` is `QNX`. Record the guest or board, load, release and pulse p99. The digest identifies inputs. It cannot authenticate the runner or its readings.

## 5. Publish a gate and rerun

```bash
node hub.mjs show mailbox-pair@1.0.0 > "$lab/gated.json"
```

Edit `$lab/gated.json`. Set `version` to `1.1.0`, update the author and description, and choose a pulse limit from your application's latency allocation. For a 2 ms example, use `"budgetNs": {"pulse": 2000000}`. Keep the same steps and sample count.

```bash
node hub.mjs publish "$lab/gated.json"
version=1.1.0
```

Repeat **Install and measure** on the same target, then compare the reports.

```bash
node hub.mjs compare "$lab/mailbox-1.0.0.json" "$lab/mailbox-1.1.0.json"
```

A positive `deltaNs` means p99 increased. Did it also breach the limit? Check `withinBudget` in the second report. Repeat under representative load before adopting the gate.

For CI, follow the [runner guide](runner.md) to dispatch the reviewed workflow on the default branch. A completed measurement archives `qnx-hub-report.json` in `qnx-hub-<target>` even on a budget miss. For all six checks together, try `board-bringup@1.0.0` in a fresh directory.

| Symptom | Next check |
| --- | --- |
| `qcc` missing or SSH rejected | Check the runner account's SDP environment, `QNXHUB_SSH` alias, keys and trusted host key. |
| Digest mismatch | Recover the original Hub revision and recipe. Reinstall in a fresh directory and check the saved digest. |
| Comparison refused | Match recipe ID, step set, sample count, target, system and architecture. Host and QNX runs need separate baselines. |

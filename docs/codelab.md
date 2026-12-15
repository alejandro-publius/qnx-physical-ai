# Set a timing limit for QNX pulses

The [mailbox example](../examples/mailbox.c) sends a pulse to update a reading and a message to fetch it. In this codelab, you’ll compare a host baseline with a strict timing limit, then measure pulse delivery on QNX 8.

Start in a practice checkout with Bash, Node.js 22.14 or later, and a C11 compiler named `cc`. Steps 1–3 run on Linux or macOS. Step 4 requires a QNX target. Step 5 adds a new workflow version to this checkout. You can’t overwrite that version through QNX Hub.

For a guided example in the browser, start QNX Hub with `node hub.mjs serve` and open [Codelab](http://127.0.0.1:4173/#codelab). The commands below also work without the local server.

## 1. Run the POSIX baseline on your host

```bash
lab=$(mktemp -d)
node hub.mjs doctor
node hub.mjs run posix-baseline@1.0.0 > "$lab/host.json"
node hub.mjs verify "$lab/host.json"
node -e 'console.table(require(process.argv[1]).results)' "$lab/host.json"
```

Check that `target` is `host`. The report lists four probes without timing limits. For the pipe, compare `p99_ns` (the 99th percentile) with `max_ns` (the slowest sample). A reading of zero can reflect the clock’s resolution.

**If the five slowest pipe transfers exceed a limit, can p99 still pass?**

<details>
<summary>Check your answer</summary>

Yes. The [probe](../runtime/probes.c) sorts 500 durations from fastest to slowest and takes the 495th as p99. A sample at the limit passes. If six samples exceed it, p99 also exceeds it. A passing p99 still allows slower individual transfers.

</details>

## 2. Test a 1 ns limit

The pipe can transfer the right value and still exceed its timing limit. These commands accept exit code 1 when a check fails. If you see exit code 2, stop and check stderr for a setup or verification error.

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

If the token arrives intact but `p99_ns` exceeds 1, `status` stays `pass` while `withinBudget` and `passed` are both `false`. Verification still returns `consistent: true` because the result matches the measurements and the workflow’s limit.

## 3. Find matching workflows for mailbox.c

```bash
node hub.mjs match examples/mailbox.c
node hub.mjs show mailbox-pair@1.0.0
```

Follow the reported lines to `mailbox_update` and `mailbox_fetch`. QNX Hub suggests `mailbox-pair` because its two [probes](../runtime/probes.c) cover both API families. It scans the example without running it. In the browser, select **Find matching workflows** in **Workspace**, then select **Try mailbox.c**.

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

Confirm that `system` is `QNX`. Record the guest or board, load, release, and pulse p99. The digest identifies the bundle inputs. It can’t authenticate the runner or its readings.

## 5. Publish locally and run the new version

```bash
node hub.mjs show mailbox-pair@1.0.0 > "$lab/gated.json"
```

Edit `$lab/gated.json`. Set `version` to `1.1.0`, update the author and description, and choose a pulse limit based on your target measurements and application requirements. For a 2 ms example, use `"budgetNs": {"pulse": 2000000}`. Keep the same probes and sample count.

The following command adds the version to your local checkout. It doesn’t push changes to a remote repository.

```bash
node hub.mjs publish "$lab/gated.json"
version=1.1.0
```

Repeat **Install and measure** on the same target, then compare the reports.

```bash
node hub.mjs compare "$lab/mailbox-1.0.0.json" "$lab/mailbox-1.1.0.json"
```

A positive `deltaNs` means p99 increased. Check `withinBudget` in the second report to see whether p99 exceeded the limit. Repeat under representative load before adopting the limit.

To compare the reports in the browser, open [Workflow runs](http://127.0.0.1:4173/#runs) in the checkout that contains both versions. Use **Import report** for each file, then select the earlier run under **Compare with**.

For CI, follow the [runner guide](runner.md) to start the reviewed workflow manually from the default branch. GitHub Actions archives `qnx-hub-report.json` in `qnx-hub-<target>` after a completed measurement, even if it exceeds the limit. For all six checks together, try `board-bringup@1.0.0` in a fresh directory.

| Symptom | Next check |
| --- | --- |
| `qcc` missing or SSH rejected | Check the runner account's SDP environment, `QNXHUB_SSH` alias, keys and trusted host key. |
| Digest mismatch | Restore the original QNX Hub revision and workflow file. Reinstall in a fresh directory and check the saved digest. |
| Comparison refused | Use the same workflow ID, probes, sample count, target, system, and architecture. Host and QNX runs need separate baselines. |

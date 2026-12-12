# Check one target and keep the reports

Use this command to repeat a fixed set of workflows and both display replays. Each run creates a private directory under an existing parent. Pick a new directory for each attempt. The scripts use Node.js 22.14+ and the reviewed sources in this checkout.

## Collect a host baseline

On Linux or macOS with Bash and a C11 compiler named `cc`, run these commands from the Hub checkout.

```sh
lab=$(mktemp -d)
node scripts/target-check.mjs run "$lab/host" > "$lab/host-summary.json"
node scripts/target-check.mjs verify "$lab/host" --expect host
```

The default only runs local C builds. It never invokes SSH or `qcc`, even with QNX environment variables set. The displays use POSIX pipes. This gives you a check on the case, both receivers and four portable probe families. **A host pass provides no evidence of QNX execution.**

## Collect a QNX run

First follow the [runner guide](runner.md) on an isolated Linux runner. Use a licensed QNX SDP 8, an already booted guest or board, a dedicated SSH account and a fingerprint verified independently in `known_hosts`. Review the checked-out shell scripts and your SSH configuration before opting in. Choose a single stable endpoint, including for every repeated SSH connection.

```bash
source "$HOME/qnx800/qnxsdp-env.sh"
export QNXHUB_SSH=qnx-lab
target=x86_64
lab=$(mktemp -d)
node scripts/target-check.mjs run "$lab/native" --qnx "$target" > "$lab/native-summary.json"
```

Use `target=aarch64le` for a matching ARM64 guest. The launcher accepts a simple SSH alias or `user@host`. Use an alias for a forwarded port. Check the target with [uname](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/u/uname-target.html). The Hub accepts these processor spellings from `uname -p`.

| Target | Processor | Requested compiler variant |
| --- | --- | --- |
| `x86_64` | `x86_64`, `amd64` | `gcc_ntox86_64` |
| `aarch64le` | `aarch64le`, `aarch64`, `arm64` | `gcc_ntoaarch64le` |

Before opening SSH, the script checks for `QNX_HOST` and `QNX_TARGET` and asks [qcc](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/q/qcc.html) to link a 64-bit test program. The test requires [`__QNX__`](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/manifests.html) in the range 800–899. It never runs that program. The first SSH session checks for `QNX`, a numeric `8.x` release, the selected processor, required utilities and write/search access to `/tmp`.

The guest needs a POSIX shell with silent startup, `uname`, `mktemp`, `cat`, `wc`, `chmod`, `rm` and `dd`. It must allow running temporary binaries in `/tmp`. Each subsequent session repeats the OS and processor checks before staging one file. SSH uses batch mode, strict host key checking, no PTY and no forwarding. The [probe launcher](../runtime/run.sh) streams the executable over stdin. The [replay launcher](../replay/run.sh) appends the event stream and uses `dd` to separate the binary. Replay exchanges updates and replies over a private QNX channel using [MsgSend](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/m/msgsend.html), MsgReceive and MsgReply. A full native campaign uses 14 SSH sessions including preflight.

## Read the result

| Exit | Status | Interpretation |
| --- | --- | --- |
| 0 | `pass` | Every selected workflow and both replay pairs met the expectations below. |
| 1 | `fail` | All reports are present. A probe, example p99 limit or replay expectation failed. Check `failedProbes`, `reproduced` and `fixedFirstMismatch`. |
| 2 | `incomplete` | The preflight or a job could not finish. Completed reports remain available. Later jobs are marked `skipped`. |
| 2 | No JSON | Bad arguments, invalid evidence, unreadable sources or a filesystem error. Check stderr. A directory without a manifest is unfinished. |

Read `preflight.detail` for a setup failure. After preflight, an incomplete check identifies the first missing report. Repeat that recipe with the [runner guide](runner.md) or run the [display separately](replay.md#on-qnx-8) to see private compiler and SSH diagnostics. A pair is saved only when both launches finish. A complete measured failure allows subsequent checks to run. An incomplete run always takes precedence over an earlier failure.

The campaign uses these [versioned recipes](../registry) in order.

| Runs | Workflows |
| --- | --- |
| Both | `posix-baseline@1.0.0`, `clock-check@1.1.0`, `lock-path@1.0.0`, `pipe-check@1.0.0`, `shared-memory@1.0.0` |
| QNX only | `mailbox-pair@1.0.0`, `message-reply@1.0.0`, `pulse-delivery@1.0.0`, `board-bringup@1.0.0` |

Each recipe retains its sample count and example timing limits. Inspect individual reports for actual p99 values and correctness. A missed example limit can reflect load or scheduling. Use project-specific limits for acceptance testing.

Both targets run the [eight updates](../replay/late-score.json) through the scoreboard and platform receivers in legacy and fixed modes. The legacy report must record the deliberate failure at event 5 and show exactly `[7,8,10,12,9,13,13,14]`. A legacy report with `passed: false` is expected. The fixed version must hold 12 at event 5 and agree with the replay oracle throughout. Both must advance to 13 at event 6.

## Verify a copy or compare targets

Keep the summary outside the evidence directory. Record its `manifestSha256` separately through a trusted channel together with the Hub revision. Give the reviewer the whole directory, including `manifest.json`. Preserve bytes and filenames. Use the same trusted checkout to audit the copy offline, substituting the previously recorded digest for the shell variable below.

```sh
node scripts/target-check.mjs verify "$lab/native" --expect x86_64 --sha256 "$trusted_digest"
node hub.mjs verify "$lab/native/mailbox-pair.json"
```

The verifier derives the expected file list from the local campaign, rejects extra files and missing required evidence for a completed run, checks file hashes, rebuilds bundle digests and recomputes verdicts against the local recipes, replay sources and case. It returns the same status as the recorded campaign, including exit 1 or 2. The optional `--expect` prevents accepting a host run when a specific QNX target is required. Without an independent digest, the check only establishes internal consistency. Even a matching hash cannot authenticate the runner or prove the origin of measurements. Review timings and licensing before sharing.

With both directories on the same workstation, [compare](compare-targets.md) the recorded outputs.

```sh
node scripts/compare-targets.mjs "$host_dir/scoreboard-pair.json" "$native_dir/scoreboard-pair.json"
node scripts/compare-targets.mjs "$host_dir/platform-pair.json" "$native_dir/platform-pair.json"
```

The [automated checks](../tests/target-check.test.mjs) run the host builds and use isolated stand-ins for both native targets, including failures and interrupted output. An actual native result requires a prepared QNX runner.

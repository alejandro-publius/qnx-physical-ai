# Run probes on QNX OS 8

A Linux runner cross-compiles the [fixed probes](../runtime/probes.c) with a licensed QNX SDP 8 installation. The [launcher](../runtime/run.sh) sends one executable over SSH to an already running [QEMU guest](https://qnx.com/developers/docs/qnxeverywhere/com.qnx.doc.target_images/topic/qsti_qemu/about.html) or board. All timings come from the target.

## Check the runner and target

Linux needs Bash, Node.js 22.14 or newer and OpenSSH. The target needs an SSH server and a POSIX shell. Give the runner account a dedicated key. Verify the host fingerprint independently before adding it to `known_hosts`. Keep credentials and license files outside the repository. Use an SSH alias for a forwarded QEMU port or IPv6.

From the Hub checkout, adjust the [SDK path](https://qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.prog/topic/devel_OS_version.html) and replace `qnx-lab` with your alias or `user@host`.

```bash
source "$HOME/qnx800/qnxsdp-env.sh"
export QNXHUB_SSH=qnx-lab
node hub.mjs doctor
qcc -V
ssh -T -o BatchMode=yes -o StrictHostKeyChecking=yes "$QNXHUB_SSH" '
  set -e
  uname -s
  uname -r
  uname -p
  for tool in mktemp cat wc chmod rm dd
  do
    command -v "$tool" || exit 1
  done
  test -w /tmp
  test -x /tmp
  ulimit -a
'
```

Check for `qcc`, `sdp` and `sshAlias` set to `true` in the local diagnostics. The first three remote lines should show `QNX`, a numeric `8.x` release and the [processor](https://qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/u/uname-target.html). On a board, `uname -m` can report the board name.

| Target processor from `uname -p` | Hub target | [qcc variant](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/q/qcc.html) |
| --- | --- | --- |
| `x86_64`, `amd64` | `x86_64` | `gcc_ntox86_64` |
| `aarch64le`, `aarch64`, `arm64` | `aarch64le` | `gcc_ntoaarch64le` |

Review the [shell limits](https://qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/k/ksh.html) for open files, stack and memory. The directory checks cover write and search access. The first run also tests whether target policy permits execution from `/tmp`.

## Start a native run from a local shell

Choose the matching target. This recipe collects 200 samples for each of the six probes without a timing budget.

```bash
target=x86_64
lab=$(mktemp -d)
node hub.mjs install board-bringup@1.0.0 "$target" "$lab/project" > "$lab/install.json"
digest=$(node -p 'require(process.argv[1]).digest' "$lab/install.json")
launcher="$lab/project/.qnxhub/run.mjs"
```

Review the generated files. The launcher checks the bundle offline against your install record before running the probes.

```bash
node "$launcher" --verify "$digest" &&
  node "$launcher" "$digest" > "$lab/report.json"
```

Exit 0 means all checks passed. Exit 1 preserves a report for a failed check or budget. For either result, run `node hub.mjs verify "$lab/report.json"` from the same checkout. Exit 2 means setup or execution failed. Read stderr and discard the incomplete output. See the [codelab](codelab.md) for setting a budget.

## Run through GitHub Actions

1. Review and commit `$lab/project/.qnxhub/` and `$lab/project/.github/workflows/qnx-hub.yml` at the root of a trusted private repository on its protected default branch. The native workflow skips forks and requires that exact branch.
2. [Restrict runner access](https://docs.github.com/en/actions/how-tos/manage-runners/self-hosted-runners/manage-access) to the reviewed workflow. Keep this runner isolated from untrusted jobs. [Labels](https://docs.github.com/en/actions/how-tos/manage-runners/self-hosted-runners/apply-labels) route jobs only. Assign all four labels `self-hosted`, `linux`, `qnx8` and the Hub target. The last describes the remote processor.
3. Start the runner with the same SDP environment, SSH configuration and `QNXHUB_SSH`. A service needs these in its own environment. [Dispatch manually](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow) from the default branch. Completed measurements archive `qnx-hub-report.json` in `qnx-hub-<target>`, including failed checks.

## Troubleshooting

| Symptom | Next check |
| --- | --- |
| Missing compiler or variant | Repeat the SDK setup and `qcc -V` as the service account. Check its license access. |
| SSH rejection | Check the alias, port, key and independently verified host fingerprint. Keep strict host checking enabled. |
| Transfer or launch failure | Check free space, target executable policy and the QNX runtime libraries. Keep noninteractive shell startup silent on stdout. |
| Pipe failure or timeout | Check the [pipe manager](https://qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/p/pipe.html) and target load. The native launcher allows five minutes and the Actions job allows ten. |

## What we tested

The portable probes ran locally on macOS and in GitHub Actions on Ubuntu. See the [recorded results](evidence/README.md). The [runner tests](../tests/runner.test.mjs) simulated QNX compiler and SSH dispatch. Both native bundles passed offline verification. We have yet to cross-compile and run the native workflow against a QNX guest or board.

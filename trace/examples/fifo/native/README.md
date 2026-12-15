# Reproduce the QNX pulse checks

## Read the stored evidence

Use Node.js 22.14+ from the parent folder containing `check.mjs`. No package installation or network is needed.

~~~sh
node native/verify.mjs
node native/verify.mjs --rule 8
node native/verify.mjs --rule lease --limit-us 1000 --junit deadline.xml
~~~

Exit 0 means all requested checks passed. Exit 1 indicates a decision or timing failure. Exit 2 covers bad input, inconsistent evidence or an existing output path. The second example detects four false alerts. The third detects all 16 intentionally paused cases. The limit is inclusive and applies to the current send through the timestamp immediately before the final decision. The eight-bit test and the ticket test use the same observations. Muting alerts is a simulated negative control.

The four folders in `../evidence` correspond to independent x86-64 guest boots on December 15, 2026 UTC. Each includes a random run ID, system page CPU count, serial log, source, launch snippet, program and image hash records, host clock bounds and an outer checksum file. The checker pins that file, recomputes the stored source and log hashes, checks the guest marker and compares the C source with the current files. The ELF, SDK and virtual disks are excluded. The program and image records describe their build-time digests. The offline verifier cannot recreate process provenance, prove who ran a machine, or inspect missing binaries.

| Experiment | One vCPU | Two vCPUs | Scope |
| --- | --- | --- | --- |
| FIFO | [Log](../evidence/replay-1/serial.log) | [Log](../evidence/replay-2/serial.log) | One process, actual QNX pulses, 22 control and 211 reuse orders per boot |
| Bridge | [Log](../evidence/bridge-1/serial.log) | [Log](../evidence/bridge-2/serial.log) | Two processes, 16 controlled pairs per boot, 8 gaps × 2 pause settings |

The host controls use an array for FIFO and pipes for the bridge. The [AArch64 build log](../evidence/aarch64-build.txt) records a separate cross-compile with `qcc -Vgcc_ntoaarch64le`. No Arm guest or hardware execution is claimed.

## Build on a licensed QNX SDP 8.0 host

Use a disposable x86-64 QNX 8.0 guest with no network adapter, or a test guest you control. Initialize the SDK on your host. From the FIFO directory use Bash, Python 3 and qcc. This path builds the programs without requiring the original Mac tools.

~~~sh
source "$HOME/qnx800/qnxsdp-env.sh"
for name in replay bridge; do
  digest=$(python3 -c 'import hashlib,sys;print(hashlib.sha256(open(sys.argv[1],"rb").read()).hexdigest())' "src/$name.c")
  qcc -Vgcc_ntox86_64 -std=c11 -O2 -Wall -Wextra -DHUB_REQUIRE_QNX "-DHUB_SOURCE=\"$digest\"" "src/$name.c" -o "$name"
done
python3 -c 'import secrets; print(secrets.token_hex(16))'
~~~

Place the two executables in a new executable directory in the guest through your normal deployment process. From there run `./replay RUNID` and `./bridge RUNID` with different 32-character lowercase hex IDs. Use a fresh ID for each run. Save each program's standard output separately. The bridge forks one child and creates two channels in the parent. It needs permission for channel creation and local cross-process connections. The test uses synchronous messages as a barrier. Do not treat its time measurements as isolated kernel costs.

To verify separate stdout files on the host, run `node check.mjs verify replay.txt`. For the second file substitute the expected bridge run ID below. These checks validate structure and outcomes. They do not turn an imported file into a bundled capture.

~~~sh
node --input-type=module - bridge.txt RUNID <<'JS'
import './src/pairs.js';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const hash=createHash('sha256').update(readFileSync('src/bridge.c')).digest('hex');
const x=Pairs.parse(readFileSync(process.argv[2],'utf8'),hash,process.argv[3]);
console.log(x.kind,x.run,x.rows.length,'pairs checked');
JS
~~~

## Reproduce the recorded launch

The reference host was an Apple Silicon Mac with an existing, licensed QNX SDP 8.0 Linux toolchain in a dedicated VM. The QNX guest ran in QEMU TCG with no network and an ephemeral disk snapshot. See [build.sh](build.sh) for the complete qcc and mkqnximage flags, [run.sh](run.sh) for QEMU arguments and [cores.c](cores.c) for the actual CPU count. The serial-only build changes the generated startup in the temporary image. It leaves the SDK source alone.

The following optional path uses the private Mac-QNX launcher and its existing local images. It checks for that installation and exits if it is absent. It installs no software. Use absolute paths. Run each command from the FIFO folder with QNX_HUB_PROJECT pointing to the directory containing Mac-QNX.

~~~sh
/bin/bash "$PWD/native/run.sh" replay 1
/bin/bash "$PWD/native/run.sh" replay 2
/bin/bash "$PWD/native/run.sh" bridge 1
/bin/bash "$PWD/native/run.sh" bridge 2
node native/verify.mjs --capture path/to/new/run
~~~

These runs create new directories under native/runs. Review them separately. A new run has no pinned receipt in this release. Do not replace the bundled recordings.

## Decode the evidence

The FIFO order lists O (open and send), C (close), D (dequeue) and K (check). K rows contain event index, held and latest request IDs, pending bit, held slot and generation, latest slot and generation, expected, original and repaired decisions. The independent model checks all 677 decisions per boot.

In [bridge.c](../src/bridge.c) the child publishes a pulse and synchronizes with its parent through MsgSend. The observer takes the pulse via MsgReceivePulse. Its first reply acknowledges receipt while leaving the ticket reserved. Intermediate checks release their own tickets. The final reply permits the sender to release the last ticket and the original held ticket. The sender verifies reuse after acknowledgment.

Each PAIR row contains the request gap, requested pause in milliseconds, current ID, slot, full generation, old and current tickets, a collision mask for counter widths 0–9, stale and current ticket decisions, a third-reservation refusal flag and five monotonic timestamps in nanoseconds. In order these times are initial send, initial observation, current send, current observation and check. The full generation travels in the payload. The guard compares selected low bits. The separate ticket rule sees only slot and ticket.

The timestamps bracket application events including synchronization. The 3 ms pause is injected after observation. QEMU timings are unsuitable for promises about hardware. The single-owner protocol assumes reliable acknowledgments, a bounded outstanding set and a willingness to stop when no ticket is free. Loss, restart and concurrent writers are open questions.

The native verifier checks the independently predicted mask, ticket state, chronology, positive controls, workload total and clean completion. The browser reparses the included transcripts and recomputes case outcomes. For a source or file-integrity audit use the CLI.

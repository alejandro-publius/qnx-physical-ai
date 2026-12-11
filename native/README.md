# Native observation broker

This module answers a narrow question when reviewing a simulated parcel-inspection run: **was the observation stream healthy enough, on this sample, to continue its replay?** It emits evidence, not motion commands. Nothing opens a robot device, addresses a controller, or drives hardware. `CONTINUE` is a replay label, not a safety certification.

## Reproduce the portable reference

```sh
make -C native test
native/build/parcel-host < native/example.csv
```

The golden trace goes from a clear aisle through a near observation, an explicit dropout, a duplicated sequence and an epoch restart. The same twelve input rows can be fed unchanged to the QNX client. The host process is single-process portable C, **not a QNX emulator or target measurement**.

## Observation contract

- Each line is `tick,epoch,seq,kind,value`. An exact first header is optional. Line endings may be LF or CRLF. Integer fields are 1–10 ASCII digits, at most 2,147,483,647. Identities are positive; sample distance is nonnegative integer mm; `gap` and `restart` take zero.
- Begin in epoch 1 at tick and sequence 0, already holding. A fresh observation must have a tick strictly above the last accepted tick; gaps in *ticks* alone do not imply lost packets. It must be in the current epoch; its sequence normally increments by exactly one.
- A sample at or above 300 mm increments a saturating clear streak. Its second consecutive clear observation changes the replay verdict to `CONTINUE`. Exact 300 is clear; 299 is not. Explicit dropout, near, malformed, wrong epoch, stale tick or repeated/backwards sequence clears the streak.
- A forward sequence jump consumes its new watermark but yields `HOLD,seq_gap`; it does not count as a clear sample. A valid restart must name exactly the next epoch; its positive sequence becomes the new baseline. No other identity error advances either watermark. Structural errors output `0,0,0,HOLD,malformed`; valid rows echo their actual identity.
- One input row produces one output row, with a reason. An empty file has zero events. An empty or malformed row is a real rejection, not a comment. A second header, a NUL byte, and a record too long for the bounded 192-byte reader are rejected. No wall-clock arrival deadline is inferred in the portable replay.
- Receipt fields: `tick,epoch,seq,verdict,reason`. Reasons: `clear`, `recovering`, `near`, `gap`, `restart`, `seq_gap`, `stale_seq`, `wrong_epoch`, `stale_tick`, `malformed`.

## QNX OS 8 target

From a supported host with a licensed, initialized SDP 8 toolchain:

```sh
make -C native qnx QNX_VARIANT=gcc_ntox86_64
# For an AArch64 target, use QNX_VARIANT=gcc_ntoaarch64le.
```

Copy `native/build/parcel-qnx` and the example CSV to an authorized QNX 8 lab target. In one guest terminal run `./parcel-qnx serve`. Wait for `parcel-replay-v1 ready` on stderr. In a second guest terminal:

```sh
./parcel-qnx feed < example.csv > verdicts.csv
```

For optional **observed guest timing only**, start a fresh service, then use `./parcel-qnx feed --timings < example.csv > verdicts.csv 2> timings.csv`. Every row of `timings.csv` is one local synchronous round trip in monotonic nanoseconds; it includes the setup of the client timeout, kernel IPC, parsing, policy and reply generation, and excludes writing the results to stdout. These are neither worst-case execution times nor sensor-to-actuator latency. Only interpret timing from a successful run on the described target. Interrupt or send SIGTERM to the dedicated service when finished. Use a **new service for each independent trace** to begin with a fresh epoch; sessions are not isolated from each other.

The server registers `/dev/name/local/parcel-replay-v1`, receives typed, versioned, length-checked fixed frames, processes one event at a time and replies with the receipt. The client requests a two-second timeout on blocked send/reply and aborts rather than fabricating a result. An explicit `gap` row yields `HOLD`; this timeout does **not** independently discover that a silent producer will never send another observation. Disconnect discards the streak, not watermarks. A local fixed frame is intentional; there is no remote socket, on-device motor control, dynamic allocation in the policy, or license redistribution. Use an isolated, approved target: this prototype does not authenticate clients. On policy-controlled images the local channel name may require specific approved pathspace/public-channel abilities; do not disable the target's security policy to make the demo work.

Official QNX references: [named IPC and permissions](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/n/name_attach.html), [receive metadata](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/m/_msg_info.html), [timer semantics](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/t/timertimeout.html), [SDP 8 compiler and variants](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/q/qcc.html).

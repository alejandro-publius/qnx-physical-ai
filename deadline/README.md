# Silence as its own event

In an observation stream, **“nothing arrived” is not a kind of observation**. The prior native replay could HOLD on a reported gap, but it could not make an absent producer send a gap. This module adds a single-writer simulation watchdog around the unchanged native policy. It emits an independent, one-shot HOLD when the caller's monotonic clock reaches a configurable maximum interval between valid arrivals. It has no hardware interface.

## Try one interrupted run

```sh
make -C deadline test
make -C deadline demo
```

The demo sends two clear arrivals, then only advances the simulated clock. At 120 ns it emits `HOLD,silence` even though no sensor message arrives. At 130 ns there is no duplicate. A late reading starts recovery instead of clearing the hold. The fixture also shows an arrival exactly when the next deadline is due, an epoch restart, and an intentionally late scheduler wake. These tiny nanosecond numbers are **synthetic logical time**, not measured latency.

To use your own timeline:

```sh
deadline/build/deadline-replay 100 [start_ns] < timeline.csv
```

Omit the bracketed parameter to start at 0. The first two columns of each row are lowercase control operations:

- `127,advance`: the scheduler wakes at logical time 127, without any producer row.
- `127,observe,3,1,3,sample,950`: arrival at clock time 127 with the unchanged native CSV observation `3,1,3,sample,950`.
- Optional first header `at_ns,action,observation`. Times must be 1–20 unsigned decimal digits representable as a `uint64_t`. A malformed control row is a replay-script error. A well-formed `observe,` action carrying a malformed observation yields a HOLD receipt. Every output row carries committed sensor identity. `due_ns` is populated for silence only: compare it with `at_ns` to see when the scheduler noticed the expiry.

For an extracted module, pass `NATIVE_DIR=/path/to/parcel-native-policy` to make. It reads `observation.h` and `observation.c` from that directory and does not modify them.

## Policy contract

| Condition | Deadline and broker behavior |
|---|---|
| Startup with valid cadence | Already HOLD; arm one deadline at start + cadence, even without a first sender. |
| Fresh in-order sample | Re-arm at arrival + cadence. A near reading still means alive, but resets clear streak and HOLDs. |
| Valid next-epoch restart | Re-arm and reset streak; the restart sequence anchors the new epoch and does not count as a clear reading. |
| Repeated/backward sequence, old epoch, stale sensor tick, malformed input, explicit gap, or skipped sequence | HOLD per native policy; these do not buy more time. A forward skip can still move native identity per the existing policy. |
| Clock reaches/passes an armed deadline | Emit one `HOLD,silence`, reset clear streak without fabricating any sensor sequence or tick, disarm. |
| Arrival at exactly the due time | Expiry receipt first, then the arrival's receipt. It is the **first** potential clear sample of recovery, not the second. |
| Earlier scheduler callback for a deadline already replaced | No expiry while `now_ns` remains below the current deadline. Do not disarm it. |
| Clock goes backwards | `HOLD,clock_regression`; no observation/epoch is committed, no time moves backwards, a pending deadline remains pending. |
| Zero cadence or startup overflow | Invalid configuration; never arms. |
| A re-arm would overflow unsigned 64 bits | `HOLD,deadline_overflow`; no new identity is committed, no numeric wrap, and an already pending finite deadline can still expire normally. |

Only the scheduler supplies logical arrival/wake time. The publisher's sensor tick is an independent sequence-quality check and never controls lateness. The watchdog assumes one writer and its API is deliberately synchronous. The caller schedules `wd_next_deadline()` and calls `wd_advance()` even if nobody calls `wd_observe()` again. Consume both receipts in order when a call produces two; a call that emits no receipt does **not** grant permission to continue. Two clear samples must qualify before the next due time to return CONTINUE.

These labels only describe a simulated parcel-inspection run. They do not control hardware, establish deadline guarantees, or certify safety. The clock is controlled by the test driver, and `deadline-replay` does not wait on a wall clock or start any background task.

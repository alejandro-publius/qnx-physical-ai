# Timed QNX relay: silence without a producer message

This is an **opt-in QNX service** for replaying simulated parcel observations. It has no actuator or hardware interface. It uses the existing `parcel-qnx feed` binary, v1 local endpoint and request/reply layout. The existing `parcel-qnx serve` binary and host replay still have their original deterministic, untimed behavior. **Use either server, never both at once**: they bind the same local name so a producer can switch servers without changing.

The guest adapter is source only until built and exercised on an authorized QNX SDP 8 target. The portable test exercises the exact relay loop against a scripted clock/receiver; it does not prove kernel or timer behavior.

## Host verification

```sh
make -C target-watchdog test
```

Pass `NATIVE_DIR` and `DEADLINE_DIR` when those modules are not adjacent. The seam checks timeout with no sender, early/control wakes, one-time expiry, expiry-before-arrival, deadline disarm/re-arm, disconnect and bad-frame recovery, relay errors, numeric limits and legacy-equivalent receipts when the clock never expires. The same timed relay code is compiled into the QNX service with a different I/O backend.

## QNX SDP 8 build and guest evidence

From a licensed toolchain host (example x86-64; on ARM64 select `gcc_ntoaarch64le`):

```sh
make -C native qnx QNX_VARIANT=gcc_ntox86_64
make -C target-watchdog qnx QNX_VARIANT=gcc_ntox86_64
```

Copy **both binaries** to an isolated QNX OS 8 lab guest. In the guest, run the new watcher and wait for `parcel-replay-v1 watchdog ready`:

```sh
./parcel-qnx-watchdog 3000000000 > watchdog-guest.csv
```

In a second guest shell, promptly open a feed that sends two samples, stays connected but silent for four seconds, and then resumes:

```sh
{
  printf '%s\n' '1,1,1,sample,500' '2,1,2,sample,500'
  sleep 4
  printf '%s\n' '3,1,3,sample,500' '4,1,4,sample,500'
} | ./parcel-qnx feed > feed-guest.csv
```

Check that `feed-guest.csv` has recovering → clear → recovering → clear as the four result reasons. In `watchdog-guest.csv` verify a `receive_timeout,...,HOLD,silence` row between the decisions for sequence 2 and sequence 3; it must not be synthesized by the feed. A guest left idle longer than the cadence before starting the feed can also emit a distinct startup silence row (sequence 0). Stop this dedicated watcher (Ctrl+C or scoped SIGTERM) after capture. The watcher uses default signal termination and flushes each audit row; termination does not guarantee completion of in-flight I/O and is not an application-level shutdown handshake.

Capture the two CSVs, OS and CPU, cadence, and measured due/actual times. Do not cite timing or target support if kernel arm, clock capture or audit fails. The service is deliberately local-only, unauthenticated, single-stream, and intended for an isolated, approved lab guest. A protected guest may require approved public-channel/pathspace abilities for the same local endpoint; do not disable protections to get a result.

## Which clock does what?

- **Payload `tick`** remains the producer's strictly increasing observation watermark. It is not a wall timestamp and cannot extend the cadence by jumping forward.
- **Server `at_ns`** is the receiving process's `CLOCK_MONOTONIC` reading. The server uses this for deadline arithmetic. It does not measure the sensor's acquisition time, and the host simulator's logical times are not comparable.
- **`due_ns`** is the scheduled monotonic expiry (present only on the expiry row). `at_ns - due_ns` for a silence row shows when this guest observed the expiry, not a guarantee about maximum wake delay.
- **`source`** records the path that observed expiration: `receive_timeout`, `before_wait`, `control_wake`, or `arrival` (expiry before the reply on a tie). If a control/arrival wins a kernel race, time is still checked before processing the input. Only a real `ETIMEDOUT` is labeled `receive_timeout`.
- Audit has committed watermarks and an extra silence row with no request attached; the feed's reply still echoes the input row IDs. A reply can be lost after adjudication. `reply_lost` in the audit means the relay resets recovery without pretending the client got an ACK.

## Native receive semantics

The QNX thread owns the clock and the watchdog. For each armed wait, it configures a one-shot absolute **receive** timeout with `TimerTimeout(CLOCK_MONOTONIC, TIMER_ABSTIME | _NTO_TIMEOUT_RECEIVE, ...)` immediately before `MsgReceive`. Do not insert any other syscall in that boundary: QNX ties the timer to the next blocking call. The receive wait is re-armed after unrelated pulses and interruption. An unarmed wait is truly unarmed. Expiry never calls `MsgReply` on a fabricated receive ID or tricks the producer into creating a gap row. Timeout/setup/read failures are surfaced; this is not a design for physical control or certified deadline enforcement.

References: [QNX SDP 8 TimerTimeout](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/t/timertimeout.html), [MsgReceive return paths](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/m/msgreceive.html), [local named channel abilities](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.lib_ref/topic/n/name_attach.html).

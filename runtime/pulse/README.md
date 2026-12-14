# QNX Hub · pulse review

A synthetic display starts a request, queues a notification and then closes the request. A reader takes one notification at a time and checks it. It can pause between those two operations. Only a still-open request may raise an alert for its own notification.

In this export `selection.json` remembers the exact order, slot count, step and policy. Each P alternates between opening and closing. Each R alternates between taking a pulse from the queue and checking it. A take requires a queued pulse. All events within each stream preserve their order.

## Run this case

Use Node 22.14+ and a C11 compiler named `cc` on macOS or Linux. Inspect the files, then run from the extracted kit.

```sh
node verify.mjs
node verify.mjs 3
node inspect.mjs
```

The first command compiles the selected case and checks the chosen policy. The second checks the versioned policy on the same order. A failed policy exits 1, a passing policy exits 0 and malformed evidence or a build failure exits 2. In the inspector, use b and n to step, f to jump to the first wrong decision, or enter a step number.

Open this directory in VS Code. **Run and Debug → Replay selected step** uses the built-in JavaScript debugger. Inspect `current`, `decision` and `repaired`. Continue and use the integrated terminal for the next step. **Tasks → Run Task** includes both checks. The optional native C launch configuration needs CodeLLDB. Set a breakpoint in `evaluate`.

```sh
cc -std=c11 -O2 pulse.c -o pulse
./pulse > receipt.json
node verify.mjs --receipt receipt.json 3
./pulse --sweep 3 2
```

The last command enumerates all 211 legal orders of three requests sharing two IDs. It reports failing orders for the open flag, slot ID, both together and both plus a generation. The limit for C enumeration is six requests. The browser uses exact integer counts of paths through an event graph up to 16. Counts do not predict field failure rates.

## Why the smallest check changes

The export includes `minimum.h`. The model tries all eight subsets of three inputs (open flag, ID equality and generation equality). For each subset, it asks whether identical observations could require opposite decisions. A subset with such a collision cannot support a correct stateless decision function. For this model a conjunction of the smallest sufficient subset works. Each C check within the configured scope also compares that function with the full serial.

For the default three requests and two slots, order 211 step 11 should alert, while order 129 step 7 should not. Both present open ID 1 with an ID 1 notification. Only the generation distinguishes them among the three available signals. The generated rule is specific to the selected request bound and rotating pool, with no generation wrap, loss or state outside the example.

## QNX OS 8.0

On a host with a configured QNX SDP 8 toolchain build with `qcc -Vgcc_ntox86_64 -std=c11 -O2 pulse.c -o pulse` or `qcc -Vgcc_ntoaarch64le -std=c11 -O2 pulse.c -o pulse`. Copy the executable to a compatible QNX 8 guest or board and run `./pulse > receipt.json`. Import the resulting file in Hub or use the receipt command above. Keep the build log and serial output for provenance. The target field alone is a self-report.

A single replay creates a private channel and uses equal-priority MsgSendPulse and MsgReceivePulse calls on QNX. Host runs use an in-memory queue. The sweep uses model state on either platform. The order is scripted. This does not measure scheduler timing, queues under pressure or pulse losses.

## Compare independent recordings

The baseline follows the published two-request experiment in [ECG Replay Lab](https://github.com/jeerun/ECG-Replay-Lab/blob/1d56a57fb2f3b6c791439512f615e907fe4251ee/docs/WATCHDOG.md). Its request IDs 41 and 42 are distinct. Save a raw `pulse-race-host.txt`, `pulse-race-1.txt` or `pulse-race-2.txt` from [that revision](https://github.com/jeerun/ECG-Replay-Lab/tree/1d56a57fb2f3b6c791439512f615e907fe4251ee/evidence). Run `node verify.mjs --capture path/to/file.txt`. Hub checks the published digest and recomputes the events, state and outcomes. These recordings belong to the upstream project. No upstream code or captures are included here.

The extension explores a different contract in which a bounded pool recycles identifiers. Request 3 can own the same slot as request 1. The generation must travel with the notification, remain stable until checked, and never wrap while that notification can still arrive. In this example the payload is the complete serial and generation is derived from it. The receiver cannot infer a missing generation from a slot alone. This is an engineering exercise with synthetic data and no patient or clinical use.

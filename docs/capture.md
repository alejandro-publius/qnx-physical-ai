# Record display values from C

The [warehouse counter](../examples/trace-client.c) tracks jobs waiting at a loading dock. A retired feed can still deliver a queued callback. The program records the two digits stored in the panel after each arrival, including callbacks it ignores.

## Reproduce the host recordings

Run from the Hub checkout on macOS or Linux with a C11 compiler named `cc` and Node.js 22.14 or later. The following commands create a fresh directory and stop on a failed capture.

```sh
set -eu
out=$(mktemp -d)
cc -std=c11 -I runtime examples/trace-client.c -o "$out/trace-client"
"$out/trace-client" legacy > "$out/legacy.csv"
"$out/trace-client" fixed > "$out/fixed.csv"
"$out/trace-client" control > "$out/control.csv"
node scripts/traces.mjs "$out/legacy.csv" "$out/fixed.csv"
echo "$out"
```

Open [Trace comparison](traces.md), choose **Import CSV**, and select `legacy.csv` for Before and `fixed.csv` for After. The command above checks the same recordings and exits 0 when After matches at every event.

| Recording | Expected result |
| --- | --- |
| Legacy | At event 5 the retired feed replaces 26 with 19. The next fresh update restores agreement at event 6 with 23. |
| Fixed | The active feed check keeps 26 at event 5. All eight outputs match the reference. |
| Control | The legacy code receives six arrivals. Removing the delayed callback and duplicate leaves six matching readings. |

The control has different inputs. Use **Try control** in the built-in example to inspect it independently. Pairing its CSV with either eight-event recording produces an incomplete-pair error.

For a single JSON file, run the [study generator](../scripts/capture-study.mjs) without arguments. In the same shell, run

```sh
node scripts/capture-study.mjs > "$out/study.json"
```

The generator writes a `qnx-hub/capture-v1` object to standard output. It includes `source` set to `Host C`, a `hashes` object and three CSV strings named `legacy`, `fixed` and `control`. Use the individual CSV files for **Import CSV**.

## Add the recorder to an application

Include [hub_trace.h](../runtime/hub_trace.h) and give each capture one writer and a dedicated output stream. Keep diagnostics on a separate stream.

1. Call `hub_trace_begin(&trace, stream)` with a `struct hub_trace trace`. It writes the exact header `generation,sequence,value,observed`.
2. Process each arrival. Read the number actually presented by the application after processing finishes. Call `hub_trace_record(&trace, generation, sequence, value, observed)` once per arrival, even when the display stays unchanged. Keep the incoming value and the readback separate.
3. Call `hub_trace_end(&trace)` to flush the stream. The caller owns the stream and must also check `fclose(stream)`. Each recorder function returns 0 on success or −1 on failure. Discard the entire recording if a call or close fails.

Record 1–64 events per run. Generation and sequence each range from 1 to 999. Incoming and displayed values each range from 0 to 99. Start each revision from the same state and deliver the same events in the same order. [Trace comparison](traces.md) explains the reference rule, recovery criteria and CI exit codes.

The example reads an in-memory panel on the host. It cannot establish physical display timing, QNX execution or the origin of a supplied recording. The source hashes help identify the example files. They cannot authenticate the machine or prove that a capture is complete.

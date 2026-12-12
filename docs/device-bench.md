# Does a broken segment always make an invalid number?

Open **Devices** and select **Reproduce 0005 → 0009**. On a seven-segment display, forcing the upper-right bar on makes a 5 look like 9 and a 6 look like 8. A test that merely rejects malformed glyphs will miss every one of those errors.

## Try a different fault

1. Select one or four digits. Choose the digit position and the segment to hold on or off.
2. Pick a start count and duration. Use the timeline to inspect the clean and affected displays before, during and after the interval.
3. Select **Test the full range**. The sweep compares all seven bars in both states at the chosen position. Select any cell to replay its first observable change.
4. Export the case for a repeat run. Export the report for a review that includes the sweep. The browser checks the report against its model when opening it again.
5. Select **Check all 70 host cases**. The browser recomputes the full sweep for each of five positions across both sample programs. It compares the first mismatch and counts with the [stored summaries](../web/bench-study.json).

## Interpret the results

The four-digit test with segment B on in the ones position produces 2,000 wrong values in 10,000 counts. All are valid-looking numbers. In contrast, the middle segment outage in the [original recording](display-lab.md) lasts one count and turns an 8 into 0.

| What the observer sees inside a fault window | Full campaign |
| --- | ---: |
| Another valid number | 56,014 |
| A pattern that cannot be decoded as a number | 224,056 |
| The same visible number | 280,070 |
| Total count readings across the 70 cases | 560,140 |

These counts describe exhaustive single-segment faults over the specified ranges. They give no probability of a defect in the field. A digit is an output of the pin model. There is no physical sensor, display, driver timing, or QNX kernel in this experiment.

## Check a custom case against compiled C output

Use the pinned checkout in [the display lab](display-lab.md). Set `samples` to its location and save an exported device case as `display-case.json`. The CLI uses a zero-based position from the left and an inclusive count interval.

```sh
set -eu
results=$(mktemp -d)
node hub.mjs bench display-case.json > "$results/model.json"
node scripts/bench-study.mjs "$samples" > "$results/host.json"
diff -u web/bench-study.json "$results/host.json"
node scripts/bench-study.mjs "$samples" --case display-case.json --out "$results/traces" > "$results/custom.json"
```

The [host script](../scripts/bench-study.mjs) checks the upstream file digests and builds each unchanged C counter with the [GPIO recorder](../lab/rpi_gpio.h). It calibrates the configurable output against the original one-count fault. Each campaign run forces one output bit at the selected count and column. The program checks every byte against the model, including ten multiplex scans per count on the four-digit display. It rejects missing, extra or different bytes. The [regression test](../tests/campaign.test.mjs) also checks each modeled trace against its stored SHA-256.

The model and recorder use the same assumed pin layout. A comparison with independent physical captures would be needed to validate that assumption.

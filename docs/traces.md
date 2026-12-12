# Compare two display recordings

Open [Trace comparison](http://127.0.0.1:4173/#traces) in the local Hub or choose **Traces** in the offline viewer. The page compares numbers recorded after each arrival. It reads the CSV files locally and runs no application code.

## Inspect the warehouse example

**Load example** shows two recordings of the [warehouse counter](../examples/trace-client.c) compiled on a host. The first run accepts a delayed callback from a retired feed. The second checks which feed is active.

1. Select **event 5**. Feed 8 has already reported 26 jobs. Feed 7 now reports 19. Before shows 19 and After holds 26.
2. Select **event 6**. A fresh update reports 23. Both displays show 23. The earlier mismatch still counts.
3. Select **event 7**. The active feed repeats sequence 3 with a different value. Both displays keep 23.
4. Choose **Try control** to check one legacy recording with the delayed callback and duplicate removed. All six remaining events match. Since the inputs changed, the control is checked independently.

## Record your application

Start both revisions from a fresh state and feed each the same ordered inputs. Read the displayed number after each arrival, including any update your application ignores. Capture the complete input and the reading together. See the [C capture helper](capture.md) or produce these four columns from another language.

Choose **Import CSV**. Paste the following into **Before**.

```csv
generation,sequence,value,observed
1,5,14,14
2,1,17,17
1,6,13,13
2,2,18,18
```

Paste the same recording into **After** and change the third data row to `1,6,13,17`. Choose **Compare traces**. Event 3 should show one resolved mismatch. Before recovers at event 4. Changing a value by hand demonstrates the comparison only. Capture fresh observations to test a code change.

Each CSV accepts UTF-8 with an optional byte order mark, the exact header above, LF or CRLF line endings and 1–64 data rows. Keep each file within 16 KiB. Use unsigned decimal integers without spaces, quotes or extra columns. Keep duplicate and delayed events in arrival order.

| Field | Allowed values | Meaning |
| --- | --- | --- |
| `generation` | 1–999 | Connection or session number |
| `sequence` | 1–999 | Message number within that session |
| `value` | 0–99 | Incoming number |
| `observed` | 0–99 | Number actually shown after this message |

The first three columns must match across runs at every position. A missing cell, a different event or an unequal row count stops the comparison. If both captures omit the same events, the CSV files alone cannot reveal that gap.

## Interpret the comparison

The [Replay reference](../replay/model.mjs) keeps the value from the greatest generation and, within it, the greatest sequence seen so far. A repeated sequence in the current generation keeps the first value. A new generation can restart numbering. Use this check for displays that follow that rule.

- A **resolved** position differs from the reference in Before only. An **introduced** mismatch appears in After only. A **persistent** mismatch appears in both, even if the two readings differ.
- **Recovery** occurs within a run. After a mismatch, a newer update must match the reference and either the observed or expected number must change from the preceding position. A delayed repeat alone cannot establish recovery. A later recovery never erases a mismatch.
- **Export JSON** includes the inputs, expected and observed numbers for both runs, mismatch and recovery positions, and changes between runs. Positions start at 1. The single control has null `after` and `delta` fields. Review the values before sharing.
- **Open in Replay** sends the inputs alone to the Hub’s display examples. Use the CSV comparison to inspect your actual readings. A match cannot establish internal state, timing, the recordings’ origin or execution on QNX.

## Check After in CI

Save the recordings as `before.csv` and `after.csv`. From the Hub checkout, run either command.

```sh
node scripts/traces.mjs before.csv after.csv
node scripts/traces.mjs before.csv after.csv --json > comparison.json
```

| Exit | Meaning |
| --- | --- |
| 0 | Every After reading matched the reference. Before may have mismatches. |
| 1 | At least one After reading differed. The report is still available. |
| 2 | Arguments or inputs were invalid, incomplete or unreadable. No verdict was produced. |

The command reads regular files and rejects symlinks. Check that both capture processes completed successfully before comparing. Archive the JSON when there is a mismatch so the event numbers and readings remain available.

## Include recordings in a standalone review

To attach these recordings to a source comparison, replace the two directories below with the corresponding checkouts. Choose a new output path.

```sh
node scripts/demo.mjs --before ../app-old --after ../app-new \
  --before-csv before.csv --after-csv after.csv --out review.html
```

Open **Inspect event values** in the review. **Load example** switches to the warehouse counter. **Review supplied CSV** returns to the attached recordings. The HTML includes the recorded values and source comparison details. Check them before sharing. The author supplies the association between the recordings and source revisions.

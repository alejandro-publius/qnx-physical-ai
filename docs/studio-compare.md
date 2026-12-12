# Compare a Hardware lab run

Compare all four recordings in one Studio run with the host recordings shipped in Hub. The lab uses virtual I/O. Two recordings can match even when both reproduce the same fault.

## Try a changed reading

Open [Hardware lab](http://127.0.0.1:4173/#studio) and select **Compare runs → Try a synthetic change** in the comparison panel. The example edits one temperature in a copy of the host data. Three devices match. Expand **Climate sensor** to inspect the difference.

| Study path | Host | Synthetic candidate |
| --- | ---: | ---: |
| `/flips/4/sample/0` | 30469 | 25000 |

The fifth damaged frame now reports 25 °C instead of 30.469 °C. The recorder stores thousandths of a degree. **Download comparison** saves the verdict with `synthetic: true` and a null candidate identity. **Reset** clears the panel.

## Check a saved run

Follow [the Hardware lab instructions](studio.md) to prepare a build and capture its results. Verify the original results directory with the two expected SHA-256 values. From the Hub checkout, substitute your target, directory and digests in this command.

```sh
node scripts/studio.mjs verify TARGET RESULTS_DIR BUILD_SHA256 RESULTS_SHA256 > verified.json
```

Drop `verified.json` on the panel or select **Choose run**. The comparison stays in this tab. Expand a device to check the source path, revision and file hashes. The downloaded comparison contains the first difference for each device and the reported identity. Retain the original run for further analysis.

For the same verdict in CI, run the comparison directly.

```sh
node scripts/studio.mjs compare verified.json > comparison.json
```

| Exit | Meaning |
| --- | --- |
| 0 | All four studies match the host data. |
| 1 | At least one study differs. Inspect `devices` in the comparison JSON. |
| 2 | The file is invalid or its source identity differs. Read standard error and check the kit revision. |

## Interpret the verdict

The input schema is `qnx-hub/studio-run-v1`. Both interfaces accept a single JSON file up to 2 MiB. Each study must be a nonempty JSON object of at most 100 KiB in compact UTF-8, with safe integers for numeric values. The candidate can report `host`, `x86_64` or `aarch64le`. Source paths, revisions and the complete set of source hashes must match the reference for each device.

The output schema is `qnx-hub/studio-comparison-v1`. Each device has an `equal` flag and a `firstDifference`. A match gives `null`. Otherwise, follow the JSON Pointer in `path` from the device’s `study` to the first changed value. Arrays use zero-based numeric order. Object keys are sorted, with `~` escaped as `~0` and `/` as `~1`. Missing values have type `missing`, distinct from JSON null. Replaced arrays and objects are summarized by size.

The comparison checks reported metadata and recorded values. Only the verify command checks the returned files against the supplied digests. Anyone can edit an exported report. Platform labels and matching values cannot establish execution on a particular machine or behavior with physical devices.

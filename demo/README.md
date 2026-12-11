# Parcel Sentinel · The last good reading

Open **index.html** from this directory. No install, server, network, or external assets. Keep the two local scripts and stylesheet beside the HTML. Both model lanes consume the same trace. Their parcel positions illustrate advisory advances, not physical motion measurements.

**Try it in five clicks:** **Stall feed** makes both lanes hold (a missing sample). **Step** replays a buffered, plausible reading: the distance-only lane advances, but the freshness-aware lane holds. **Restart sensor** retires the epoch. **Step** once: still HOLD. **Step** twice in total: CONTINUE. Or press **Play incident** for the 12-event scripted incident and inspect its trace. The initial view is already primed with the first two observations. Each button works with Tab and Enter; reduced-motion mode removes interpolation.

## Read a real runner's output

1. Build the host runner using the repository's native instructions. From the repository root:

       native/build/parcel-host < demo/tabletop.csv > local-verdicts.csv

2. Open **Inspect the observation trace → Open a run receipt**. Select the verdict CSV. The bundled observation trace is detected automatically. For another incident, provide the input observation CSV too. Files are opened only in the local browser.
3. Press **Open run receipt**, then **Step** or **Play receipt**. Lane A is computed per observation. **Lane B now literally displays the file's verdicts**, including disagreement with the browser model. In that case the status describes the discrepancy. **Reset replay** exits receipt mode.
4. **Export trace (.csv)** saves the observations replayed so far, including manually injected events. Raw verdicts are never substituted for the input.

The included **host-verdicts.csv** is the actual local host runner output for **tabletop.csv**, not an invented guest transcript. The loader matches ordered tick/epoch/sequence IDs, not signed data, source values, provenance or architecture. A receipt alone cannot prove QNX execution. Both loader inputs are intentionally bounded to 64 KiB and 512 well-formed rows; the native testing tools handle malformed-input campaigns and large traces separately.

## Checks

- `node --test demo/model.test.cjs` runs pure model, parser and real host-fixture comparison tests with no dependencies.
- `node demo/browser.test.cjs` is optional offline end-to-end QA for a machine with Playwright and its Chromium browser installed. `PLAYWRIGHT_MODULE` and `CHROME_PATH` can select existing local installations. `SNAPSHOT_DIR` can be set to an existing directory to write screenshot proof.
- Browser checks cover the direct file entry point; gap, stale packet and two-sample recovery; keyboard interaction; CSV download; receipt-driven lane B including intentional disagreement; rejected foreign IDs; four viewport widths; reduced motion; no HTTP requests or uncaught page errors.
- `evidence/parcel-stall-desktop.png` and `evidence/parcel-stall-mobile.png` show the cached-packet step of the interactive experiment.

No hardware commands. No actual parcels, sensors or QNX guest were involved in the browser test.

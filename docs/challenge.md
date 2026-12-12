# Find a counterexample

Use [Change requests](http://127.0.0.1:4173/#forks) to ask how little an input needs to change before a different outcome appears. Search runs locally in the browser, including in the offline workbench. It uses Hub models and validated host recordings. It does not run a probe, compile C or connect to hardware.

## Reproduce a missing failure

1. Choose **A passing test that lost the bug**. The proposed [warehouse test](../packs/warehouse.json) removed the old session’s delayed update. Both receivers now pass all three events.
2. Select **Find a counterexample**. The first suggestion changes only event 3’s generation from 2 to 1. Its sequence stays 2 and its value stays 6.
3. Inspect the result. The legacy model accepts 6 from the older session. The fixed model keeps 5, matching the Replay oracle. This is a new failing input. The original four-event test also checked recovery after the error.
4. Select **Use change** to apply the input to your fork. Choose **Open input** to inspect it in Replay, or **Undo** to restore the earlier draft. Check the reason for the change before choosing **Review my changes**.

Search uses the selected **Proposed input**. Apply any pending JSON edits first. The original pack stays intact. A suggested input must still pass the pack’s duplicate and size checks when applied.

## What the search covers

The [search](../web/challenge.mjs) counts distinct alternative inputs it evaluates. It keeps the closest example of each different outcome and returns at most three. Equal scores use a stable scan order. The distance and the definition of a different outcome depend on the input.

| Input | Candidates and ranking | What changes |
| --- | --- | --- |
| Replay | Try ±1 in a single generation, sequence or value, then adjacent swaps, then one repeated event at the end if space permits. Prefer later edits in a tie. | The first legacy mismatch moves, appears or disappears. The fixed model must agree with the oracle. The case ID stays fixed. |
| Scheduler | Vary one CPU time, lock duration, release time or priority. Rank by absolute change. At equal distance prefer a new miss, then the trial schedule. | The set of jobs missing a deadline changes in at least one schedule. Relative deadlines stay fixed. |
| Conveyor | Test delay boundaries and, under FIFO, spacing and affected parcel. Compare the other controller and alternate scanner faults. Existing delays favor numeric edits. | Wrong-bin or held totals change. A scan arriving at its gate deadline still counts. |
| Display | Try each position and all 14 segment faults, keeping width and count window fixed. Prefer fewer fields changed, then more readable errors. | The first mismatch, its displayed value, or the totals for wrong and unreadable digits change. A fault can also become invisible. |
| Climate | Check the recorded single-bit flips, nearest bit first. | Damage moves between temperature, humidity and checksum fields. |
| LED matrix | Move the refused write to another recorded step, showing the selected failure. | The program stops early, skips a flash or leaves a row lit. |
| Keypad | Change the read failure or held keys. Try release failures across keys while keeping the second key reserved. | A press is lost, repeated or observed once, or a simultaneous press hides a key. |
| Light | Try counts within 256 of the starting value and changes to byte order, repeated data, a clean read or a refused read. Hold the threshold and previous word fixed. | The model changes between a false bright or dark decision, wrong lux with the same decision, matching lux or a missing reading. |

For example, increasing Encoder from 5 to 6 ms makes it miss its 8 ms deadline after Sensor gains priority. For a tracked conveyor with a delayed scan, 1,880 ms of extra delay still reaches the gate on time. At 1,881 ms the controller holds that parcel.

The scheduler checks priority ties and their immediate neighbors because ordering determines who runs. The conveyor checks where receipt and gate times cross, including exact ties and the neighboring integer times. Both use the original simulators to score the candidates. [Tests](../tests/challenge.test.mjs) compare these shortcuts with full sweeps on sample inputs.

## Limits

An empty result means no changed outcome in this bounded search. Other edits or combinations may still expose a fault. A change can mask a failure by weakening the test. Keep the original case when judging a fix.

Device comparisons require a matching, validated host study. The light threshold is a model calculation. Recipe budgets require measured probe times. Casebook releases keep their fingerprints, so export the underlying scenario as a Replay input to experiment with it. Run a revised case on the intended target before making claims about that target.

In Node, call `challenge(item, reference)` on an item from [a verified pack](exchange.md). For device cases, pass `referenceRun()` from [the host recording loader](../lib/studio.mjs). Each result contains `examined`, `description` and `variants`. Pass a variant’s `data` to `makeItem` to compute its checksum. Run `node --test tests/challenge.test.mjs` from the Hub checkout to verify the examples.

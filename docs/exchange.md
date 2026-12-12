# Exchange project packs

Share a reproducible set of inputs with a teammate in one JSON file. Both people can use [Exchange in the local Hub](http://127.0.0.1:4173/#exchange) or the offline workbench. The pack travels through a channel you choose. Exchange reads the shared packs in this Git checkout and any files you select. It makes no uploads.

## Try a handoff

1. In **Exchange**, select **Download pack** on the **Shift handoff** example. With the standard registry this includes two recipes, a Casebook release and three simulation scenarios.
2. Send the downloaded `.pack.json` file to a teammate. Expand **Pack checksum** and share the full SHA-256 value through a separate trusted channel.
3. Your teammate selects **Open pack**, compares the checksum and reviews the inventory. Select **Late score after reconnect** and **Open in Replay**. Inspect why the older connection replaces 12 at event 5.
4. Return to **Exchange**, select **Priority inversion** and **Open in Playground**. In the default model, Control finishes at 12 ms without inheritance and 7 ms with inheritance. Set Logger’s lock time to 1 ms, then export the revised scenario.
5. Choose **Remix pack**, enter your name and add the revised JSON file. The original and changed schedules can travel together. Write a short note explaining what to compare, then choose **Export pack** to send the result back.

## Browse shared packs

Use **Shared packs** to switch between the example, packs contributed in Git and the last file you opened. Choosing a pack shows its contents and contributor. **Remix pack** copies its inputs into a draft. If you already have a draft, choose **Add all to draft** or select a single item and use **Add to draft**. The source files stay unchanged.

| Shared pack | What to investigate |
| --- | --- |
| [First QNX messages and pulses](../packs/qnx-ipc.json) | Start with both IPC probes. Isolate message replies and pulse delivery, inspect the example budgets and adapt them on a QNX runner. The host runner marks these checks incomplete. |
| [Which thread misses its deadline?](../packs/deadlines.json) | Raising Sensor’s priority lets it finish at 5 ms. Encoder now misses its 8 ms deadline. Open the 5 ms Encoder variant and compare both finish times. |
| [When the parcel count looks right](../packs/automation.json) | Lose a scanner reading and inspect five misrouted parcels. Use Replay and Displays to distinguish a stale count of 9 from a faulty digit that changes 5 to 9. |
| [When a device reports success](../packs/virtual-hardware.json) | Replay four [Hardware lab](studio.md) cases, switch to their controls and inspect the proposed C changes. |
| [Warehouse restart checks](../packs/warehouse.json) | Try a proposed edit in [Change requests](change-requests.md). Compare a stale update, a lost scan, a deadline and a rejected matrix update. |

Choose **Fork this pack** to start from the visible snapshot. If you already built a revised pack, **Compare with original** in the draft editor compares it with the selected pack. Verify the original digest before sharing a review.

### Contribute a pack

1. Build a pack with a distinct name, contributor or team name, and a short note explaining what another developer can reproduce. Use the input preview to check the fields you have permission to share.
2. Export it into [`packs/`](../packs) under a short lowercase filename, for example `sensor-restart.json`. Keep a single regular JSON file per contribution. A pack may reuse individual items from other packs.
3. Run `node scripts/catalog-packs.mjs` from the checkout. This verifies the catalog and prints each pack’s SHA-256 value. It does not execute probes. Check your pack in Exchange and, where applicable, with the [host runner](run-pack.md).
4. Submit the JSON file in a pull request with the expected outcome. A reviewer can compare the checksum, inspect the diff and rerun the inputs. Once merged, the pack is available in updated checkouts and newly generated offline copies.

The catalog sorts by filename and rejects links, invalid checksums, duplicate titles and duplicate sets of inputs, even when reordered. A title comparison ignores case, repeated spaces and Unicode compatibility differences. The shelf allows up to 64 packs totaling 2 MiB. Offline copies reflect the Git revision used to build them.

## Make your own pack

Choose **Build a pack**, enter a project name and author or team, then add items. Select recipes from the local catalog, saved Casebook releases or starter scenarios with **Add item**. Use **Add files** or drag files into the editor to combine individual exports and existing packs. **Add to draft** selects one item from a received pack. **Add all to draft** merges the inventory into work already in progress.

| Input | Where it opens | What travels |
| --- | --- | --- |
| Workflow recipe | Builder | Ordered probe IDs, sample count, budgets and recipe metadata |
| Replay case | Replay | Case ID and ordered input events |
| Casebook release | Replay or Casebook | Case plus title, author, license, notes, version, parent reference and fingerprint |
| Display case | Displays | Counter width, segment, position and fault window |
| Conveyor scenario | Conveyor | Parcel, scanner fault, timing and routing policy |
| Scheduler scenario | Playground | Three jobs and the experiment to compare |
| Device case | Hardware lab | Device ID, pinned sample revision and fault settings |

Select an item to see its summary, inspect **View JSON and item checksum**, or choose **Save JSON** to recover the individual input. **Remove** changes the outgoing draft only. Opening a pack never installs a recipe, runs a probe or writes a release. To keep a release, choose **Save to Casebook** and then **Save release**. An identical saved release offers **View in Casebook**.

The draft and the last received pack survive navigation inside the tab. Export before reloading or closing it. Changes made in another tool return to Exchange when you add its exported JSON or choose a newly saved Casebook release. The original pack stays intact.

## Validation and conflicts

- Packs contain 1–24 items. Each file may use up to 256 KiB of UTF-8 JSON. A batch accepts up to 24 files and 1 MiB in total. A malformed file cancels that entire batch.
- A recipe uses its ID and release version. A Casebook release uses its own case ID and integer version. An unversioned Replay case uses its case ID. Distinct simulation settings can coexist.
- Draft merges keep the first item for each identity, skip duplicates and report conflicting content. Assign a new ID or version in the originating tool to keep both. Conflicting Casebook parent fingerprints are rejected in either arrival order. A parent may be absent.
- Received packs with duplicates, conflicts, unknown fields, invalid scenarios or mismatched hashes fail before preview. The prior pack and draft stay available.
- The format accepts the inputs above. Source trees, audit reports, execution logs, binaries and scripts have no place in the format. Review labels, notes, author information and event data for sensitive details before sharing. JSON is readable by anyone with a copy.

## Run a pack on a host

Expand **Pack checksum** for a command using the downloaded filename. Check the digest against the value supplied independently by your teammate. Run the command from a Hub checkout with Node, Bash and a C compiler. The browser example should produce three passing host checks and three model observations on a machine that meets the mutex timing budget.

See [Run an Exchange pack on a host or in CI](run-pack.md) for the separate CLI example, expected results, exit codes and JUnit output.

## File contract

[The shared implementation](../web/pack.mjs) uses the same input validators in browsers and Node. The schema is `qnx-hub/pack-v1`. Each item has a `kind`, validated `data` and lower-case hexadecimal `sha256`. Item checksums cover the compact UTF-8 JSON of `{kind,data}`. The pack checksum covers `{schema,title,author,notes,items}` in that order, including item checksums. Validators rebuild keys in a stable order before hashing. Item order matters. File indentation and object key order do not.

Use `readPayload(text)` to check a file with the size limit, `makeItem(input)` to wrap an individual input, `buildPack({title,author,notes,items})` to create a pack and `verifyPack(pack)` to verify a parsed object. Run `node --test tests/exchange.test.mjs` to exercise round trips, malformed inputs and collision handling.

A checksum detects an inconsistent file. Anyone can change the contents and compute fresh hashes. Compare the complete expected checksum independently, and treat authorship, license and ancestry as claims by the sender. Simulation results must be reproduced in the appropriate tool. A shared input alone provides no evidence of execution on QNX hardware.

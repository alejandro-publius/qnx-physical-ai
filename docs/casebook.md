# Casebook

Casebook is a local collection of versioned Replay cases. A case describes display updates in arrival order. Share one JSON file with another developer to compare the same events on their machine.

## Try it

1. Start Hub with `npm start` and open **Casebook**. Select **Late score after reconnect**. In the model, event 5 rolls the legacy score back to 9 while the fixed score stays at 12.
2. Select **Fork case**. Give the fork a title and author, check the license and add a note. Try changing the fifth line to `1 3 6`. Each row contains a session number, message number and value. **Save case** keeps the original.
3. Select **Open in Replay**. Run the C comparison there to measure what the implementations actually do. The Casebook preview is a JavaScript model. A saved case contains no execution reports or evidence of native QNX behavior.
4. Use **New version** to revise a saved case under the same ID. Use **Fork case** to start another ID at version 1. Use **Export JSON** to share a release. In a second browser profile, choose **Import JSON** and open the imported release in Replay.

The starter collection also includes a platform change, two reconnects, a duplicate and a clean reset. The last two are controls where both models should agree.

## What travels with a case

A `.casebook.json` file contains a `release` and its `sha256`. A release uses the `qnx-hub/casebook-v1` schema. It includes title, author, license, notes, version, a `qnx-hub/replay-v1` scenario and an optional parent reference. The parent records an ID, version and fingerprint. A release stands alone even if its parent has yet to be imported.

The SHA-256 fingerprint covers the UTF-8 JSON of the normalized release returned by `validateRelease`, using its defined property order and no indentation. File spacing and key order can change without altering the fingerprint. Imports reject unknown fields, invalid values, duplicate releases, conflicting content under the same ID and version, and conflicting parent fingerprints in either import order. A fingerprint checks consistency. It cannot establish the identity, permissions or claims of the person who provided the file.

## Storage and privacy

Casebook stores up to 60 saved or imported releases in this browser, with a combined limit of 512 KiB and a 32 KiB limit per imported file. The collection is specific to the browser profile, hostname and port. Export important releases before clearing site data. Each export contains one release, so export parents separately to transfer the full history.

Casebook does not publish, synchronize or upload your collection. Opening Replay passes the scenario into the local app. Running it can store results on the Hub server. Only share files whose contents and license you have reviewed. The source label reflects how this browser acquired a release. Metadata and lineage are self-declared.

Run the contract tests with `node --test tests/casebook.test.mjs`.
